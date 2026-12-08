-- ============================================================
-- 444 Кино — Telegram бот v2 (товчлуурт бот, эрх удирдах, бүртгэл)
-- Supabase → SQL Editor → New query → бүгдийг хуулж буулгаад → Run
-- ЗӨВХӨН НЭМНЭ: одоо байгаа хүснэгт, өгөгдлийг устгахгүй. Дахин ажиллуулахад аюулгүй.
-- ============================================================

-- 1) Ботын яриа (хэн аль алхам дээр байгааг санана: "нэр хүлээж байна" гэх мэт)
create table if not exists public.bot_sessions (
  chat_id     bigint not null,
  user_id     bigint not null,
  state       jsonb  not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  primary key (chat_id, user_id)
);
alter table public.bot_sessions enable row level security;

-- 2) Гараар хийсэн эрхийн өөрчлөлт бүрийн бүртгэл
create table if not exists public.access_log (
  id            bigserial primary key,
  phone         text not null,
  user_id       uuid,                         -- данс байхгүй (урьдчилж олгосон) бол null
  action        text not null,                -- add_sub | add_movie | remove_sub | remove_movie | pregrant_sub | pregrant_movie
  days          int,
  series_id     text,
  payment_type  text,                         -- bank | qpay | free
  reason        text,
  order_id      text,
  tg_user       text,                         -- хэн хийсэн (Telegram нэр / id)
  created_at    timestamptz not null default now()
);
create index if not exists access_log_phone_idx on public.access_log (phone, created_at desc);
alter table public.access_log enable row level security;

-- 3) Бүртгэлгүй дугаарт урьдчилж олгох эрх — тэр дугаараар анх нэвтрэхэд автоматаар идэвхжинэ
create table if not exists public.pending_grants (
  id            bigserial primary key,
  phone         text not null,
  kind          text not null check (kind in ('plan', 'movie')),
  item          text not null,                -- 'month' | 'week' | киноны id
  days          int,
  amount        int not null default 0,
  log_id        bigint references public.access_log on delete set null,
  created_at    timestamptz not null default now(),
  applied_at    timestamptz,
  applied_user  uuid
);
create index if not exists pending_grants_phone_idx on public.pending_grants (phone) where applied_at is null;
alter table public.pending_grants enable row level security;

-- 4) Захиалгыг "цуцлах" төлөв (cancelled) нэмнэ — хуучин төлөвүүд хэвээр
do $$
declare c text;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.kino_orders'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%status%'
  loop
    execute format('alter table public.kino_orders drop constraint %I', c);
  end loop;
  alter table public.kino_orders add constraint kino_orders_status_check
    check (status in ('waiting', 'paid', 'claimed', 'expired', 'cancelled'));
end $$;

-- 5) Утсаар анх нэвтрэхэд (шинэ данс үүсэхэд) урьдчилсан эрхийг олгоно
--    Утасны данс: p<8 оронтой дугаар>@phone.444ulaanbaatar.com
create or replace function public.apply_pending_grants()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ph text;
  g  public.pending_grants;
begin
  ph := substring(new.email from '^p(\d{8})@phone\.444ulaanbaatar\.com$');
  if ph is null then return new; end if;

  for g in select * from public.pending_grants where phone = ph and applied_at is null order by id loop
    if g.kind = 'plan' then
      insert into public.subscriptions (user_id, plan, status, started_at, expires_at)
      values (new.id, g.item, 'active', now(), now() + make_interval(days => g.days))
      on conflict (user_id) do update
        set plan = excluded.plan, status = 'active',
            expires_at = greatest(public.subscriptions.expires_at, now()) + make_interval(days => g.days);
    else
      insert into public.purchases (user_id, series_id, price)
      values (new.id, g.item, g.amount)
      on conflict (user_id, series_id) do nothing;
    end if;
    update public.pending_grants set applied_at = now(), applied_user = new.id where id = g.id;
  end loop;
  -- Бүртгэлд данс холбоно
  update public.access_log set user_id = new.id where phone = ph and user_id is null;
  return new;
exception when others then
  -- Ямар ч алдаа гарсан нэвтрэлтийг саатуулахгүй
  return new;
end;
$$;

drop trigger if exists on_auth_user_apply_grants on auth.users;
create trigger on_auth_user_apply_grants
  after insert on auth.users
  for each row execute function public.apply_pending_grants();

revoke all on function public.apply_pending_grants() from public, anon, authenticated;
