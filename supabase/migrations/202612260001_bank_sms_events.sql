create table if not exists public.bank_sms_events (
  id bigint generated always as identity primary key,
  provider text not null check (provider in ('mcb', 'kotak')),
  transaction_id text,
  sender_name text,
  amount numeric(14,2),
  currency text not null check (currency in ('PKR', 'INR')),
  occurred_at_text text,
  raw_sms text not null,
  sms_fingerprint text not null,
  status text not null default 'needs_review'
    check (status in ('needs_review', 'matched', 'rejected', 'duplicate')),
  received_at timestamptz not null default now(),
  reviewed_at timestamptz,
  review_note text
);

create unique index if not exists bank_sms_events_provider_transaction_uidx
  on public.bank_sms_events (provider, transaction_id)
  where transaction_id is not null;

create unique index if not exists bank_sms_events_provider_fingerprint_uidx
  on public.bank_sms_events (provider, sms_fingerprint);

alter table public.bank_sms_events enable row level security;
-- No client-facing policies: only the server-side service-role key may access this table.
