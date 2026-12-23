-- #2139: dev's shops share my-store.one as {slug}-dev.<SHOP_DOMAIN>, so a slug ending in '-dev' is reserved like '-preview'
-- (USERS-AND-DOMAINS §2). A store already holding one would lose its free address: stop the deploy rather than rename it.
-- Between this migration and the promotion of its build, the old build may accept a '-dev' address at sign-up; the check below
-- then refuses that store's insert, which the person retries with another address.

do $$
begin
  if exists (select 1 from store where slug ~ '-dev$') then
    raise exception 'slug: a store holds a slug ending in "-dev", which #2139 reserves for dev''s shops; decide its new address first';
  end if;
end
$$;

alter table store drop constraint store_slug_check;
alter table store add constraint store_slug_check check (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$' and slug !~ '-(preview|dev)$');

create or replace function new_store_slug(base text) returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  stem text := left(trim(both '-' from regexp_replace(lower(coalesce(base, '')), '[^a-z0-9]+', '-', 'g')), 39);
  candidate text;
  n int := 1;
begin
  if stem = '' then stem := 'store'; end if;
  -- A reserved name, or one ending in '-preview' or '-dev' (another store's preview host, or dev's), takes '-store' after it.
  if stem ~ '-(preview|dev)$' or stem in ('admin', 'api', 'app', 'help', 'hooks', 'mail', 'platform', 'portal', 'preview', 'shop', 'shops', 'status', 'store', 'support', 'www') then
    stem := left(stem, 31) || '-store';
  end if;
  loop
    candidate := case when n = 1 then stem else left(stem, 39 - length('-' || n)) || '-' || n end;
    candidate := trim(both '-' from candidate);
    exit when candidate !~ '-(preview|dev)$' and not exists (select 1 from store where lower(slug) = candidate);
    n := n + 1;
  end loop;
  return candidate;
end
$$;
