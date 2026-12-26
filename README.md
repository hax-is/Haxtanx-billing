# Haxtanx Billing — bank SMS webhook starter

This repository currently contains only the webhook starter; it does not yet contain the billing portal or invoice schema.

## Endpoints

- `POST /api/bank/mcb`
- `POST /api/bank/kotak`

Send JSON such as:

```json
{ "body": "Full original bank notification SMS text" }
```

Authenticate with `Authorization: Bearer <BANK_SMS_WEBHOOK_SECRET>`. Do not put the secret in a URL or commit it to Git.

## Environment variables

Configure these in Vercel (and locally, if applicable):

- `BANK_SMS_WEBHOOK_SECRET`: long random secret shared with the SMS-forwarder app.
- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only service-role key. Never expose it to browser code.

Run `supabase/migrations/202612260001_bank_sms_events.sql` in the Supabase SQL editor before sending messages.

## SMS forwarder setup

Configure the MCB phone to POST to `https://<your-vercel-domain>/api/bank/mcb` and the Kotak phone to `https://<your-vercel-domain>/api/bank/kotak`. Use the same JSON body shape above and the Bearer authorization header. Forward only bank transaction alerts; do not forward OTPs or unrelated messages.

## Safety and current scope

- Only POST is accepted; provider names are allow-listed and requests require a shared secret.
- Parsed notifications are stored with `needs_review`; this endpoint never marks an invoice paid.
- Duplicate provider transaction IDs and identical repeated SMS messages are rejected by database uniqueness constraints.
- SMS parsing is best-effort. Sender name, amount, and transaction reference may remain null if the bank changes its template. Review the original notification before taking action.
- A notification SMS is not bank-authoritative proof of settlement. Reconcile with bank records before final settlement.
- Invoice matching/automatic confirmation is intentionally not implemented because this repository has no billing code, invoice schema, or payment workflow yet.
