"""Deploys RationMart's Salesforce configuration from this repo, the way an enterprise Salesforce team
ships changes: as code, through the Metadata API, then checked by tests.

What it deploys (integrations/salesforce/config):
  - Order.Review_Required__c, a checkbox
  - two validation rules on Order: every order carries its RationMart order number (PO Number);
    no order starts in the future
  - the flow RM_Order_Review_Flag: an activated order of Rs 5,000 or more is flagged for review
  - Quotes turned on (settings/Quote.settings), for integrations/quote_to_cash
  - two permission sets: RM_CI_Admin (the pipeline's user may read and set the flag) and
    RM_Support_Read (see every order, change nothing)

Then it makes sure of what deployment alone does not do:
  - the flow is active (a Developer Edition org is a production org, where deployed flows can arrive
    inactive)
  - RM_CI_Admin is assigned to the pipeline's own user
  - the Order page layouts show the RationMart order number and the review flag, and do not demand a
    contract (RationMart's orders have none, so the edit screen could never save one)
  - the read-only user "RationMart Support" exists and has RM_Support_Read

Use: python -m integrations.salesforce.deploy
"""
from __future__ import annotations

import io
import json
import re
import secrets
import sys
import time
import zipfile
from pathlib import Path

from integrations.salesforce.client import Salesforce, SalesforceError, q

CONFIG = Path(__file__).parent / "config"
TYPES = {"objects": ("CustomObject", ".object"), "flows": ("Flow", ".flow"),
         "permissionsets": ("PermissionSet", ".permissionset"), "settings": ("Settings", ".settings")}
FLOW = "RM_Order_Review_Flag"
SUPPORT_ALIAS = "rmsupp"


def package_xml(version: str, members: dict[str, list[str]]) -> str:
    types = "".join(f"    <types>\n" + "".join(f"        <members>{m}</members>\n" for m in sorted(ms))
                    + f"        <name>{t}</name>\n    </types>\n" for t, ms in sorted(members.items()))
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n'
            f"{types}    <version>{version}</version>\n</Package>\n")


# Order fields the support desk must be able to read. Some standard fields are under field-level
# security and stay hidden until granted (the first live run found PO Number hidden from support);
# others cannot be granted at all. The deploy asks Salesforce which of these can be, and grants those.
SUPPORT_READS = {"Order": ["PoNumber", "Description", "TotalAmount", "Name", "Type", "PoDate"],
                 # which store an order belongs to (the second live run found AccountNumber hidden too)
                 "Account": ["AccountNumber", "Type", "Name"]}


def with_field_reads(xml: bytes, obj: str, fields: list[str]) -> bytes:
    """Adds read-only fieldPermissions for obj.field to a permission set file (before the first
    element that sorts after fieldPermissions, as the Metadata API expects)."""
    text = xml.decode()
    add = "".join(f"    <fieldPermissions>\n        <editable>false</editable>\n        <field>{obj}.{f}</field>\n"
                  f"        <readable>true</readable>\n    </fieldPermissions>\n" for f in fields
                  if f"<field>{obj}.{f}</field>" not in text)
    anchor = "    <hasActivationRequired>"
    return text.replace(anchor, add + anchor, 1).encode() if add else xml


def grantable(describe: dict, wanted: list[str]) -> list[str]:
    fields = {f["name"]: f for f in describe.get("fields", [])}
    return [w for w in wanted if w in fields and fields[w].get("permissionable")]


def build_zip(version: str, root: Path = CONFIG, support_reads: dict[str, list[str]] | None = None) -> bytes:
    members: dict[str, list[str]] = {}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for folder, (mtype, ext) in TYPES.items():
            for f in sorted((root / folder).glob(f"*{ext}")):
                data = f.read_bytes()
                if f.name == "RM_Support_Read.permissionset" and support_reads:
                    for obj, fields in support_reads.items():
                        data = with_field_reads(data, obj, fields)
                z.writestr(f"{folder}/{f.name}", data)
                members.setdefault(mtype, []).append(f.stem)
        z.writestr("package.xml", package_xml(version, members))
    return buf.getvalue()


