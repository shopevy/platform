-- Shiprocket Checkout (fastrr) on the store's own account (THIRD-PARTY-ACCESS §3.1; DATA-MODEL §7.6): its API key and
-- secret key, sealed as one value with the credential key and never selected for display, and each checkout a shopper
-- opened, holding the cart as we priced it until Fastrr's order places it. Backward-compatible: only new code reads them.

create table checkout_account (
  store_id uuid not null references store (id),
  provider text not null check (provider in ('fastrr')),
  mode text not null check (mode in ('test', 'live')),
  -- The key's last four characters, so Settings can say which key is connected.
  key_hint text not null check (char_length(key_hint) between 1 and 4),
  credentials_sealed text not null,
  connected_by uuid not null,
  connected_at timestamptz(3) not null default now(),
  primary key (store_id, provider)
);

grant select (store_id, provider, mode, key_hint, connected_by, connected_at) on checkout_account to app_request;
grant insert, delete on checkout_account to app_request;
grant select on checkout_account to app_system;

alter table checkout_account enable row level security;
alter table checkout_account force row level security;
create policy checkout_account_system on checkout_account for select to app_system using (true);
create policy checkout_account_store on checkout_account for all to app_request
using (app_setting_text('app.scope') = 'store' and app_setting_text('app.seller_id') = '' and store_id = app_setting_uuid('app.store_id'))
with check (app_setting_text('app.scope') = 'store' and app_setting_text('app.seller_id') = '' and store_id = app_setting_uuid('app.store_id'));
create policy request_scope on checkout_account as restrictive for all to app_request
using (app_setting_text('app.scope') in ('store', 'shop', 'partner', 'platform'))
with check (app_setting_text('app.scope') in ('store', 'shop', 'partner', 'platform'));
create policy partner_scope on checkout_account as restrictive for all to app_partner using (false) with check (false);
create policy platform_scope on checkout_account as restrictive for all to app_platform using (false) with check (false);
create policy system_scope on checkout_account as restrictive for all to app_system
using (app_setting_text('app.scope') = 'system') with check (app_setting_text('app.scope') = 'system');
create policy support_no_insert on checkout_account as restrictive for insert to app_request with check (app_setting_text('app.support') <> 'read');
create policy support_no_delete on checkout_account as restrictive for delete to app_request using (app_setting_text('app.support') <> 'read');

-- Written and read only by the engine, in system scope: the shopper starts it through the Shop API, Fastrr's order ends it.
create table fastrr_checkout (
  store_id uuid not null references store (id),
  fastrr_order_id text not null check (fastrr_order_id ~ '^[A-Za-z0-9_-]{6,64}$'),
  order_id uuid not null,
  mode text not null check (mode in ('test', 'live')),
  customer_id uuid,
  -- The priced cart (lines, offers, totals) as Fastrr was given it; amounts as strings of minor units.
  snapshot jsonb not null,
  state text not null default 'open' check (state in ('open', 'placed', 'refused')),
  -- Why it couldn't be placed: Fastrr's items aren't the cart's, or the cart was placed or let go meanwhile.
  refusal text check (refusal in ('items_changed', 'cart_gone')),
  created_at timestamptz(3) not null default now(),
  settled_at timestamptz(3),
  primary key (store_id, fastrr_order_id),
  foreign key (order_id, store_id) references "order" (id, store_id)
);
create index fastrr_checkout_order_idx on fastrr_checkout (store_id, order_id);

grant select, insert, update on fastrr_checkout to app_system;
alter table fastrr_checkout enable row level security;
alter table fastrr_checkout force row level security;
create policy fastrr_checkout_system on fastrr_checkout for all to app_system using (true) with check (true);
-- Every role pinned to its scope, as on each tenant table; only app_system holds a grant.
create policy request_scope on fastrr_checkout as restrictive for all to app_request
  using (app_setting_text('app.scope') in ('store', 'shop')) with check (app_setting_text('app.scope') in ('store', 'shop'));
create policy partner_scope on fastrr_checkout as restrictive for all to app_partner
  using (app_setting_text('app.scope') = 'partner') with check (app_setting_text('app.scope') = 'partner');
create policy platform_scope on fastrr_checkout as restrictive for all to app_platform
  using (app_setting_text('app.scope') = 'platform') with check (app_setting_text('app.scope') = 'platform');
create policy system_scope on fastrr_checkout as restrictive for all to app_system
using (app_setting_text('app.scope') = 'system') with check (app_setting_text('app.scope') = 'system');

-- A prepaid Fastrr order is paid through Fastrr; its cash-on-delivery orders stay 'cod'.
alter table "order"
  drop constraint order_payment_method_check,
  add constraint order_payment_method_check check (payment_method in ('stripe', 'paypal', 'razorpay', 'cashfree', 'phonepe', 'cod', 'bank_transfer', 'gift_card', 'fastrr'));
alter table payment
  drop constraint payment_provider_check,
  add constraint payment_provider_check check (provider in ('stripe', 'paypal', 'razorpay', 'cashfree', 'phonepe', 'cod', 'bank_transfer', 'fastrr'));
