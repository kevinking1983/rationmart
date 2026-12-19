"""The JWT bearer login without an org: what is signed and sent, and that neither the key, the signed
assertion nor the token reaches an error. Runs where PyJWT is installed (the `salesforce` job)."""
import base64
import io
import json
import traceback
import urllib.error
import urllib.parse

import pytest

jwt = pytest.importorskip("jwt")
pytest.importorskip("cryptography")

from integrations.salesforce import client as C


@pytest.fixture
def key(monkeypatch):
    """A key made for this test only."""
    from cryptography.hazmat.primitives import serialization as s
    from cryptography.hazmat.primitives.asymmetric import rsa
    k = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = k.private_bytes(s.Encoding.PEM, s.PrivateFormat.PKCS8, s.NoEncryption())
    monkeypatch.setenv("SF_DOMAIN", "https://x.my.salesforce.com/")
    monkeypatch.setenv("SF_CLIENT_ID", "consumer-id")
    monkeypatch.setenv("SF_JWT_KEY_B64", base64.b64encode(pem).decode())
    return k


def test_the_assertion_names_the_app_and_the_user_and_expires_soon(key, monkeypatch):
    sent = {}

    def urlopen(req, timeout):
        sent.update(url=req.full_url, form=dict(urllib.parse.parse_qsl(req.data.decode())))
        return io.BytesIO(json.dumps({"access_token": "t", "scope": "web api", "instance_url": "https://x.my.salesforce.com",
                                      "id": "https://login.salesforce.com/id/00D1/0051"}).encode())
    monkeypatch.setattr(C.urllib.request, "urlopen", urlopen)
    sf = C.Salesforce.from_jwt("ci@rationmart.test", version="62.0")
    assert (sf.user_id, sf.scopes) == ("0051", "web api")
    assert sent["url"] == "https://x.my.salesforce.com/services/oauth2/token"
    assert sent["form"]["grant_type"] == "urn:ietf:params:oauth:grant-type:jwt-bearer"
    claims = jwt.decode(sent["form"]["assertion"], key.public_key(), algorithms=["RS256"], audience="https://login.salesforce.com")
    assert (claims["iss"], claims["sub"]) == ("consumer-id", "ci@rationmart.test")
    assert 0 < claims["exp"] - C.time.time() <= 300


def test_a_refused_login_says_why_and_shows_neither_key_nor_assertion(key, monkeypatch):
    sent = []

    def urlopen(req, timeout):
        sent.append(urllib.parse.parse_qs(req.data.decode())["assertion"][0])
        raise urllib.error.HTTPError(req.full_url, 400, "Bad Request", {}, io.BytesIO(
            b'{"error":"invalid_grant","error_description":"user hasn\'t approved this consumer"}'))
    monkeypatch.setattr(C.urllib.request, "urlopen", urlopen)
    with pytest.raises(C.SalesforceError, match="hasn't approved this consumer") as e:
        C.Salesforce.from_jwt("ci@rationmart.test", version="62.0")
    shown = "".join(traceback.format_exception(e.value)) + str(e.getrepr(style="long", funcargs=True))
    assert sent[0] not in shown and C.os.environ["SF_JWT_KEY_B64"][:40] not in shown


@pytest.mark.parametrize("bad", ["not base64!", base64.b64encode(b"decodes, but is no private key at all").decode()],
                         ids=["not-base64", "not-a-key"])
def test_an_unusable_key_is_reported_without_showing_it(key, monkeypatch, bad):
    monkeypatch.setenv("SF_JWT_KEY_B64", bad)
    with pytest.raises(RuntimeError, match="not a usable base64 PEM private key") as e:
        C.Salesforce.from_jwt("ci@rationmart.test", version="62.0")
    e.traceback = e.traceback[1:]                        # from_jwt on: this test's own frame shows `bad` itself
    shown = str(e.getrepr(style="long", funcargs=True))
    assert "from_jwt" in shown and e.value.__context__ is None
    assert bad not in shown and "no private key at all" not in shown
