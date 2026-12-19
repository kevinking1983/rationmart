"""The Salesforce configuration and its deployment, checked without an org: the files are valid and
say what we mean, the zip is what the Metadata API expects, and the deploy steps run once and
safely again."""
import io
import json
import zipfile
import xml.etree.ElementTree as ET

import pytest

from integrations.salesforce import deploy as D
from integrations.salesforce.client import Salesforce, SalesforceError

NS = {"m": "http://soap.sforce.com/2006/04/metadata"}


def xml(path):
    return ET.parse(D.CONFIG / path).getroot()


def test_every_config_file_is_valid_xml_in_the_metadata_namespace():
    for folder, (_, ext) in D.TYPES.items():
        for f in (D.CONFIG / folder).glob(f"*{ext}"):
            assert ET.parse(f).getroot().tag.startswith("{http://soap.sforce.com/2006/04/metadata}"), f


def test_the_rules_say_what_the_tests_expect():
    rules = {r.find("m:fullName", NS).text: r for r in xml("objects/Order.object").findall("m:validationRules", NS)}
    assert set(rules) == {"RM_Needs_Ration_Number", "RM_No_Future_Start"}
    assert all(r.find("m:active", NS).text == "true" for r in rules.values())
    assert rules["RM_Needs_Ration_Number"].find("m:errorConditionFormula", NS).text == "ISBLANK(PoNumber)"
    assert rules["RM_No_Future_Start"].find("m:errorConditionFormula", NS).text == "EffectiveDate > TODAY()"
    assert "RationMart order number" in rules["RM_Needs_Ration_Number"].find("m:errorMessage", NS).text


def test_quotes_are_turned_on():
    root = xml("settings/Quote.settings")
    assert root.tag.endswith("}QuoteSettings") and root.find("m:enableQuote", NS).text == "true"


def test_the_flow_flags_activated_orders_from_5000_before_save():
    f = xml("flows/RM_Order_Review_Flag.flow")
    start = f.find("m:start", NS)
    assert start.find("m:object", NS).text == "Order"
    assert start.find("m:triggerType", NS).text == "RecordBeforeSave"
    filters = {x.find("m:field", NS).text: x for x in start.findall("m:filters", NS)}
    assert filters["Status"].find("m:value/m:stringValue", NS).text == "Activated"
    assert filters["TotalAmount"].find("m:operator", NS).text == "GreaterThanOrEqualTo"
    assert float(filters["TotalAmount"].find("m:value/m:numberValue", NS).text) == 5000
    assert f.find("m:assignments/m:assignmentItems/m:assignToReference", NS).text == "$Record.Review_Required__c"
    assert f.find("m:status", NS).text == "Active"


def test_support_may_read_and_never_change():
    ps = xml("permissionsets/RM_Support_Read.permissionset")
    for o in ps.findall("m:objectPermissions", NS):
        assert o.find("m:allowRead", NS).text == "true"
        for k in ("allowCreate", "allowEdit", "allowDelete", "modifyAllRecords"):
            assert o.find(f"m:{k}", NS).text == "false", (o.find("m:object", NS).text, k)
    assert all(f.find("m:editable", NS).text == "false" for f in ps.findall("m:fieldPermissions", NS))
    perms = {u.find("m:name", NS).text for u in ps.findall("m:userPermissions", NS)}
    assert perms == {"ApiEnabled", "LightningExperienceUser"}


def test_the_zip_has_a_manifest_naming_every_component():
    z = zipfile.ZipFile(io.BytesIO(D.build_zip("62.0")))
    names = set(z.namelist())
    assert names == {"package.xml", "objects/Order.object", "objects/Opportunity.object", "flows/RM_Order_Review_Flag.flow",
                     "permissionsets/RM_CI_Admin.permissionset", "permissionsets/RM_Support_Read.permissionset",
                     "settings/Quote.settings"}
    pkg = ET.fromstring(z.read("package.xml"))
    got = {t.find("m:name", NS).text: [m.text for m in t.findall("m:members", NS)] for t in pkg.findall("m:types", NS)}
    assert got == {"CustomObject": ["Opportunity", "Order"], "Flow": ["RM_Order_Review_Flag"],
                   "PermissionSet": ["RM_CI_Admin", "RM_Support_Read"], "Settings": ["Quote"]}
    assert pkg.find("m:version", NS).text == "62.0"