def deploy(sf: Salesforce, timeout_s: int = 600) -> dict:
    reads = {obj: grantable(sf.describe(obj), wanted) for obj, wanted in SUPPORT_READS.items()}
    for obj, fields in reads.items():
        print(f"Support may read {obj} fields: " + ", ".join(fields))
    started = sf.deploy_zip(build_zip(sf.version, support_reads=reads), {
        "allowMissingFiles": False, "autoUpdatePackage": False, "checkOnly": False, "ignoreWarnings": False,
        "performRetrieve": False, "purgeOnDelete": False, "rollbackOnError": True, "singlePackage": True,
        "testLevel": "NoTestRun"})
    deadline = time.time() + timeout_s
    while True:
        res = sf.deploy_status(started["id"])["deployResult"]
        if res.get("done"):
            break
        if time.time() > deadline:
            raise SystemExit(f"Deployment {started['id']} still running after {timeout_s}s")
        time.sleep(3)
    if res.get("status") != "Succeeded":
        fails = ((res.get("details") or {}).get("componentFailures") or [])
        lines = [f"- {f.get('componentType')} {f.get('fullName')}: {f.get('problem')}" for f in fails] or [str(res)[:800]]
        raise SystemExit("Deployment failed:\n" + "\n".join(lines))
    return res


def activate_flow(sf: Salesforce) -> str:
    d = sf.tooling_query("SELECT Id, ActiveVersionId, LatestVersionId, LatestVersion.VersionNumber "
                         f"FROM FlowDefinition WHERE DeveloperName = {q(FLOW)}")
    if not d:
        raise SystemExit(f"Flow {FLOW} is not in the org after deployment")
    d = d[0]
    if d["ActiveVersionId"] == d["LatestVersionId"]:
        return "already active"
    sf.tooling_update("FlowDefinition", d["Id"], {"Metadata": {"activeVersionNumber": d["LatestVersion"]["VersionNumber"]}})
    return f"activated version {d['LatestVersion']['VersionNumber']}"


def fit_layout(layout: dict) -> list[str]:
    """Changes an Order layout (Layout metadata) in place to what RationMart's orders need and returns
    what changed; everything else on the layout stays as it is."""
    columns = [c for s in layout["layoutSections"] for c in s.get("layoutColumns") or []]
    items = [i for c in columns for i in c.get("layoutItems") or []]
    changes = []
    for i in items:
        if i.get("field") == "ContractId" and i.get("behavior") == "Required":
            i["behavior"] = "Edit"
            changes.append("ContractId no longer required")
    for name in ("PoNumber", "Review_Required__c"):
        if not any(i.get("field") == name for i in items):
            columns[0]["layoutItems"] = (columns[0].get("layoutItems") or []) + [{"field": name, "behavior": "Edit"}]
            changes.append(f"{name} added")
    return changes


def drop_refused_actions(layout: dict) -> list[str]:
    """Salesforce hands out the Order layout with mass quick actions on its order products list, then
    refuses to take them back ("Mass quick actions don't support OrderItem", live run on 220e77b0).
    An empty list of actions is left out too: it says nothing, and counts as one being set."""
    dropped = []
    for rl in layout.get("relatedLists") or []:
        actions = rl.get("quickActions")
        if actions and re.search(r"order_?(item|product)", f"{rl.get('relatedList')} {actions}", re.I):
            dropped.append(f"unsupported mass actions dropped from {rl['relatedList']}: {actions}")
            actions = None
        if not actions:
            rl.pop("quickActions", None)
    return dropped


def layout_parts(layout: dict) -> set[str]:
    """The fields and related lists a layout shows."""
    fields = {i["field"] for s in layout["layoutSections"] for c in s.get("layoutColumns") or []
              for i in c.get("layoutItems") or [] if i.get("field")}
    return fields | {"list " + rl["relatedList"] for rl in layout.get("relatedLists") or []}


def fit_order_layouts(sf: Salesforce) -> dict[str, list[str]]:
    out = {}
    for row in sf.tooling_query("SELECT Id, Name FROM Layout WHERE TableEnumOrId = 'Order'"):
        layout = sf.tooling_get("Layout", row["Id"])["Metadata"]
        out[row["Name"]] = fit_layout(layout)
        if out[row["Name"]]:
            out[row["Name"]] += drop_refused_actions(layout)
            try:
                sf.tooling_update("Layout", row["Id"], {"Metadata": layout})
            except SalesforceError:                      # say what was sent: the refusal does not name the place
                print(f"Page layout {row['Name']} as sent, its parts: {sorted(k for k, v in layout.items() if v)}")
                for rl in layout.get("relatedLists") or []:
                    print("  related list " + json.dumps({k: v for k, v in rl.items() if v}))
                for k in ("quickActionList", "platformActionList"):
                    print(f"  {k} " + json.dumps(layout.get(k))[:3000])
                raise
            lost = layout_parts(layout) - layout_parts(sf.tooling_get("Layout", row["Id"])["Metadata"])
            if lost:
                raise SystemExit(f"Page layout {row['Name']} lost {sorted(lost)} when it was saved")
    return out


