-- ============================================================
-- 444 Кино — QPay төлбөр
-- Supabase → SQL Editor → New query → бүгдийг хуулж буулгаад → Run
-- Дахин ажиллуулахад аюулгүй.
--
-- АНХААР: энэ нь "туршилтын" үнэгүй багцыг (start_test_subscription) хаана.
-- Vercel-д QPay-ийн түлхүүрүүдийг оруулсны ДАРАА ажиллуулна уу.
-- ============================================================

-- Нэхэмжлэх бүр (QPay invoice)
create table if not exists public.payments (
  id              uuid primary key default gen_random_uuid(),  -- QPay-д sender_invoice_no болж очно
  invoice_id      text unique,                                  -- QPay-ийн invoice_id
  user_id         uuid not null references auth.users on delete cascade,
  kind            text not null check (kind in ('plan', 'movie')),
  item            text not null,                                -- 'week' | 'month' | 'year' эсвэл киноны id
  amount          int  not null check (amount > 0),
  status          text not null default 'pending',              -- 'pending' | 'paid'
  qpay_payment_id text,
  created_at      timestamptz not null default now(),
  paid_at         timestamptz
);
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);
alter table public.payments enable row level security;

drop policy if exists "read own payments" on public.payments;
create policy "read own payments" on public.payments for select using (auth.uid() = user_id);
drop policy if exists "admin reads all payments" on public.payments;
create policy "admin reads all payments" on public.payments for select using (public.is_admin());
-- Бичих бодлого байхгүй = зөвхөн сервер (service role) бичнэ

-- Төлбөр баталгаажсаны дараа эрх олгоно. Нэг нэхэмжлэх → зөвхөн НЭГ удаа
-- (давхар дуудлага, callback + шалгалт зэрэг ирсэн ч хугацаа давхар сунгагдахгүй).
create or replace function public.complete_payment(p_id uuid, p_qpay_payment_id text)
returns public.payments
language plpgsql
security definer
set search_path = public
as $$
declare
  p public.payments;
  d interval;
begin
  update public.payments
     set status = 'paid', paid_at = now(), qpay_payment_id = p_qpay_payment_id
   where id = p_id and status = 'pending'
  returning * into p;

  -- Аль хэдийн төлөгдсөн (эсвэл байхгүй) бол юу ч хийхгүй
  if p.id is null then
    select * into p from public.payments where id = p_id;
    return p;
  end if;

  if p.kind = 'plan' then
    d := case p.item
           when 'week'  then interval '7 days'
           when 'month' then interval '1 month'
           when 'year'  then interval '1 year'
         end;
    if d is null then raise exception 'unknown plan %', p.item; end if;
    insert into public.subscriptions (user_id, plan, status, started_at, expires_at)
    values (p.user_id, p.item, 'active', now(), now() + d)
    on conflict (user_id) do update
      set plan       = excluded.plan,
          status     = 'active',
          started_at = now(),
          expires_at = greatest(public.subscriptions.expires_at, now()) + d;
  else
    insert into public.purchases (user_id, series_id, price)
    values (p.user_id, p.item, p.amount)
    on conflict (user_id, series_id) do nothing;
  end if;

  return p;
end;
$$;

revoke all on function public.complete_payment(uuid, text) from public, anon, authenticated;
grant execute on function public.complete_payment(uuid, text) to service_role;

-- Туршилтын үнэгүй багцыг хаана (одоо зөвхөн QPay-ээр)
do $$
begin
  if exists (select 1 from pg_proc where proname = 'start_test_subscription') then
    revoke execute on function public.start_test_subscription(text) from authenticated;
  end if;
end $$;
