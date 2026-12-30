-- 0463's wider checks, validated in their own transaction: a SHARE UPDATE EXCLUSIVE lock, so orders go on shipping.
alter table store_courier validate constraint store_courier_provider_check;
alter table courier_account validate constraint courier_account_provider_check;
alter table courier_account validate constraint courier_account_email_given;
alter table fulfilment validate constraint fulfilment_courier_provider_check;
alter table fulfilment validate constraint fulfilment_booked;