def permission_set_id(sf: Salesforce, name: str) -> str:
    return sf.query(f"SELECT Id FROM PermissionSet WHERE Name = {q(name)}")[0]["Id"]


def assign(sf: Salesforce, user_id: str, perm_set: str) -> str:
    ps = permission_set_id(sf, perm_set)
    if sf.query(f"SELECT Id FROM PermissionSetAssignment WHERE AssigneeId = {q(user_id)} AND PermissionSetId = {q(ps)}"):
        return "already assigned"
    sf.create("PermissionSetAssignment", {"AssigneeId": user_id, "PermissionSetId": ps})
    return "assigned"


def ensure_support_user(sf: Salesforce) -> tuple[str, str]:
    """The read-only support user, created once. Its username must be unique across all of
    Salesforce, so it carries this org's id."""
    found = sf.query(f"SELECT Id, Username FROM User WHERE Alias = {q(SUPPORT_ALIAS)} AND IsActive = true LIMIT 1")
    if found:
        return found[0]["Id"], found[0]["Username"]
    profiles = {p["Name"]: p["Id"] for p in sf.query(
        "SELECT Id, Name FROM Profile WHERE Name IN ('Minimum Access - Salesforce', 'Standard User')")}
    profile = profiles.get("Minimum Access - Salesforce") or profiles.get("Standard User")
    if not profile:
        raise SystemExit("Neither the 'Minimum Access - Salesforce' nor the 'Standard User' profile exists")
    me = sf.query(f"SELECT Email FROM User WHERE Id = {q(sf.user_id)}")[0]["Email"]
    username = f"support.{sf.org_id[:15].lower()}@rationmart.test"
    uid = sf.create("User", {
        "Username": username, "LastName": "Support", "FirstName": "RationMart", "Alias": SUPPORT_ALIAS,
        "Email": me, "ProfileId": profile, "TimeZoneSidKey": "Asia/Kolkata", "LocaleSidKey": "en_IN",
        "EmailEncodingKey": "UTF-8", "LanguageLocaleKey": "en_US"})
    return uid, username


def settle_password(admin: Salesforce, user_id: str, login) -> None:
    """Makes the screens open for a user who only ever logs in by token. Salesforce shows such a user
    nothing but "Change Your Password" until they have a password they set themselves; one an admin set
    still has to be changed (live runs on 16b48583 and f56b7766). So the admin sets a random one and the
    user (`login()`, a new login) changes it to another. Neither is kept, shown or used again: errors
    are raised anew from here, because test reports print the arguments of the calls they came through."""
    problem = None
    try:
        first, second = (secrets.token_urlsafe(24) + "aA1" for _ in range(2))
        admin.set_password(user_id, first)
        login().change_own_password(first, second)
    except Exception as e:
        problem = str(e) if isinstance(e, SalesforceError) else type(e).__name__
    if problem:
        raise RuntimeError(f"could not settle the password of {user_id}: {problem}")


def main() -> int:
    sf = Salesforce.from_env()
    print(f"The pipeline's token was granted the scopes: {sf.scopes or '(none listed)'}")
    try:
        res = deploy(sf)
        print(f"Deployed {res.get('numberComponentsDeployed')} components (API {sf.version}).")
        print(f"Flow {FLOW}: {activate_flow(sf)}.")
        print(f"RM_CI_Admin for the pipeline's user: {assign(sf, sf.user_id, 'RM_CI_Admin')}.")
        for name, changes in fit_order_layouts(sf).items():
            print(f"Page layout {name}: {'; '.join(changes) or 'nothing to change'}.")
        uid, username = ensure_support_user(sf)
        print(f"Support user {username}: RM_Support_Read {assign(sf, uid, 'RM_Support_Read')}.")
    except SalesforceError as e:
        print(f"Salesforce refused: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
