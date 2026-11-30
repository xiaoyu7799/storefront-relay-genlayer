# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
from genlayer import *
import json

LOOKUP = "https://itunes.apple.com/lookup?entity=software"
MARKETS = ("us", "gb", "ca", "au", "jp", "de", "fr", "sg", "kr", "br", "in", "mx")


def valid_version(version: str) -> bool:
    return 1 <= len(version) <= 32 and all(
        part and all(c in "0123456789" for c in part) for part in version.split(".")
    )


def observe(app_id: int, expected: str, market: str) -> dict:
    response = gl.nondet.web.get(LOOKUP + "&country=" + market + "&id=" + str(app_id))
    verdict = {"market": market, "state": "SOURCE_UNAVAILABLE", "version": "", "bundle": ""}
    if response.status != 200:
        return verdict
    try:
        payload = json.loads(response.body)
        rows = payload.get("results") if isinstance(payload, dict) else None
        if not isinstance(rows, list) or payload.get("resultCount") != len(rows):
            return verdict
        if not rows:
            verdict["state"] = "ABSENT"
            return verdict
        if len(rows) != 1 or not isinstance(rows[0], dict) or rows[0].get("trackId") != app_id:
            return verdict
        version = rows[0].get("version")
        bundle = rows[0].get("bundleId")
        if isinstance(version, str) and valid_version(version) and isinstance(bundle, str) and 0 < len(bundle) <= 160:
            verdict.update({"version": version, "bundle": bundle,
                            "state": "MATCH" if expected == version else "VERSION_MISMATCH"})
    except (ValueError, TypeError):
        pass
    return verdict


def verify_markets(app_id: int, expected: str, markets: list) -> list:
    def query():
        return json.dumps([observe(app_id, expected, market) for market in markets], sort_keys=True)

    return json.loads(gl.eq_principle.strict_eq(query))


class StorefrontRelay(gl.Contract):
    total: u256
    tickets: TreeMap[u256, str]

    def __init__(self):
        self.total = u256(0)

    def _ticket(self, ticket_id: u256) -> dict:
        if ticket_id not in self.tickets:
            raise gl.vm.UserError("Release ticket does not exist")
        return json.loads(self.tickets[ticket_id])

    @gl.public.view
    def count(self) -> u256:
        return self.total

    @gl.public.view
    def ticket(self, ticket_id: u256) -> str:
        return json.dumps(self._ticket(ticket_id))

    @gl.public.write
    def open_ticket(self, edition: str, recipient: Address, app_id: u256, version: str, markets: str) -> None:
        publisher = gl.message.sender_address
        edition = edition.strip()
        regions = markets.split(",")
        if not 1 <= len(edition) <= 80 or not 1 <= app_id <= 999999999999:
            raise gl.vm.UserError("Enter a campaign name and a valid App Store ID")
        if not valid_version(version) or len(markets) > 8 or not 2 <= len(regions) <= 3:
            raise gl.vm.UserError("Declare an exact version and two or three storefronts")
        if len(set(regions)) != len(regions) or any(region not in MARKETS for region in regions):
            raise gl.vm.UserError("Storefronts must be supported and unique")
        if recipient == publisher or recipient == Address("0x0000000000000000000000000000000000000000"):
            raise gl.vm.UserError("Choose a different campaign partner")
        self.total = u256(self.total + 1)
        self.tickets[self.total] = json.dumps({
            "edition": edition, "editor": str(publisher), "recipient": str(recipient),
            "object": int(app_id), "version": version, "markets": regions,
            "state": "PENDING", "observations": [], "checks": 0,
        })

    def _evaluate(self, ticket_id: u256, release: bool) -> None:
        ticket = self._ticket(ticket_id)
        if Address(ticket["recipient"]) != gl.message.sender_address:
            raise gl.vm.UserError("Only the assigned campaign partner can check or release")
        if ticket["state"] == "RELEASED":
            raise gl.vm.UserError("This campaign has already been released")
        if release and ticket["state"] != "READY":
            raise gl.vm.UserError("Every storefront must pass before the campaign can be released")
        observations = verify_markets(ticket["object"], ticket["version"], ticket["markets"])
        if any(row["state"] == "SOURCE_UNAVAILABLE" for row in observations):
            status = "SOURCE_UNAVAILABLE"
        elif all(row["state"] == "MATCH" for row in observations) and len({row["bundle"] for row in observations}) == 1:
            status = "RELEASED" if release else "READY"
        else:
            status = "BLOCKED"
        ticket.update({"state": status, "observations": observations, "checks": ticket["checks"] + 1})
        self.tickets[ticket_id] = json.dumps(ticket)

    @gl.public.write
    def verify(self, ticket_id: u256) -> None:
        self._evaluate(ticket_id, False)

    @gl.public.write
    def release(self, ticket_id: u256) -> None:
        self._evaluate(ticket_id, True)
