import { randomInt } from 'crypto';

import { createInvoice, checkInvoice } from 'src/lib/qpay';
import { notifyAdmin } from 'src/lib/telegram';
import { db, HttpError } from 'src/app/api/kino/admin/_lib';
import { SITE_URL, CLAIM_DAYS, MOVIE_PRICE, planProduct } from 'src/lib/order-products';

// ----------------------------------------------------------------------
// Messenger-ийн захиалга: үүсгэх (QPay / банк), төлбөр шалгах, claim холбоос.
// Зөвхөн сервер дээр ашиглана.
// ----------------------------------------------------------------------

// Андуурагдах тэмдэгтгүй (0/O, 1/I/L) — утсаар хэлж, гараар бичихэд амар
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const randomCode = (n) => Array.from({ length: n }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const claimUrl = (code) => `${SITE_URL}/claim/${code}`;
export const fmtMnt = (n) => `₮${Number(n || 0).toLocaleString('en-US')}`;

// "month" → багц, бусад нь киноны id
export async function resolveProduct(arg) {
  const key = String(arg || '').trim();
  if (!key) throw new HttpError(400, 'Бүтээгдэхүүн заана уу');
  const plan = planProduct(key);
  if (plan) return { kind: 'plan', item: plan.id, days: plan.days, product: plan.name, amount: plan.price };

  const { data: s } = await db().from('series').select('id, title').eq('id', key.toLowerCase()).maybeSingle();
  if (!s) throw new HttpError(404, `"${key}" нэртэй багц ч, кино ч олдсонгүй`);
  return { kind: 'movie', item: s.id, days: null, product: s.title, amount: MOVIE_PRICE };
}

// Шинэ захиалга. method: 'qpay' → нэхэмжлэх үүсгэнэ, 'bank' → "waiting" (админ "Орсон" дарж баталгаажуулна)
export async function createOrder(productArg, note, method = 'qpay') {
  const p = await resolveProduct(productArg);
  const id = randomCode(8);
  const { error } = await db()
    .from('kino_orders')
    .insert({
      id,
      product: p.product,
      kind: p.kind,
      item: p.item,
      days: p.days,
      amount: p.amount,
      note: String(note || '').slice(0, 120),
      payment_method: method,
    });
  if (error) {
    throw new HttpError(500, /kino_orders/.test(error.message) ? 'kino_orders хүснэгт алга — supabase/orders.sql-ийг ажиллуулна уу' : error.message);
  }

  if (method === 'bank') {
    const { data: order } = await db().from('kino_orders').select('*').eq('id', id).single();
    return order;
  }

  const inv = await createInvoice({
    senderNo: id,
    receiver: 'messenger',
    description: `444 Кино — ${p.product}`,
    amount: p.amount,
    callbackUrl: `${SITE_URL}/api/qpay/callback/?order=${id}`,
  }).catch(async (err) => {
    await db().from('kino_orders').update({ status: 'expired' }).eq('id', id);
    throw new HttpError(502, `QPay нэхэмжлэх үүссэнгүй: ${err.message}`);
  });

  // Зөвхөн вэб холбоос (qPay_shortUrl). urls[]-ийн банкны deeplink (khanbank:// гэх мэт)-ийг
  // мессежид ХЭЗЭЭ Ч ашиглахгүй — Messenger дээр нээгдэхгүй.
  const raw = String(inv.qPay_shortUrl || '').trim();
  const shortUrl = /^https?:\/\//i.test(raw) ? raw : '';
  const { data: order } = await db()
    .from('kino_orders')
    .update({ qpay_invoice_id: inv.invoice_id, qpay_short_url: shortUrl || null })
    .eq('id', id)
    .select('*')
    .single();
  // Богино холбоос ирээгүй бол QR зургийг (base64 PNG) зураг болгон илгээнэ — DB-д хадгалахгүй
  return { ...order, qr_image: shortUrl ? null : inv.qr_image || null };
}

// waiting → paid (нэг л удаа), claim код үүсгэнэ, Telegram-д мэдэгдэнэ
export async function markPaid(id, paymentId, { notify = true } = {}) {
  const code = randomCode(12);
  const { data: updated } = await db()
    .from('kino_orders')
    .update({
      status: 'paid',
      paid_at: new Date().toISOString(),
      qpay_payment_id: paymentId,
      claim_code: code,
      claim_expires_at: new Date(Date.now() + CLAIM_DAYS * 864e5).toISOString(),
    })
    .eq('id', id)
    // хугацаа дууссан гэж тэмдэглэсэн ч хожим төлсөн бол төлбөрийг алдахгүй
    .in('status', ['waiting', 'expired'])
    .select('*')
    .maybeSingle();

  // Аль хэдийн төлөгдсөн (callback давхар ирсэн) бол дахин мэдэгдэхгүй
  if (!updated) {
    const { data: o } = await db().from('kino_orders').select('*').eq('id', id).maybeSingle();
    return o;
  }
  if (notify) {
    await notifyAdmin(paidMessage(updated));
    await notifyAdmin(customerText(updated), { reply_markup: claimButtons(updated) });
  }
  return updated;
}

// QPay-ээс ШУУД шалгаж байж төлөгдсөн гэж тэмдэглэнэ (callback-д итгэхгүй)
export async function settleOrder(id) {
  const { data: o } = await db().from('kino_orders').select('*').eq('id', id).maybeSingle();
  if (!o || !['waiting', 'expired'].includes(o.status) || !o.qpay_invoice_id) return o;
  const r = await checkInvoice(o.qpay_invoice_id);
  if (!r.paid || r.paidAmount < o.amount) return o;
  return markPaid(o.id, r.paymentId);
}

// Үйлчлүүлэгч рүү Messenger-ээр илгээх бичвэр
export const customerText = (o) =>
  `✅ Төлбөр баталгаажлаа! Та доорх линкээр ороод утасны дугаараар бүртгүүлээд хүссэн киногоо үзээрэй👉 ${claimUrl(o.claim_code)}`;

// Группт ирэх мэдэгдэл (доор нь хуулахад бэлэн бичвэр тусдаа мессежээр)
export const paidMessage = (o) => `✅ ${o.note || 'Нэргүй'} төлсөн – ${o.product} ${fmtMnt(o.amount)}`;

// Хэрэглэгчийн бичвэрийн товчнууд: хуулах (Telegram 256 тэмдэгтээс бага бол) + шинэ линк гаргах
export function claimButtons(o) {
  const text = customerText(o);
  const rows = [];
  if (text.length <= 256) rows.push([{ text: '📋 Холбоос хуулах', copy_text: { text } }]);
  rows.push([{ text: '🔁 Дахин гаргах', callback_data: `regen:${o.id}` }]);
  return { inline_keyboard: rows };
}

const priceMn = (n) => `${Number(n || 0).toLocaleString('en-US')}₮`;

// Үйлчлүүлэгч рүү Messenger-ээр илгээх QPay мессеж (энгийн бичвэр — яг хуулагдана).
// url байхгүй бол (QR зурагтай үед) холбоосны оронд QR-ийн заавар.
export function invoiceMessage(o, url = o.qpay_short_url) {
  const plan = o.kind === 'plan' ? planProduct(o.item) : null;
  const offer =
    o.kind === 'plan'
      ? [
          `🔥 ${plan?.label || o.product} ердөө ${priceMn(o.amount)}!`,
          `✨ ${plan?.perk || 'Бүх кино хязгааргүй үзээрэй!'}`,
        ]
      : [`🎞 ${o.product}`, `🔥 Бүтэн кино ердөө ${priceMn(o.amount)}!`];
  return [
    '🎬🍿 КИНОГОО БҮТНЭЭР НЬ ҮЗЭХ ҮҮ?',
    '',
    ...offer,
    '🎉 7 хоног бүр 20 шинэ кино нэмэгдэнэ!',
    '',
    '💳 QPAY-ээр төлөх:',
    url ? `👇 ${url}` : '👇 Доорх QR кодыг банкны аппаар уншуулна уу',
    '',
    '✅ Төлбөр төлөгдмөгц кино үзэх линк танд хэдхэн минутын дотор ирнэ.',
    '❓ Төлсөн ч линк ирэхгүй бол энд бичээрэй.',
  ].join('\n');
}

// Шинэ claim код (хуучин холбоос ажиллахаа болино). Зөвхөн ашиглаагүй захиалгад.
export async function regenerateClaim(id) {
  const code = randomCode(12);
  const { data } = await db()
    .from('kino_orders')
    .update({ claim_code: code, claim_expires_at: new Date(Date.now() + CLAIM_DAYS * 864e5).toISOString() })
    .eq('id', id)
    .eq('status', 'paid')
    .select('*')
    .maybeSingle();
  if (!data) throw new HttpError(400, 'Зөвхөн төлөгдсөн, ашиглаагүй захиалгын холбоосыг шинэчилнэ');
  return data;
}

// Утасны дугаараар данс олох (утсаар нэвтрэх системтэй ижил дүрэм; түүнийг өөрчлөхгүй)
export async function findUserByPhone(phone) {
  const p = String(phone || '').replace(/\D/g, '').replace(/^976(?=\d{8}$)/, '');
  if (!/^[5-9]\d{7}$/.test(p)) throw new HttpError(400, 'Утасны дугаар 8 оронтой байна');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  const res = await fetch(
    `${url}/auth/v1/admin/users?filter=${encodeURIComponent(`p${p}@phone.444ulaanbaatar.com`)}&per_page=5`,
    { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store' }
  );
  const body = await res.json().catch(() => ({}));
  const user = (body.users || []).find((u) => u.email === `p${p}@phone.444ulaanbaatar.com`);
  if (!user) throw new HttpError(404, `${p} дугаартай данс олдсонгүй (тэр хүн нэг удаа нэвтэрсэн байх ёстой)`);
  return user;
}
