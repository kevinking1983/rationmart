"""A small Salesforce REST client: client-credentials login, SOQL with paging, record CRUD and
sObject collections (up to 200 records a call, all or none).

Settings (GitLab CI/CD variables, the secret masked and protected; never in the code):
  SF_DOMAIN         the org's My Domain URL, e.g. https://yourname-dev-ed.develop.my.salesforce.com
  SF_CLIENT_ID      the External Client App's consumer key
  SF_CLIENT_SECRET  its consumer secret
  SF_JWT_KEY_B64    optional: the private key (PEM, base64) of the certificate on the same app, for the
                    JWT bearer login the screen tests need (a client-credentials token lacks "web")
"""
from __future__ import annotations

import base64
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request


class SalesforceError(Exception):
    def __init__(self, status: int, errors: list[dict] | dict | str):
        self.status = status
        self.errors = errors if isinstance(errors, list) else [errors]
        codes = [e.get("errorCode") or e.get("statusCode") or e.get("error") for e in self.errors if isinstance(e, dict)]
        self.codes = [c for c in codes if c]
        super().__init__(f"HTTP {status}: {json.dumps(self.errors)[:600]}")


def q(value: str) -> str:
    """A value quoted for SOQL."""
    return "'" + str(value).replace("\\", "\\\\").replace("'", "\\'") + "'"


