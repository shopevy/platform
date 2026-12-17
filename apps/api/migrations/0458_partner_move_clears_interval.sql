-- A partner's "Change plan now" (0018) left behind the billing period of the Owner's scheduled change (next_interval, 0140), which
-- store_subscription_next refuses without its plan, so the move failed. Only that column is added; owner and grants stay.
create or replace function partner_move_subscription(p_store uuid, p_plan uuid, p_proration integer, p_at timestamptz) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  sub store_subscription;
  target plan;
  price integer;
begin
  if app_setting_text('app.scope') <> 'partner' then
    raise exception 'partner_move_subscription: partner scope only' using errcode = 'insufficient_privilege';
  end if;
  select * into sub from store_subscription where store_id = p_store and partner_id = app_setting_uuid('app.partner_id') for update;
  select * into target from plan where id = p_plan and partner_id = app_setting_uuid('app.partner_id') and status = 'live';
  if sub.store_id is null or target.id is null then
    raise exception 'partner_move_subscription: no such store or Live plan' using errcode = 'no_data_found';
  end if;
  select case when sub.interval = 'year' then yearly_amount else monthly_amount end into price
  from plan_price where plan_id = target.id and version = target.version and currency = sub.currency;
  if price is null then
    raise exception 'partner_move_subscription: the plan has no price in %', sub.currency using errcode = 'check_violation';
  end if;
  -- The service prorates to the millisecond; the database holds it to the difference's sign and size.
  if (sub.status = 'trial' and p_proration <> 0) or sign(p_proration) not in (0, sign(price - sub.amount)) or abs(p_proration) > abs(price - sub.amount) then
    raise exception 'partner_move_subscription: proration outside the price difference' using errcode = 'check_violation';
  end if;
  update store_subscription set plan_id = target.id, plan_version = target.version, amount = price,
    next_plan_id = null, next_plan_version = null, next_interval = null, change_at = null,
    proration_amount = case when p_proration = 0 then proration_amount else coalesce(proration_amount, 0) + p_proration end,
    proration_at = case when p_proration = 0 then proration_at else p_at end
  where store_id = p_store;
end
$$;