class FakeOrg:
    """Enough of an org for the deploy steps: records what was asked, answers like Salesforce."""

    def __init__(self, deploy_status="Succeeded", active_flow=False, support_exists=False, assigned=()):
        self.version, self.org_id, self.user_id = "62.0", "00DAB0000001xyzABC", "005AB0000000adm"
        self.calls, self.status, self.polls = [], deploy_status, 0
        self.active_flow, self.support_exists, self.assigned = active_flow, support_exists, set(assigned)

    def describe(self, sobject):
        # as the live runs showed: PO Number, Description and the account number are under field-level
        # security; Status, EffectiveDate and an account's Name are required, so they cannot be granted
        return {"Order": {"fields": [{"name": "PoNumber", "permissionable": True}, {"name": "Description", "permissionable": True},
                                     {"name": "TotalAmount", "permissionable": False}, {"name": "Status", "permissionable": False},
                                     {"name": "EffectiveDate", "permissionable": False}]},
                "Account": {"fields": [{"name": "AccountNumber", "permissionable": True}, {"name": "Type", "permissionable": True},
                                       {"name": "Name", "permissionable": False}]}}[sobject]

    def deploy_zip(self, z, options):
        self.calls.append(("deploy", options, z))
        return {"id": "0Af1"}

    def deploy_status(self, did):
        self.polls += 1
        done = self.polls >= 2
        res = {"done": done, "status": self.status if done else "InProgress", "numberComponentsDeployed": 6}
        if done and self.status == "Failed":
            res["details"] = {"componentFailures": [{"componentType": "Flow", "fullName": "RM_Order_Review_Flag",
                                                     "problem": "Field TotalAmount is not filterable"}]}
        return {"deployResult": res}

    def tooling_query(self, soql):
        return [{"Id": "300F", "ActiveVersionId": "301B" if self.active_flow else None, "LatestVersionId": "301B",
                 "LatestVersion": {"VersionNumber": 3}}]

    def tooling_update(self, sobject, rid, fields):
        self.calls.append(("activate", sobject, rid, fields))

    def query(self, soql):
        if "FROM PermissionSet WHERE" in soql:
            return [{"Id": "0PS" + soql.split("'")[1]}]
        if "FROM PermissionSetAssignment" in soql:
            return [{"Id": "0Pa"}] if any(a in soql for a in self.assigned) else []
        if "Alias = 'rmsupp'" in soql:
            return [{"Id": "005SUP", "Username": "support.x@rationmart.test"}] if self.support_exists else []
        if "FROM Profile" in soql:
            return [{"Name": "Minimum Access - Salesforce", "Id": "00eMIN"}, {"Name": "Standard User", "Id": "00eSTD"}]
        if "SELECT Email FROM User" in soql:
            return [{"Email": "owner@example.com"}]
        raise AssertionError(soql)

    def create(self, sobject, fields):
        self.calls.append(("create", sobject, fields))
        return {"User": "005NEW", "PermissionSetAssignment": "0PaNEW"}[sobject]


def test_deploy_waits_for_the_result_and_never_runs_org_tests(monkeypatch):
    monkeypatch.setattr(D.time, "sleep", lambda s: None)
    org = FakeOrg()
    assert D.deploy(org)["status"] == "Succeeded" and org.polls == 2
    opts = org.calls[0][1]
    assert opts["checkOnly"] is False and opts["rollbackOnError"] is True and opts["testLevel"] == "NoTestRun"


def test_a_failed_deploy_names_the_component_and_the_problem(monkeypatch):
    monkeypatch.setattr(D.time, "sleep", lambda s: None)
    with pytest.raises(SystemExit) as e:
        D.deploy(FakeOrg("Failed"))
    assert "Flow RM_Order_Review_Flag: Field TotalAmount is not filterable" in str(e.value)


