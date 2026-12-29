-- Agentic commerce (docs/api/AGENTS.md; decided 2026-12-29). New columns with defaults, new tables and two wider activity_log
-- checks, so the previous release reads and writes as before; rolling back needs nothing removed.

-- Settings › Agents: AI agents may shop at every store unless its merchant turns it off (§2). Cross-store comparison lists a
-- store's products only once its merchant opts in, and never where its partner has turned it off for all its stores (§6).
alter table store add column agent_access boolean not null default true;
alter table store add column cross_store_listing boolean not null default false;
alter table partner add column cross_store_allowed boolean not null default true;

-- The store's return policy as data an agent and a feed can read (§5), beside each product's own returns text.
alter table store add column returns_accepted boolean;
alter table store add column return_window_days integer check (return_window_days between 0 and 365);
alter table store add column return_shipping_paid_by text check (return_shipping_paid_by in ('customer', 'store'));
alter table store add column refund_method text check (refund_method in ('original_payment', 'store_credit', 'exchange'));
alter table store add constraint store_return_policy check (returns_accepted is not false or (return_window_days is null and return_shipping_paid_by is null));
grant select (agent_access, cross_store_listing, returns_accepted, return_window_days, return_shipping_paid_by, refund_method) on store to app_request, app_shop;

-- A product's brand (§5), for agents, feeds and matching across stores by brand and model.
alter table product add column brand text check (char_length(brand) between 1 and 120);
grant update (brand) on product to app_request, app_supplier;
grant select (brand) on product to app_shop;
create index product_brand_idx on product (lower(brand)) where brand is not null and deleted_at is null;

-- Where an order came from (§7): the storefront, the shop app or an agent, and which agent; older orders have neither.
alter table "order" add column source text check (source in ('storefront', 'app', 'agent'));
alter table "order" add column agent text check (char_length(agent) between 1 and 60);
grant select (source, agent) on "order" to app_request, app_shop;

-- The log names an agent as the actor and the MCP server as where it happened (LOGGING §4). Added `not valid`, so this
-- transaction scans no rows; 0462 validates them in its own, without blocking log writes.
alter table activity_log drop constraint activity_log_actor_kind_check;
alter table activity_log add constraint activity_log_actor_kind_check check (
  actor_kind in ('staff', 'partner_user', 'person', 'customer', 'rider', 'api_key', 'app_grant', 'support_session', 'job', 'provider', 'anonymous', 'agent')
) not valid;
alter table activity_log drop constraint activity_log_api_check;
alter table activity_log add constraint activity_log_api_check check (api in ('admin', 'platform', 'store', 'shop', 'delivery', 'system', 'mcp')) not valid;

-- OAuth for agents acting for a store's signed-in customer (§3): clients registered by themselves, a one-time code bound to
-- its PKCE challenge, and access tokens; hashes only, never a value. A client is the store's own, as its customers are.
create table agent_client (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references store (id),
  client_name text not null check (char_length(client_name) between 1 and 100),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 5),
  -- The registering address, hashed with its store, to cap one caller; emptied after the hour it is counted (docs/api/AGENTS.md §7).
  registered_from text check (registered_from ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
create index agent_client_store_idx on agent_client (store_id, created_at);
create index agent_client_registered_idx on agent_client (created_at) where registered_from is not null;

create table agent_grant (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  client_id uuid not null references agent_client (id) on delete cascade,
  store_id uuid not null references store (id),
  customer_id uuid not null references customer (id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table agent_token (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  client_id uuid not null references agent_client (id) on delete cascade,
  store_id uuid not null references store (id),
  customer_id uuid not null references customer (id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index agent_token_customer_idx on agent_token (store_id, customer_id) where revoked_at is null;

do $$
declare
  t text;
begin
  foreach t in array array['agent_client', 'agent_grant', 'agent_token'] loop
    execute format('grant select, insert, update, delete on %I to app_system', t);
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy %I on %I for all to app_system using (true) with check (true)', t || '_system', t);
    -- Every role pinned to its scope, as on each tenant table; only app_system holds a grant.
    execute format($p$create policy request_scope on %I as restrictive for all to app_request
      using (app_setting_text('app.scope') in ('store', 'shop')) with check (app_setting_text('app.scope') in ('store', 'shop'))$p$, t);
    execute format($p$create policy partner_scope on %I as restrictive for all to app_partner
      using (app_setting_text('app.scope') = 'partner') with check (app_setting_text('app.scope') = 'partner')$p$, t);
    execute format($p$create policy platform_scope on %I as restrictive for all to app_platform
      using (app_setting_text('app.scope') = 'platform') with check (app_setting_text('app.scope') = 'platform')$p$, t);
    execute format($p$create policy system_scope on %I as restrictive for all to app_system
      using (app_setting_text('app.scope') = 'system') with check (app_setting_text('app.scope') = 'system')$p$, t);
  end loop;
end
$$;
