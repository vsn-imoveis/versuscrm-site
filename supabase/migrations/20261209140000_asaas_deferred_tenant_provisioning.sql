-- Pending billing intents are stored separately from tenant records.
-- No crm_companies, crm_subscriptions, Auth users or memberships are created before payment.
create table if not exists public.versus_asaas_checkout_sessions (
  id uuid primary key default gen_random_uuid(),
  checkout_id text unique,
  external_reference text not null unique,
  plan_code text not null check (plan_code in ('start','essencial','pro','imobiliaria')),
  customer_id text,
  subscription_id text,
  payment_id text,
  customer_data jsonb not null,
  plan_data jsonb not null,
  status text not null default 'creating',
  company_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  provisioned_at timestamptz
);
create index if not exists versus_asaas_checkout_sessions_customer_idx
  on public.versus_asaas_checkout_sessions(customer_id);
create index if not exists versus_asaas_checkout_sessions_subscription_idx
  on public.versus_asaas_checkout_sessions(subscription_id);
alter table public.versus_asaas_checkout_sessions enable row level security;
revoke all on table public.versus_asaas_checkout_sessions from anon, authenticated;
grant all on table public.versus_asaas_checkout_sessions to service_role;

create table if not exists public.versus_asaas_webhook_events (
  event_id text primary key,
  event text not null,
  payment_id text,
  subscription_id text,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text
);
alter table public.versus_asaas_webhook_events enable row level security;
revoke all on table public.versus_asaas_webhook_events from anon, authenticated;
grant all on table public.versus_asaas_webhook_events to service_role;
