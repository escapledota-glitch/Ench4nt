import { randomInt } from 'crypto';

import { db } from 'src/app/api/kino/admin/_lib';
import { MOVIE_PRICE, grantPlan } from 'src/lib/order-products';

// ----------------------------------------------------------------------
// 👤 Эрх удирдах: утасны дугаараар эрх харах / нэмэх / хасах. Бүх өөрчлөлт access_log-д.
// Бүртгэлгүй дугаарт pending_grants-д хадгална → тэр дугаараар анх нэвтрэхэд автоматаар идэвхжинэ
// (supabase/bot-v2.sql-ийн trigger).
// ----------------------------------------------------------------------

const PHONE_DOMAIN = 'phone.444ulaanbaatar.com';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const orderId = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const PAYMENT_LABEL = { bank: '🏦 Банк', qpay: '💳 QPay (линк ирээгүй)', free: '🎁 Үнэгүй' };

// "+976 9911-2233" → "99112233"; буруу бол null
export function normPhone(text) {
  const p = String(text || '')
    .replace(/\D/g, '')
    .replace(/^976(?=\d{8}$)/, '');
  return /^[5-9]\d{7}$/.test(p) ? p : null;
}

const ubDate = (iso) => (iso ? new Date(new Date(iso).getTime() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '');

export async function userByPhone(phone) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const email = `p${phone}@${PHONE_DOMAIN}`;
  const res = await fetch(`${url}/auth/v1/admin/users?filter=${encodeURIComponent(email)}&per_page=5`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  return (body.users || []).find((u) => u.email === email) || null;
}

async function titles(ids) {
  if (!ids.length) return {};
  const { data } = await db().from('series').select('id, title').in('id', ids);
  return Object.fromEntries((data || []).map((s) => [s.id, s.title]));
}

// Дугаарын бүх мэдээлэл
export async function lookup(phone) {
  const user = await userByPhone(phone);
  const [sub, buys, pending, logs] = await Promise.all([
    user ? db().from('subscriptions').select('*').eq('user_id', user.id).maybeSingle() : { data: null },
    user ? db().from('purchases').select('series_id, created_at').eq('user_id', user.id) : { data: [] },
    db().from('pending_grants').select('*').eq('phone', phone).is('applied_at', null).order('id'),
    db().from('access_log').select('*').eq('phone', phone).order('created_at', { ascending: false }).limit(5),
  ]);
  const movieIds = [
    ...(buys.data || []).map((b) => b.series_id),
    ...(pending.data || []).filter((g) => g.kind === 'movie').map((g) => g.item),
    ...(logs.data || []).map((l) => l.series_id).filter(Boolean),
  ];
  const names = await titles([...new Set(movieIds)]);
  const s = sub.data;
  const active = !!s && s.status === 'active' && new Date(s.expires_at) > new Date();
  return {
    phone,
    user,
    sub: s ? { active, expires_at: s.expires_at, plan: s.plan } : null,
    movies: (buys.data || []).map((b) => ({ id: b.series_id, title: names[b.series_id] || b.series_id })),
    pending: (pending.data || []).map((g) => ({ ...g, title: g.kind === 'movie' ? names[g.item] || g.item : grantPlan(g.item)?.name || g.item })),
    logs: logs.data || [],
    names,
  };
}

const ACTION_LABEL = {
  add_sub: '➕ эрх',
  add_movie: '➕ кино',
  remove_sub: '➖ эрх',
  remove_movie: '➖ кино',
  pregrant_sub: '⏳ урьдчилсан эрх',
  pregrant_movie: '⏳ урьдчилсан кино',
  cancel_pregrant: '✖ урьдчилсныг цуцалсан',
};

export function cardText(info) {
  const lines = [`👤 ${info.phone}`, info.user ? '✅ Бүртгэлтэй' : '⚠️ Бүртгэлгүй (сайтад нэвтэрч байгаагүй)'];
  if (info.user) {
    if (info.sub?.active) lines.push(`📅 Сарын эрх: ${ubDate(info.sub.expires_at)} хүртэл`);
    else if (info.sub) lines.push(`📅 Сарын эрх: дууссан (${ubDate(info.sub.expires_at)})`);
    else lines.push('📅 Сарын эрх: байхгүй');
    lines.push(`🎬 Худалдаж авсан кино: ${info.movies.length ? '' : 'байхгүй'}`);
    info.movies.forEach((mv) => lines.push(`   • ${mv.title}`));
  }
  if (info.pending.length) {
    lines.push('⏳ Нэвтрэхэд идэвхжих:');
    info.pending.forEach((g) => lines.push(`   • ${g.title}${g.days ? ` (${g.days} хоног)` : ''}`));
  }
  if (info.logs.length) {
    lines.push('', '🧾 Сүүлийн өөрчлөлтүүд:');
    info.logs.forEach((l) => {
      const what = l.series_id ? info.names[l.series_id] || l.series_id : l.days ? `${l.days} хоног` : '';
      const pay = l.payment_type ? ` · ${l.payment_type}` : '';
      const reason = l.reason ? ` · "${l.reason}"` : '';
      lines.push(`   ${ubDate(l.created_at)} ${ACTION_LABEL[l.action] || l.action} ${what}${pay}${reason} · ${l.tg_user || ''}`);
    });
  }
  return lines.join('\n');
}

export function cardKeyboard(info) {
  const rows = [
    [
      { text: '➕ 1 сар', callback_data: 'ac:add:month' },
      { text: '➕ 7 хоног', callback_data: 'ac:add:week' },
    ],
    [{ text: '➕ Кино нэмэх', callback_data: 'ac:movie' }],
  ];
  const canRemove = info.sub?.active || info.movies.length || info.pending.length;
  if (canRemove) rows.push([{ text: '➖ Эрх хасах', callback_data: 'ac:rm' }]);
  rows.push([{ text: '✖ Хаах', callback_data: 'cancel' }]);
  return { inline_keyboard: rows };
}

// Хасах боломжтой зүйлс
export function removeKeyboard(info) {
  const rows = [];
  if (info.sub?.active) rows.push([{ text: `📅 Сарын эрх (${ubDate(info.sub.expires_at)} хүртэл)`, callback_data: 'ar:sub' }]);
  info.movies.forEach((mv) => rows.push([{ text: `🎬 ${mv.title.slice(0, 40)}`, callback_data: `ar:mv:${mv.id}`.slice(0, 64) }]));
  info.pending.forEach((g) => rows.push([{ text: `⏳ ${g.title.slice(0, 40)} (урьдчилсан)`, callback_data: `ar:pg:${g.id}` }]));
  rows.push([{ text: '✖ Болих', callback_data: 'cancel' }]);
  return { inline_keyboard: rows };
}

// Нэмэх зүйлийн тайлбар: { kind, item, days, amount, name }
export async function grantTarget(kind, item) {
  if (kind === 'plan') {
    const p = grantPlan(item);
    return p ? { kind, item: p.id, days: p.days, amount: p.price, name: p.name } : null;
  }
  const { data: s } = await db().from('series').select('id, title').eq('id', item).maybeSingle();
  return s ? { kind: 'movie', item: s.id, days: null, amount: MOVIE_PRICE, name: s.title } : null;
}

async function log(entry) {
  const { data, error } = await db().from('access_log').insert(entry).select('id').single();
  if (error) throw new Error(error.message);
  return data.id;
}

// Эрх нэмэх. payment: bank | qpay | free. Банк/QPay бол тайланд зориулж төлөгдсөн захиалга үүсгэнэ.
export async function grant({ phone, target, payment, tgUser }) {
  const user = await userByPhone(phone);
  let order = null;
  if (payment !== 'free') {
    order = orderId();
    const now = new Date().toISOString();
    const { error } = await db().from('kino_orders').insert({
      id: order,
      product: target.name,
      kind: target.kind,
      item: target.item,
      days: target.days,
      amount: target.amount,
      note: `${phone} (гараар)`,
      payment_method: payment,
      status: 'claimed',
      paid_at: now,
      claimed_at: now,
      claimed_by_user_id: user?.id || null,
    });
    if (error) throw new Error(error.message);
  }

  if (!user) {
    const logId = await log({
      phone,
      action: target.kind === 'plan' ? 'pregrant_sub' : 'pregrant_movie',
      days: target.days,
      series_id: target.kind === 'movie' ? target.item : null,
      payment_type: payment,
      order_id: order,
      tg_user: tgUser,
    });
    const { error } = await db().from('pending_grants').insert({
      phone,
      kind: target.kind,
      item: target.item,
      days: target.days,
      amount: payment === 'free' ? 0 : target.amount,
      log_id: logId,
    });
    if (error) throw new Error(error.message);
    return { pregrant: true, order };
  }

  if (target.kind === 'plan') {
    const { data: s } = await db().from('subscriptions').select('*').eq('user_id', user.id).maybeSingle();
    const base = s && new Date(s.expires_at) > new Date() ? new Date(s.expires_at) : new Date();
    const expires = new Date(base.getTime() + target.days * 864e5).toISOString();
    const { error } = await db()
      .from('subscriptions')
      .upsert({
        user_id: user.id,
        plan: target.item,
        status: 'active',
        started_at: s && new Date(s.expires_at) > new Date() ? s.started_at : new Date().toISOString(),
        expires_at: expires,
      });
    if (error) throw new Error(error.message);
  } else {
    const { error } = await db()
      .from('purchases')
      .upsert({ user_id: user.id, series_id: target.item, price: payment === 'free' ? 0 : target.amount }, { onConflict: 'user_id,series_id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  await log({
    phone,
    user_id: user.id,
    action: target.kind === 'plan' ? 'add_sub' : 'add_movie',
    days: target.days,
    series_id: target.kind === 'movie' ? target.item : null,
    payment_type: payment,
    order_id: order,
    tg_user: tgUser,
  });
  return { pregrant: false, order };
}

// Эрх хасах. what: 'sub' | 'mv:<id>' | 'pg:<id>'
export async function revoke({ phone, what, reason, tgUser }) {
  const user = await userByPhone(phone);
  if (what === 'sub') {
    if (!user) throw new Error('Данс олдсонгүй');
    const { error } = await db().from('subscriptions').update({ expires_at: new Date().toISOString() }).eq('user_id', user.id);
    if (error) throw new Error(error.message);
    await log({ phone, user_id: user.id, action: 'remove_sub', reason, tg_user: tgUser });
    return;
  }
  if (what.startsWith('mv:')) {
    if (!user) throw new Error('Данс олдсонгүй');
    const id = what.slice(3);
    const { error } = await db().from('purchases').delete().eq('user_id', user.id).eq('series_id', id);
    if (error) throw new Error(error.message);
    await log({ phone, user_id: user.id, action: 'remove_movie', series_id: id, reason, tg_user: tgUser });
    return;
  }
  if (what.startsWith('pg:')) {
    const id = Number(what.slice(3));
    const { data: g } = await db().from('pending_grants').select('*').eq('id', id).eq('phone', phone).maybeSingle();
    if (!g) throw new Error('Урьдчилсан эрх олдсонгүй');
    // Устгахгүй — "ашиглагдсан" гэж тэмдэглээд идэвхжихгүй болгоно
    await db().from('pending_grants').update({ applied_at: new Date().toISOString() }).eq('id', id);
    await log({
      phone,
      action: 'cancel_pregrant',
      days: g.days,
      series_id: g.kind === 'movie' ? g.item : null,
      reason,
      tg_user: tgUser,
    });
    return;
  }
  throw new Error('Буруу сонголт');
}
