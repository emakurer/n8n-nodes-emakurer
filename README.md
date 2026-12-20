# n8n-nodes-emakurer

Official n8n community node for **EMA Kurer ApS** Customer API v1 — evening parcel delivery on Sjælland (18:15–22:30).

## Features / Funktioner

- **Credential (`EMA Kurer API`)**: Authenticates with `X-EMA-API-Key` (`ema_test_...` or `ema_live_...`), configurable Base URL (default `https://api.emakurer.dk/api/v1`), and built-in connection test against `GET /health`.
- **Operations**:
  - **Create Shipment** (`POST /parcels`): Creates a parcel with local Sjælland postal validation, dry-parcel validation (no chilled/frozen goods), and max 11 kg weight validation.
  - **Track Shipment** (`GET /parcels/{trackingNumber}`): Fetches current parcel status and full event timeline.
  - **Get Label** (`GET /parcels/{trackingNumber}/label.pdf` or `.zpl`): Downloads shipping label as n8n binary data (PDF or ZPL).
  - **Cancel Shipment** (`POST /parcels/{trackingNumber}/cancel`): Cancels an unpicked shipment.
  - **Get Proof of Delivery (POD)** (`GET /parcels/{trackingNumber}/pod`): Retrieves delivery timestamp, recipient, GPS coordinates, photo and signature URLs.
  - **Check Coverage** (local helper): Evaluates Sjælland postal eligibility (1000–3699, 4000–4799 excl. non-bridged ferry islands 4244, 4245, 4305, 4592), Danish cut-off (`Europe/Copenhagen`, default `16:00`), dry-parcel rules, and 11 kg limit without making an HTTP call.

## Delivery Rules / Leveringsregler

- **Coverage**: Road-connected Sjælland, Møn and Bogø (`1000–3699` and `4000–4799`). Bornholm (`3700–3799`), ferry islands (`4244, 4245, 4305, 4592`), Lolland-Falster (`4800–4999`), Fyn and Jylland are excluded.
- **Parcel type**: Standard dry parcels only — no chilled, frozen or temperature-controlled goods.
- **Max weight**: 11 kg per parcel.

## Installation (when published)

In n8n: **Settings → Community Nodes → Install** → `n8n-nodes-emakurer`.

## Local Development

```bash
npm install
npm run typecheck
npm run build
npm test
npm pack --dry-run
```

## License

MIT © EMA Kurer ApS — [emakurer.dk](https://emakurer.dk)
