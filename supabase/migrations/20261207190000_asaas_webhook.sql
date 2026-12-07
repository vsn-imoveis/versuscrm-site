create table if not exists public.versus_asaas_webhook_events (event_id text primary key,event text not null,payment_id text,subscription_id text,payload jsonb not null,received_at timestamptz not null default now());
create table if not exists public.versus_asaas_subscriptions (external_reference text primary key,asaas_subscription_id text,asaas_customer_id text,asaas_payment_id text,plan_code text,status text not null,users_limit integer,properties_limit integer,last_event text,last_payment_status text,updated_at timestamptz not null default now());
alter table public.versus_asaas_webhook_events enable row level security;
alter table public.versus_asaas_subscriptions enable row level security;
-- No client policies; server-side service role only.