class Salesforce:
    def __init__(self, domain: str, token: str, version: str | None = None, identity: str = "",
                 scopes: str = "", prefix: str = ""):
        self.domain, self.token = domain.rstrip("/"), token
        self.scopes, self.prefix = scopes, prefix   # what the token was granted; which login made it
        self.version = version or self._latest_version()
        # the token's identity URL ends in /<org id>/<user id>: who this token acts as
        parts = identity.rstrip("/").split("/")
        self.org_id, self.user_id = (parts[-2], parts[-1]) if len(parts) >= 2 else ("", "")

    @classmethod
    def from_env(cls, prefix: str = "SF", scope: str | None = None) -> "Salesforce":
        """Logs in with the client credentials in <prefix>_CLIENT_ID / <prefix>_CLIENT_SECRET (SF for the
        pipeline's own user, SF_SUPPORT for the read-only support user). `scope` asks for specific scopes
        (e.g. "api web" for opening the screens); the app must allow them."""
        domain = os.environ["SF_DOMAIN"].rstrip("/")
        form = {"grant_type": "client_credentials", "client_id": os.environ[f"{prefix}_CLIENT_ID"],
                "client_secret": os.environ[f"{prefix}_CLIENT_SECRET"]}
        if scope:
            form["scope"] = scope
        body = urllib.parse.urlencode(form).encode()
        req = urllib.request.Request(domain + "/services/oauth2/token", data=body,
                                     headers={"Content-Type": "application/x-www-form-urlencoded"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                tok = json.load(r)
        except urllib.error.HTTPError as e:
            raise SalesforceError(e.code, _read_error(e)) from None
        return cls(tok.get("instance_url") or domain, tok["access_token"], identity=tok.get("id", ""),
                   scopes=tok.get("scope", ""), prefix=prefix)

    @classmethod
    def from_jwt(cls, username: str, version: str | None = None) -> "Salesforce":
        """Logs in as `username` with the JWT bearer flow: a short-lived assertion signed with the key in
        SF_JWT_KEY_B64, for the app in SF_CLIENT_ID (which must pre-authorize that user). The token carries
        the app's scopes, "web" included.

        The key stays in memory. It and the assertion are never passed on in an error: test reports print
        the arguments of the functions an error came through, so errors are raised anew from here."""
        import jwt                                    # PyJWT; only this login needs it
        domain, problem = os.environ["SF_DOMAIN"].rstrip("/"), None
        try:
            assertion = jwt.encode(
                {"iss": os.environ["SF_CLIENT_ID"], "sub": username, "aud": "https://login.salesforce.com",
                 "exp": int(time.time()) + 180},
                base64.b64decode(os.environ["SF_JWT_KEY_B64"]), algorithm="RS256")
        except Exception as e:
            problem = type(e).__name__
        if problem:
            raise RuntimeError(f"SF_JWT_KEY_B64 is not a usable base64 PEM private key ({problem})")
        req = urllib.request.Request(
            domain + "/services/oauth2/token", headers={"Content-Type": "application/x-www-form-urlencoded"},
            data=urllib.parse.urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                         "assertion": assertion}).encode())
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                tok = json.load(r)
        except urllib.error.HTTPError as e:
            raise SalesforceError(e.code, _read_error(e)) from None
        return cls(tok.get("instance_url") or domain, tok["access_token"], version=version,
                   identity=tok.get("id", ""), scopes=tok.get("scope", ""), prefix="SF_JWT")

    # ---------------------------------------------------------------- plumbing
    def _call(self, method: str, path: str, body=None) -> dict | list | None:
        url = path if path.startswith("http") else self.domain + path
        req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body is not None else None,
                                     headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json",
                                              "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                raw = r.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            raise SalesforceError(e.code, _read_error(e)) from None

    def _latest_version(self) -> str:
        versions = self._call("GET", "/services/data/")
        return max(versions, key=lambda v: float(v["version"]))["version"]

    def _data(self, path: str) -> str:
        return f"/services/data/v{self.version}{path}"

    def _raw(self, method: str, path: str, data: bytes, content_type: str) -> dict:
        req = urllib.request.Request(self.domain + path, method=method, data=data,
                                     headers={"Authorization": f"Bearer {self.token}", "Content-Type": content_type,
                                              "Accept": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=300) as r:
                raw = r.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            raise SalesforceError(e.code, _read_error(e)) from None

    # ---------------------------------------------------------------- metadata and screens
    def deploy_zip(self, zip_bytes: bytes, options: dict) -> dict:
        """Starts a Metadata API deployment (REST deployRequest, multipart: deployOptions + the zip)."""
        boundary = "----rationmart" + os.urandom(8).hex()
        body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"json\"\r\nContent-Type: application/json\r\n\r\n"
                + json.dumps({"deployOptions": options})
                + f"\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"deploy.zip\"\r\n"
                  "Content-Type: application/zip\r\n\r\n").encode() + zip_bytes + f"\r\n--{boundary}--\r\n".encode()
        return self._raw("POST", self._data("/metadata/deployRequest"), body, f"multipart/form-data; boundary={boundary}")

    def deploy_status(self, deploy_id: str) -> dict:
        return self._call("GET", self._data(f"/metadata/deployRequest/{deploy_id}?includeDetails=true"))

    def tooling_query(self, soql: str) -> list[dict]:
        return self._call("GET", self._data("/tooling/query?q=" + urllib.parse.quote(soql)))["records"]

    def tooling_get(self, sobject: str, rid: str) -> dict:
        return self._call("GET", self._data(f"/tooling/sobjects/{sobject}/{rid}"))

    def tooling_update(self, sobject: str, rid: str, fields: dict) -> None:
        self._call("PATCH", self._data(f"/tooling/sobjects/{sobject}/{rid}"), fields)

    def frontdoor_url(self, ret_url: str = "") -> str:
        """A short-lived link that opens the Salesforce screens as this token's user, with no password
        (POST /services/oauth2/singleaccess). The token needs the "web" scope."""
        # (a client-credentials login cannot ask for scopes: "scope parameter not supported", live run on
        # cd24d06a; the token carries what the app grants, reported here if the screens are refused)
        try:
            out = self._raw("POST", "/services/oauth2/singleaccess", b"", "application/x-www-form-urlencoded")
        except SalesforceError as e:
            raise SalesforceError(e.status, e.errors + [{"granted_scopes": self.scopes or "(none listed)"}]) from None
        url = out["frontdoor_uri"]
        return url + ("&retURL=" + urllib.parse.quote(ret_url) if ret_url else "")

    # ---------------------------------------------------------------- reading
    def query(self, soql: str) -> list[dict]:
        out = self._call("GET", self._data("/query?q=" + urllib.parse.quote(soql)))
        rows = list(out["records"])
        while not out.get("done", True):
            out = self._call("GET", out["nextRecordsUrl"])
            rows += out["records"]
        return rows

    def describe(self, sobject: str) -> dict:
        return self._call("GET", self._data(f"/sobjects/{sobject}/describe"))

    def get(self, sobject: str, rid: str, fields: list[str]) -> dict:
        return self._call("GET", self._data(f"/sobjects/{sobject}/{rid}?fields=" + ",".join(fields)))

    # ---------------------------------------------------------------- writing
    def create(self, sobject: str, fields: dict) -> str:
        return self._call("POST", self._data(f"/sobjects/{sobject}"), fields)["id"]

    def update(self, sobject: str, rid: str, fields: dict) -> None:
        self._call("PATCH", self._data(f"/sobjects/{sobject}/{rid}"), fields)

    def delete(self, sobject: str, rid: str) -> None:
        self._call("DELETE", self._data(f"/sobjects/{sobject}/{rid}"))

    def set_password(self, user_id: str, password: str) -> None:
        self._call("POST", self._data(f"/sobjects/User/{user_id}/password"), {"NewPassword": password})

    def change_own_password(self, old: str, new: str) -> None:
        """This token's user changes their own password (only the SOAP API has this call)."""
        from xml.sax.saxutils import escape
        body = ('<e:Envelope xmlns:e="http://schemas.xmlsoap.org/soap/envelope/" xmlns:p="urn:partner.soap.sforce.com">'
                f"<e:Header><p:SessionHeader><p:sessionId>{escape(self.token)}</p:sessionId></p:SessionHeader></e:Header>"
                f"<e:Body><p:changeOwnPassword><p:oldPassword>{escape(old)}</p:oldPassword>"
                f"<p:newPassword>{escape(new)}</p:newPassword></p:changeOwnPassword></e:Body></e:Envelope>")
        req = urllib.request.Request(f"{self.domain}/services/Soap/u/{self.version}", data=body.encode(),
                                     headers={"Content-Type": "text/xml; charset=UTF-8", "SOAPAction": '""'})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                r.read()
        except urllib.error.HTTPError as e:
            raise SalesforceError(e.code, _read_error(e)) from None

    def create_many(self, sobject: str, records: list[dict]) -> list[str]:
        """Creates records 200 at a time; each call is all or none, so a bad record creates nothing."""
        ids = []
        for i in range(0, len(records), 200):
            batch = [{"attributes": {"type": sobject}, **r} for r in records[i:i + 200]]
            res = self._call("POST", self._data("/composite/sobjects"), {"allOrNone": True, "records": batch})
            bad = [r for r in res if not r.get("success")]
            if bad:
                raise SalesforceError(400, [e for r in bad for e in r.get("errors", [])])
            ids += [r["id"] for r in res]
        return ids

    def update_many(self, sobject: str, records: list[dict]) -> None:
        for i in range(0, len(records), 200):
            batch = [{"attributes": {"type": sobject}, **r} for r in records[i:i + 200]]
            res = self._call("PATCH", self._data("/composite/sobjects"), {"allOrNone": True, "records": batch})
            bad = [r for r in res if not r.get("success")]
            if bad:
                raise SalesforceError(400, [e for r in bad for e in r.get("errors", [])])

    def delete_many(self, ids: list[str]) -> None:
        for i in range(0, len(ids), 200):
            self._call("DELETE", self._data("/composite/sobjects?allOrNone=false&ids=" + ",".join(ids[i:i + 200])))


def _read_error(e: urllib.error.HTTPError):
    raw = e.read() or b""
    try:
        return json.loads(raw or b"{}")
    except json.JSONDecodeError:   # not JSON (an HTML or text page): keep Salesforce's own words
        text = raw.decode("utf-8", "replace").strip()
        return {"error": str(e), "body": text[:400]} if text else {"error": str(e)}
