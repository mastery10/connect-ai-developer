-- One table per kind of record, each (id, data). Row Level Security is ON with no policies:
-- the browser (anon key) can read and write nothing; only the server with the service-role key can.
-- Add narrow policies later, one by one, when a page really needs to read from the browser.
create table if not exists app_users    (id text primary key, data jsonb not null, created_at timestamptz default now());
create table if not exists app_sessions (id text primary key, data jsonb not null, created_at timestamptz default now());
create table if not exists app_orders   (id text primary key, data jsonb not null, created_at timestamptz default now());
create table if not exists app_events   (id text primary key, data jsonb not null, created_at timestamptz default now());
create table if not exists app_files    (id text primary key, data jsonb not null, created_at timestamptz default now());
alter table app_users    enable row level security;
alter table app_sessions enable row level security;
alter table app_orders   enable row level security;
alter table app_events   enable row level security;
alter table app_files    enable row level security;
create index if not exists app_users_email on app_users ((data->>'email'));
create index if not exists app_orders_user on app_orders ((data->>'user'));
create index if not exists app_files_user on app_files ((data->>'user'));
