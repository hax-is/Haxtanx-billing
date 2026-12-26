alter table public.bank_sms_events
  add column if not exists sender_bank text;
