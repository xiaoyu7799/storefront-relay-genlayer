"""Offline contract tests. The stand-in models independent observations, never live consensus."""
import importlib.util
import json
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace
import unittest


class UserError(Exception):
    pass


class Disagreement(Exception):
    pass


def identity(method):
    return method


def agreement(query):
    leader = query()
    if leader != query():
        raise Disagreement
    return leader


sdk = ModuleType("genlayer")
sdk.Address = str
sdk.TreeMap = dict
sdk.u256 = int
sdk.gl = SimpleNamespace(
    Contract=object, vm=SimpleNamespace(UserError=UserError), public=SimpleNamespace(view=identity, write=identity),
    message=SimpleNamespace(sender_address="publisher"),
    eq_principle=SimpleNamespace(strict_eq=agreement),
    nondet=SimpleNamespace(web=SimpleNamespace(get=None)),
)
path = Path(__file__).parents[1] / "contracts" / "storefront_relay.py"
spec = importlib.util.spec_from_file_location("storefront_under_test", path)
module = importlib.util.module_from_spec(spec)
previous = sys.modules.get("genlayer")
sys.modules["genlayer"] = sdk
try:
    spec.loader.exec_module(module)
finally:
    if previous is None:
        del sys.modules["genlayer"]
    else:
        sys.modules["genlayer"] = previous


def response(version="1.0", app_id=123, bundle="org.example.app"):
    return SimpleNamespace(status=200, body=json.dumps({
        "resultCount": 1, "results": [{"trackId": app_id, "bundleId": bundle, "version": version}],
    }))


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        self.contract = module.StorefrontRelay()
        self.contract.tickets = {}
        sdk.gl.message.sender_address = "publisher"
        sdk.gl.nondet.web.get = lambda _: response()
        self.contract.open_ticket("Launch", "partner", 123, "1.0", "us,gb")
        sdk.gl.message.sender_address = "partner"

    def ticket(self):
        return json.loads(self.contract.ticket(1))

    def test_release_and_repeat(self):
        self.contract.verify(1)
        self.assertEqual(self.ticket()["state"], "READY")
        self.contract.release(1)
        self.assertEqual(self.ticket()["state"], "RELEASED")
        with self.assertRaises(UserError):
            self.contract.release(1)
        self.assertEqual(self.ticket()["checks"], 2)

    def test_release_rechecks_mixed_storefronts(self):
        self.contract.verify(1)
        sdk.gl.nondet.web.get = lambda url: response("0.9") if "country=gb" in url else response()
        self.contract.release(1)
        self.assertEqual(self.ticket()["state"], "BLOCKED")
        self.assertEqual([row["state"] for row in self.ticket()["observations"]], ["MATCH", "VERSION_MISMATCH"])

    def test_missing_source_and_malformed_payload(self):
        sdk.gl.nondet.web.get = lambda url: (
            SimpleNamespace(status=503, body=b"down") if "country=gb" in url else
            SimpleNamespace(status=200, body=b'{"resultCount":0,"results":[]}')
        )
        self.contract.verify(1)
        self.assertEqual(self.ticket()["state"], "SOURCE_UNAVAILABLE")
        self.assertEqual([row["state"] for row in self.ticket()["observations"]], ["ABSENT", "SOURCE_UNAVAILABLE"])
        sdk.gl.nondet.web.get = lambda _: SimpleNamespace(status=200, body=b"not JSON")
        self.contract.verify(1)
        self.assertTrue(all(row["state"] == "SOURCE_UNAVAILABLE" for row in self.ticket()["observations"]))

    def test_disagreement_preserves_pending(self):
        samples = iter([response(), response(), response("0.9"), response()])
        sdk.gl.nondet.web.get = lambda _: next(samples)
        with self.assertRaises(Disagreement):
            self.contract.verify(1)
        self.assertEqual(self.ticket()["state"], "PENDING")
        self.assertEqual(self.ticket()["checks"], 0)

    def test_unauthorized_and_premature_release(self):
        with self.assertRaises(UserError):
            self.contract.release(1)
        sdk.gl.message.sender_address = "observer"
        with self.assertRaises(UserError):
            self.contract.verify(1)
        self.assertEqual(self.ticket()["state"], "PENDING")

    def test_cross_market_bundle_mismatch_and_unknown_ticket(self):
        sdk.gl.nondet.web.get = lambda url: response(bundle="org.other.app") if "country=gb" in url else response()
        self.contract.verify(1)
        self.assertEqual(self.ticket()["state"], "BLOCKED")
        with self.assertRaises(UserError):
            self.contract.verify(2)