def test_an_inactive_flow_is_activated_and_an_active_one_left_alone():
    org = FakeOrg(active_flow=False)
    assert D.activate_flow(org) == "activated version 3"
    assert org.calls[-1] == ("activate", "FlowDefinition", "300F", {"Metadata": {"activeVersionNumber": 3}})
    org2 = FakeOrg(active_flow=True)
    assert D.activate_flow(org2) == "already active" and not org2.calls


def test_first_run_creates_the_support_user_once_and_assigns_its_set():
    org = FakeOrg()
    uid, username = D.ensure_support_user(org)
    user = org.calls[-1][2]
    assert uid == "005NEW" and username == "support.00dab0000001xyz@rationmart.test" == user["Username"]
    assert user["ProfileId"] == "00eMIN" and user["Alias"] == "rmsupp" and user["Email"] == "owner@example.com"
    assert D.assign(org, uid, "RM_Support_Read") == "assigned"
    assert org.calls[-1] == ("create", "PermissionSetAssignment", {"AssigneeId": "005NEW", "PermissionSetId": "0PSRM_Support_Read"})


class FakeLayouts:
    def __init__(self):
        self.saved, self.layout = 0, {"layoutSections": [
            {"label": "Order Information", "layoutColumns": [
                {"layoutItems": [{"field": "AccountId", "behavior": "Required"}]},
                {"layoutItems": [{"field": "ContractId", "behavior": "Required"}]}]},
            {"label": "Links", "layoutColumns": None}], "relatedLists": [
                {"relatedList": "RelatedOrderItemList", "quickActions": ["MassEdit"]},
                {"relatedList": "RelatedNoteList", "quickActions": ["Other"]}]}

    def tooling_query(self, soql):
        return [{"Id": "00h1", "Name": "Order Layout"}]

    def tooling_get(self, sobject, rid):
        return {"Metadata": json.loads(json.dumps(self.layout))}

    def tooling_update(self, sobject, rid, fields):
        if any("quickActions" in r for r in fields["Metadata"]["relatedLists"] if "OrderItem" in r["relatedList"]):
            raise AssertionError("Mass quick actions don't support OrderItem")
        self.saved, self.layout = self.saved + 1, fields["Metadata"]


def test_the_order_layout_shows_our_fields_once_and_keeps_the_rest():
    org = FakeLayouts()
    assert D.fit_order_layouts(org) == {"Order Layout": ["ContractId no longer required", "PoNumber added", "Review_Required__c added",
        "unsupported mass actions dropped from RelatedOrderItemList: ['MassEdit']"]}
    left, right = org.layout["layoutSections"][0]["layoutColumns"]
    assert [(i["field"], i["behavior"]) for i in left["layoutItems"]] == [
        ("AccountId", "Required"), ("PoNumber", "Edit"), ("Review_Required__c", "Edit")]
    assert right["layoutItems"] == [{"field": "ContractId", "behavior": "Edit"}]
    assert org.layout["relatedLists"] == [{"relatedList": "RelatedOrderItemList"},
                                          {"relatedList": "RelatedNoteList", "quickActions": ["Other"]}]
    assert D.fit_order_layouts(org) == {"Order Layout": []} and org.saved == 1


def test_a_layout_that_lost_something_when_saved_stops_the_deploy():
    class Forgetful(FakeLayouts):
        def tooling_update(self, sobject, rid, fields):
            super().tooling_update(sobject, rid, {"Metadata": {**fields["Metadata"], "relatedLists": []}})

    org = Forgetful()
    org.layout["relatedLists"] = [{"relatedList": "RelatedNoteList", "quickActions": []}]
    with pytest.raises(SystemExit, match="lost .*RelatedNoteList"):
        D.fit_order_layouts(org)


class Passwords:
    """An admin and a user in one: remembers the password set, then the change."""

    def __init__(self, refuse=False):
        self.given, self.refuse = [], refuse

    def set_password(self, uid, password):
        self.given.append(password)

    def change_own_password(self, old, new):
        self.given += [old, new]
        if self.refuse:
            raise SalesforceError(500, {"error": "INVALID_OLD_PASSWORD"})


