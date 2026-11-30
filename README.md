# Storefront Relay

[Live release desk](https://xiaoyu7799.github.io/storefront-relay-genlayer/) · [Studionet contract](https://explorer-studio.genlayer.com/address/0x237482a3c7BF822fefaF8DA37721533018704F97)

Storefront Relay gives iOS publishers and campaign partners a shared launch gate. A release ticket fixes the App Store ID, exact build version and two or three storefronts. The assigned partner can publish a machine-readable launch manifest after GenLayer verifies that the specified build is visible in every market.

## Release flow

1. The publisher opens a ticket and assigns the campaign partner's wallet.
2. The partner checks the selected storefronts. Each validator queries Apple's official ID-based lookup separately. Agreement is evaluated over the normalized per-market snapshot of status, bundle ID and version.
3. When every market lists the desired version under one bundle, the ticket becomes **Ready**. The partner signs a release, which repeats the independent check before recording **Released**.
4. Anyone can inspect finalized tickets and export a released manifest. A campaign system can gate dispatch by reading the same finalized ticket. Storefront Relay does not buy ads or call campaign APIs.

A missing app, wrong version or inconsistent bundle blocks release. An unusable response leaves the ticket retryable. A validator disagreement cannot publish the proposed result. The partner can recheck after the catalog changes. The released record is immutable.

The catalog snapshot establishes public metadata at check time. Apple may serve cached views and can change storefront availability after release. The contract does not verify device-specific installability, publisher control of the Apple listing, or private rollout settings. Campaign tickets and wallet addresses are public. The demo app is used as a public catalog example and has no affiliation with this project.

## Live examples

- [Released campaign](https://xiaoyu7799.github.io/storefront-relay-genlayer/?ticket=1#desk). The US and UK storefronts returned the target version and matching bundle. Visitors can download the final launch manifest.
- [Blocked campaign](https://xiaoyu7799.github.io/storefront-relay-genlayer/?ticket=2#desk). Both storefronts returned a version different from the ticket. The assigned partner could not force release.

## Ticket #4 release evidence

[Open ticket #4 on the live release desk](https://xiaoyu7799.github.io/storefront-relay-genlayer/?ticket=4#desk) to inspect its finalized state, open the release transaction, and download `launch-4.json`. Ticket #4 opens by default. The example links also expose tickets #1 and #2.

| Action | Stable Studionet transaction |
| --- | --- |
| Publisher opens the release ticket | [Open](https://explorer-studio.genlayer.com/tx/0x87132c1cb924c5aaef42c68659c1ecb22fbbe96adb05c3cc59a5e72f7245d331) |
| Assigned partner checks storefronts | [Verify](https://explorer-studio.genlayer.com/tx/0xcc52dda47255914777d4fc721d4d033beda96e497d9ef6092d67036430aff529) |
| Assigned partner rechecks and releases | [Release](https://explorer-studio.genlayer.com/tx/0x347a4263522ba2af555a45c9ad433ba2a714842612aca0e78368b69c1972c6c7) |

All three receipts are `FINALIZED` with execution `SUCCESS` and consensus `MAJORITY_AGREE`. The active contract returns `RELEASED` for ticket #4 at `latest-final`. Its Apple catalog snapshot records App Store ID `284882215`, bundle `com.facebook.Facebook`, version `588.1`, and `MATCH` in both `us` and `gb`. The [ticket evidence](evidence/ticket-4-final.json) records transaction senders, votes, the final snapshot and the exact deployed-source match. The [read-only browser check](evidence/browser-ticket-4-readonly.json) captures the live page and exported manifest for the active deployment.

## Apple storefront comparison

The recorded Apple Lookup responses are public catalog observations. Hulu (ID `376510438`) returned one matching result in the US and zero in GB. BBC iPlayer (ID `416580485`) returned zero in the US and one matching result in GB. All four lookups returned HTTP 200. The [request index](evidence/apple-storefronts/index.json) records the URLs, collection timestamps and SHA-256 digests. Raw bodies are available for [Hulu US](evidence/apple-storefronts/hulu-us.json), [Hulu GB](evidence/apple-storefronts/hulu-gb.json), [BBC iPlayer US](evidence/apple-storefronts/bbc-iplayer-us.json) and [BBC iPlayer GB](evidence/apple-storefronts/bbc-iplayer-gb.json). These direct API comparisons are separate from Ticket #4's validator-verified Facebook snapshot.

## Run

```sh
npm ci
npm run dev
npm run build
```

Stable Studionet uses chain ID 61999 and RPC `https://studio.genlayer.com/api`. The connected MetaMask or OKX provider signs writes through the locked JavaScript SDK. Demo accounts live in browser memory and use Studionet test GEN from its faucet. Fetching test GEN sends the public wallet address to Studionet. Reloading or resetting disposes of demo signing keys.

## Integrate

| Method | Access | Result |
| --- | --- | --- |
| `open_ticket(name, partner, app_id, version, markets)` | Publisher | Creates a pending ticket using comma-separated market codes |
| `verify(id)` | Assigned partner | Records storefront observations and readiness |
| `release(id)` | Assigned partner, ready ticket | Rechecks storefronts and publishes the final manifest when eligible |
| `ticket(id)` | Public | Returns JSON with role addresses, scope, state and observations |
| `count()` | Public | Returns the number of tickets |

Use the `latest-final` transaction-hash variant when reading a ticket to drive campaign dispatch.

## Verify

```sh
node scripts/verify-deployment.mjs /tmp/storefront-relay-deployed.py
python -m pip install genvm-linter==0.11.0
genvm-lint check /tmp/storefront-relay-deployed.py
python -m unittest discover -s tests
```

- [Deployed contract configuration](public/deployment.json)
- [Active deployment receipt and deployed-source SHA-256](evidence/active-deployment.json)
- [Ticket navigation and release-link browser acceptance](evidence/browser-release-navigation.json)
- [Studionet execution evidence](evidence/studionet.json)
- [Official GenVM lint](evidence/genvm-lint.txt)
- [Exact deployed-source match](evidence/source-match.json)
- [Desktop and narrow-screen browser checks](evidence/browser-views.json)
- [Controlled EIP-1193 routing](evidence/browser-provider.json)
- [Browser signing and manifest export on the second deployment](evidence/browser-signing-v2.json)
- [Apple Search API](https://performance-partners.apple.com/search-api)

The acceptance script creates its own deployment and accounts. Existing receipt evidence is protected against overwrite. The checked-in receipt file includes expected contract rejections as well as successful writes.

### Deployment history

- [First deployment](evidence/deployment-v1.json) · [Receipts](evidence/studionet-v1.json). The first storefront check failed because this runner exposes the HTTP status as `Response.status`.
- [Second deployment](evidence/deployment-v2.json) · [Receipts](evidence/studionet-v2.json). Catalog checks and release passed. The rejection branches rolled back but raised a runtime attribute error instead of reporting the business reason.
- The active contract reports business refusals through `gl.vm.UserError`. The earlier deployments and their receipts remain available for inspection.
