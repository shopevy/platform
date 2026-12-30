-- Shipping Xpress beside Shiprocket for stores in India (THIRD-PARTY-ACCESS §3.2; DATA-MODEL §7.2, §7.6): connected with an API
-- token alone, so its row has no email, and sent an order that has no tracking number until the merchant picks its courier
-- there. Backward-compatible: every check only widens.

alter table store_courier drop constraint store_courier_provider_check;
alter table store_courier add constraint store_courier_provider_check check (provider in ('shiprocket', 'shippingxpress', 'usps', 'ups', 'fedex'));

alter table courier_account drop constraint courier_account_provider_check;
alter table courier_account add constraint courier_account_provider_check check (provider in ('shiprocket', 'shippingxpress'));
alter table courier_account alter column email drop not null;
alter table courier_account add constraint courier_account_email_given check (email is not null or provider = 'shippingxpress');

alter table fulfilment drop constraint fulfilment_courier_provider_check;
alter table fulfilment add constraint fulfilment_courier_provider_check check (courier_provider in ('shiprocket', 'shippingxpress', 'usps', 'ups', 'fedex'));
alter table fulfilment drop constraint fulfilment_booked;
alter table fulfilment add constraint fulfilment_booked check (
  (kind = 'booked') = (courier_provider is not null and provider_ref is not null and booked_at is not null)
  and (kind <> 'booked' or tracking_number is not null or courier_provider = 'shippingxpress')
);

-- 0414's poll index, now for both couriers asked for their tracking.
drop index fulfilment_tracking_poll_idx;
create index fulfilment_tracking_poll_idx on fulfilment (tracking_polled_at nulls first)
  where kind = 'booked' and courier_provider in ('shiprocket', 'shippingxpress') and delivered_at is null;