def test_the_user_replaces_the_password_the_admin_set_with_another_random_one(capsys):
    org = Passwords()
    D.settle_password(org, "005SUP", lambda: org)
    first, old, new = org.given
    assert first == old != new and min(len(first), len(new)) >= 32
    assert capsys.readouterr() == ("", "")


def test_a_refused_password_change_says_why_without_showing_a_password():
    org = Passwords(refuse=True)
    with pytest.raises(RuntimeError, match="INVALID_OLD_PASSWORD") as e:
        D.settle_password(org, "005SUP", lambda: org)
    shown = str(e.getrepr(style="long", funcargs=True))
    assert e.value.__context__ is None and not [p for p in org.given if p in shown]


def test_a_second_run_creates_nothing():
    org = FakeOrg(support_exists=True, assigned={"005SUP"})
    assert D.ensure_support_user(org) == ("005SUP", "support.x@rationmart.test")
    assert D.assign(org, "005SUP", "RM_Support_Read") == "already assigned"
    assert not [c for c in org.calls if c[0] == "create"]


def test_the_token_says_who_it_acts_as():
    sf = Salesforce("https://x.my.salesforce.com", "t", version="62.0",
                    identity="https://login.salesforce.com/id/00DAB0000001xyzABC/005AB0000000admXYZ")
    assert (sf.org_id, sf.user_id) == ("00DAB0000001xyzABC", "005AB0000000admXYZ")


def test_the_deploy_request_is_multipart_with_options_then_the_zip(monkeypatch):
    sent = {}
    sf = Salesforce("https://x.my.salesforce.com", "t", version="62.0")

    def raw(method, path, data, ctype):
        sent.update(method=method, path=path, data=data, ctype=ctype)
        return {"id": "0Af1"}
    monkeypatch.setattr(sf, "_raw", raw)
    sf.deploy_zip(b"PK-zip-bytes", {"testLevel": "NoTestRun"})
    boundary = sent["ctype"].split("boundary=")[1]
    parts = sent["data"].split(f"--{boundary}".encode())
    assert sent["method"] == "POST" and sent["path"] == "/services/data/v62.0/metadata/deployRequest"
    assert b'name="json"' in parts[1] and json.loads(parts[1].split(b"\r\n\r\n", 1)[1]) == {"deployOptions": {"testLevel": "NoTestRun"}}
    assert b'name="file"; filename="deploy.zip"' in parts[2] and parts[2].endswith(b"PK-zip-bytes\r\n")
    assert parts[-1] == b"--\r\n"


def test_support_is_granted_only_the_order_fields_salesforce_lets_it_grant(monkeypatch):
    monkeypatch.setattr(D.time, "sleep", lambda s: None)
    org = FakeOrg()
    D.deploy(org)
    z = zipfile.ZipFile(io.BytesIO(org.calls[0][2]))
    ps = ET.fromstring(z.read("permissionsets/RM_Support_Read.permissionset"))
    reads = {f.find("m:field", NS).text: f for f in ps.findall("m:fieldPermissions", NS)}
    assert set(reads) == {"Order.Review_Required__c", "Order.PoNumber", "Order.Description",
                          "Account.AccountNumber", "Account.Type"}
    assert all(f.find("m:readable", NS).text == "true" and f.find("m:editable", NS).text == "false" for f in reads.values())
    tags = [c.tag.split("}")[1] for c in ps]                     # Metadata API order: fieldPermissions before hasActivationRequired
    assert tags.index("hasActivationRequired") > max(i for i, t in enumerate(tags) if t == "fieldPermissions")
    admin = ET.fromstring(z.read("permissionsets/RM_CI_Admin.permissionset"))
    assert [f.find("m:field", NS).text for f in admin.findall("m:fieldPermissions", NS)] == \
        ["Order.Review_Required__c", "Opportunity.Chargebee_Subscription__c"]


def test_granting_twice_adds_nothing():
    once = D.with_field_reads((D.CONFIG / "permissionsets/RM_Support_Read.permissionset").read_bytes(), "Order", ["PoNumber"])
    assert D.with_field_reads(once, "Order", ["PoNumber"]) == once
