"""A small Chargebee client (API v2, Product Catalog 2.0) for the test site, written from the official
SDK's endpoints and its way of sending lists (subscription_items[item_price_id][0]=...).

Settings (GitLab CI/CD variables, the key masked and protected; never in the code):
  CHARGEBEE_SITE     the test site's name, e.g. rationmart-test
  CHARGEBEE_API_KEY  a full-access API key of that test site (starts with test_)
"""
from __future__ import annotations

import base64
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request


class ChargebeeError(Exception):
    def __init__(self, status: int, body: dict):
        self.status, self.body = status, body
        self.code = body.get("api_error_code") or body.get("error_code") or ""
        super().__init__(f"HTTP {status} {self.code}: {body.get('message', '')[:400]}")


def form(params: dict, prefix: str | None = None, idx: int | None = None) -> list[tuple[str, str]]:
    """Chargebee's form encoding: nested keys in brackets, list items get their index last
    ({"subscription_items": [{"item_price_id": "a"}]} -> subscription_items[item_price_id][0]=a)."""
    out: list[tuple[str, str]] = []
    if isinstance(params, list):
        for i, v in enumerate(params):
            out += form(v, prefix, i)
        return out
    for k, v in params.items():
        if v is None:
            continue
        key = f"{prefix}[{k}]" if prefix is not None else k
        if isinstance(v, (dict, list)):
            out += form(v, key, None)
            continue
        if idx is not None:
            key += f"[{idx}]"
        out.append((key, ("true" if v else "false") if isinstance(v, bool) else str(v)))
    return out


class Chargebee:
    def __init__(self, site: str, api_key: str):
        self.base = f"https://{site}.chargebee.com/api/v2"
        self.auth = "Basic " + base64.b64encode(f"{api_key}:".encode()).decode()

    @classmethod
    def from_env(cls) -> "Chargebee":
        return cls(os.environ["CHARGEBEE_SITE"], os.environ["CHARGEBEE_API_KEY"])

    def call(self, method: str, path: str, params: dict | None = None) -> dict:
        data = urllib.parse.urlencode(form(params or {})).encode()
        url = self.base + path
        if method == "GET" and params:
            url, data = url + "?" + data.decode(), None
        elif method == "GET":
            data = None
        req = urllib.request.Request(url, data=data, method=method, headers={
            "Authorization": self.auth, "Accept": "application/json",
            **({"Content-Type": "application/x-www-form-urlencoded"} if data is not None else {})})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=90) as r:
                    return json.loads(r.read() or b"{}")
            except urllib.error.HTTPError as e:
                body = _body(e)
                if e.code == 429 and attempt < 3:          # rate limited: wait and try again
                    time.sleep(2 * (attempt + 1))
                    continue
                raise ChargebeeError(e.code, body) from None
        raise RuntimeError("unreachable")

    def list_all(self, path: str, key: str, params: dict | None = None) -> list[dict]:
        rows, offset = [], None
        while True:
            out = self.call("GET", path, {**(params or {}), "limit": 100, **({"offset": offset} if offset else {})})
            rows += [x[key] for x in out.get("list", [])]
            offset = out.get("next_offset")
            if not offset:
                return rows

    # ------------------------------------------------------------------ the time machine
    def time_machine(self) -> dict:
        return self.call("GET", "/time_machines/delorean")["time_machine"]

    def _wait(self, tm: dict, timeout_s: int = 300) -> dict:
        deadline = time.time() + timeout_s
        while tm.get("time_travel_status") == "in_progress":
            if time.time() > deadline:
                raise RuntimeError("Chargebee time travel is taking too long")
            time.sleep(3)
            tm = self.time_machine()
        if tm.get("time_travel_status") != "succeeded":
            raise RuntimeError(f"Chargebee time machine: {tm.get('time_travel_status')} "
                               f"{tm.get('failure_reason') or tm.get('error_json') or ''}")
        return tm

    def start_afresh(self, genesis: int) -> dict:
        return self._wait(self.call("POST", "/time_machines/delorean/start_afresh",
                                    {"genesis_time": genesis})["time_machine"])

    def travel_to(self, when: int) -> dict:
        """Moves the test site's clock forward to `when` (not past the real present: Chargebee refuses)."""
        if when > time.time():
            raise ValueError(f"cannot travel to {when}: that is after the real present ({int(time.time())})")
        return self._wait(self.call("POST", "/time_machines/delorean/travel_forward",
                                    {"destination_time": when})["time_machine"])

    def now(self) -> int:
        """The test site's clock: the time machine's time."""
        return int(self.time_machine()["destination_time"])


def _body(e: urllib.error.HTTPError) -> dict:
    raw = e.read() or b""
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return {"message": raw.decode("utf-8", "replace")[:400]}
