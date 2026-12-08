-- ============================================================
-- 444 Кино — Messenger-ээр зарах захиалга (Telegram бот + QPay + claim холбоос)
-- Supabase → SQL Editor → New query → бүгдийг хуулж буулгаад → Run
-- Дахин ажиллуулахад аюулгүй. Одоо байгаа хүснэгтүүдийг өөрчлөхгүй.
-- ============================================================

create table if not exists public.kino_orders (
  id                  text primary key,                         -- богино код, ж: K7Q2M9XA
  product             text not null,                            -- харагдах нэр: "1 сар", "Кино: 1995 ..."
  kind                text not null check (kind in ('plan', 'movie')),
  item                text not null,                            -- багцын id ('month') эсвэл киноны id
  days                int,                                      -- багц бол хэдэн хоног
  amount              int  not null check (amount > 0),
  note                text not null default '',                 -- үйлчлүүлэгчийн нэр
  payment_method      text not null check (payment_method in ('qpay', 'bank')),
  status              text not null default 'waiting'
                      check (status in ('waiting', 'paid', 'claimed', 'expired')),
  qpay_invoice_id     text unique,
  qpay_short_url      text,
  qpay_payment_id     text,
  claim_code          text unique,
  claim_expires_at    timestamptz,                              -- ашиглаагүй холбоос 30 хоногт дуусна
  claimed_by_user_id  uuid references auth.users on delete set null,
  created_at          timestamptz not null default now(),
  paid_at             timestamptz,
  claimed_at          timestamptz
);
create index if not exists kino_orders_created_idx on public.kino_orders (created_at desc);
create index if not exists kino_orders_status_idx on public.kino_orders (status, created_at);
create index if not exists kino_orders_claimed_by_idx on public.kino_orders (claimed_by_user_id);

-- Бодлого байхгүй = хөтчөөс огт хандах боломжгүй, зөвхөн сервер (service role)
alter table public.kino_orders enable row level security;

-- ------------------------------------------------------------
-- Эрх олгох (багц бол идэвхтэй хугацаан дээр нэмнэ, кино бол худалдан авалт)
-- ------------------------------------------------------------
create or replace function public.grant_order_access(o public.kino_orders, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if o.kind = 'plan' then
    insert into public.subscriptions (user_id, plan, status, started_at, expires_at)
    values (p_user, o.item, 'active', now(), now() + make_interval(days => o.days))
    on conflict (user_id) do update
      set plan       = excluded.plan,
          status     = 'active',
          started_at = case when public.subscriptions.expires_at > now()
                            then public.subscriptions.started_at else now() end,
          expires_at = greatest(public.subscriptions.expires_at, now()) + make_interval(days => o.days);
  else
    insert into public.purchases (user_id, series_id, price)
    values (p_user, o.item, o.amount)
    on conflict (user_id, series_id) do nothing;
  end if;
end;
$$;

-- ------------------------------------------------------------
-- Claim: эрхийг данс руу хадгалсны ДАРАА л "ашигласан" болгоно (нэг транзакц).
-- Буцаах: { result: ok | used | expired | not_paid | not_found, kind, item }
-- ------------------------------------------------------------
create or replace function public.claim_order(p_code text, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.kino_orders;
begin
  select * into o from public.kino_orders where claim_code = p_code for update;
  if o.id is null then
    return jsonb_build_object('result', 'not_found');
  end if;

  -- Ашигласан холбоос: ижил данс бол зүгээр үзнэ, өөр данс бол татгалзана
  if o.status = 'claimed' then
    if o.claimed_by_user_id = p_user then
      return jsonb_build_object('result', 'ok', 'kind', o.kind, 'item', o.item, 'again', true);
    end if;
    return jsonb_build_object('result', 'used');
  end if;

  if o.status <> 'paid' then
    return jsonb_build_object('result', 'not_paid');
  end if;
  if o.claim_expires_at is not null and o.claim_expires_at < now() then
    return jsonb_build_object('result', 'expired');
  end if;

  perform public.grant_order_access(o, p_user);

  update public.kino_orders
     set status = 'claimed', claimed_by_user_id = p_user, claimed_at = now()
   where id = o.id;

  return jsonb_build_object('result', 'ok', 'kind', o.kind, 'item', o.item);
end;
$$;

-- ------------------------------------------------------------
-- Админ: ашигласан захиалгыг өөр данс руу шилжүүлэх
-- (хуучин данснаас эрхийг хасаад шинэ дансанд олгоно)
-- ------------------------------------------------------------
create or replace function public.move_order(p_order text, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.kino_orders;
begin
  select * into o from public.kino_orders where id = p_order for update;
  if o.id is null then raise exception 'order not found'; end if;
  if o.status not in ('paid', 'claimed') then raise exception 'order is not paid'; end if;

  if o.status = 'claimed' and o.claimed_by_user_id is not null and o.claimed_by_user_id <> p_user then
    if o.kind = 'plan' then
      update public.subscriptions
         set expires_at = expires_at - make_interval(days => o.days)
       where user_id = o.claimed_by_user_id;
    else
      delete from public.purchases where user_id = o.claimed_by_user_id and series_id = o.item;
    end if;
  end if;

  if o.claimed_by_user_id is distinct from p_user then
    perform public.grant_order_access(o, p_user);
  end if;

  update public.kino_orders
     set status = 'claimed', claimed_by_user_id = p_user, claimed_at = now()
   where id = o.id;
  return jsonb_build_object('result', 'ok');
end;
$$;

revoke all on function public.grant_order_access(public.kino_orders, uuid) from public, anon, authenticated;
revoke all on function public.claim_order(text, uuid) from public, anon, authenticated;
revoke all on function public.move_order(text, uuid) from public, anon, authenticated;
grant execute on function public.grant_order_access(public.kino_orders, uuid) to service_role;
grant execute on function public.claim_order(text, uuid) to service_role;
grant execute on function public.move_order(text, uuid) to service_role;
