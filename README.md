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
