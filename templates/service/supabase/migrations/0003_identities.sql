-- Social logins (Kakao, Naver, Google): one row per connected login, id = <provider>:<the provider's user id>.
-- Row Level Security is ON with no policies, like the other tables: only the server (service-role key) reads and writes.
create table if not exists app_identities (id text primary key, data jsonb not null, created_at timestamptz default now());
alter table app_identities enable row level security;
create index if not exists app_identities_user on app_identities ((data->>'user'));
create index if not exists app_orders_refund on app_orders ((data->>'refundState'));
