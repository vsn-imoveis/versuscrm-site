-- This migration must be applied to the CRM Supabase project used by CRM_SUPABASE_URL.
-- Billing intents are separate from tenant records: they do not create crm_companies,
-- crm_subscriptions, Auth users, memberships or permissions before confirmed payment.

create table if not exists public.versus_asaas_checkout_sessions (
  id uuid primary key default gen_random_uuid(),
  checkout_id text unique,
  external_reference text not null unique,
  plan_code text not null,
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

-- Upgrade installations where the older checkout mapping table already exists.
alter table public.versus_asaas_checkout_sessions add column if not exists id uuid default gen_random_uuid();
alter table public.versus_asaas_checkout_sessions add column if not exists subscription_id text;
alter table public.versus_asaas_checkout_sessions add column if not exists payment_id text;
alter table public.versus_asaas_checkout_sessions add column if not exists customer_data jsonb;
alter table public.versus_asaas_checkout_sessions add column if not exists plan_data jsonb;
alter table public.versus_asaas_checkout_sessions add column if not exists created_at timestamptz not null default now();
alter table public.versus_asaas_checkout_sessions add column if not exists paid_at timestamptz;
alter table public.versus_asaas_checkout_sessions add column if not exists provisioned_at timestamptz;
alter table public.versus_asaas_checkout_sessions alter column company_id drop not null;\n-- Older mapping rows may not have an external reference; new inserts always provide one.
create unique index if not exists versus_asaas_checkout_sessions_id_unique on public.versus_asaas_checkout_sessions(id);
create unique index if not exists versus_asaas_checkout_sessions_external_reference_unique on public.versus_asaas_checkout_sessions(external_reference);
create index if not exists versus_asaas_checkout_sessions_customer_idx on public.versus_asaas_checkout_sessions(customer_id);
create index if not exists versus_asaas_checkout_sessions_subscription_idx on public.versus_asaas_checkout_sessions(subscription_id);
create index if not exists versus_asaas_checkout_sessions_email_status_idx
  on public.versus_asaas_checkout_sessions ((lower(customer_data->>'email')), status);
alter table public.versus_asaas_checkout_sessions enable row level security;
revoke all on table public.versus_asaas_checkout_sessions from anon, authenticated;
grant all on table public.versus_asaas_checkout_sessions to service_role;

create table if not exists public.versus_asaas_webhook_events (
  event_id text primary key,
  event text not null,
  payment_id text,
  subscription_id text,
  payload jsonb not null,
  received_at timestamptz not null default now()
);
alter table public.versus_asaas_webhook_events add column if not exists processed_at timestamptz;
alter table public.versus_asaas_webhook_events add column if not exists processing_error text;
alter table public.versus_asaas_webhook_events enable row level security;
revoke all on table public.versus_asaas_webhook_events from anon, authenticated;
grant all on table public.versus_asaas_webhook_events to service_role;
