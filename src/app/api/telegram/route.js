import { timingSafeEqual } from 'crypto';

import { tg, tgPhotoBase64 } from 'src/lib/telegram';
import { db } from 'src/app/api/kino/admin/_lib';
import { PLAN_PRODUCTS, MOVIE_PRICE } from 'src/lib/order-products';
import { fmtMnt, createOrder, settleOrder, customerText, invoiceMessage } from 'src/lib/orders';

// ----------------------------------------------------------------------
// Telegram админ бот (webhook). Зөвхөн TELEGRAM_CHAT_ID-аас ирсэн командыг гүйцэтгэнэ.
//   /month <нэр>              → QPay нэхэмжлэх (PLAN_PRODUCTS-ийн id бүр команд болно)
//   /movie <киноны-id> <нэр>   → нэг кино
//   /bank <month|киноны-id> <нэр> → банкаар төлсөн → шууд claim холбоос
//   /orders                   → өнөөдрийн хүлээгдэж буй + төлөгдсөн
//   /check <захиалгын-код>     → QPay-ээс дахин шалгах
// ----------------------------------------------------------------------

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ok = () => new Response('ok', { status: 200 });

function secretOk(request) {
  const want = process.env.TELEGRAM_SECRET || '';
  const got = request.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!want || want.length !== got.length) return false;
  return timingSafeEqual(Buffer.from(want), Buffer.from(got));
}

const isAdminChat = (chatId) => String(chatId) === String(process.env.TELEGRAM_CHAT_ID || '');

const reply = (chatId, text, extra = {}) =>
  tg('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });

const presetKeyboard = () => ({
  inline_keyboard: [
    ...PLAN_PRODUCTS.map((p) => [
      { text: `💳 ${p.name} ${fmtMnt(p.price)}`, callback_data: `q:${p.id}` },
      { text: '🏦 Банк', callback_data: `b:${p.id}` },
    ]),
    [{ text: '📋 Өнөөдрийн захиалгууд', callback_data: 'orders' }],
  ],
});

const HELP = [
  '444 Кино — захиалгын бот',
  '',
  ...PLAN_PRODUCTS.map((p) => `/${p.id} <нэр> — ${p.name} ${fmtMnt(p.price)} (QPay)`),
  `/movie <киноны-id> <нэр> — нэг кино ${fmtMnt(MOVIE_PRICE)} (QPay)`,
  '/bank <month|киноны-id> <нэр> — банкаар төлсөн',
  '/orders — өнөөдрийн захиалгууд',
  '/check <код> — QPay-ээс дахин шалгах',
  '',
  'Киноны id = сайтын хаяг: 444ulaanbaatar.com/drama/<id>',
].join('\n');

// Хариу болгож нэр бичүүлэх (товч дарсны дараа)
const ASK = { q: '📝 QPay', b: '📝 Банк' };
const askText = (mode, id) => `${ASK[mode]} · ${id}\nҮйлчлүүлэгчийн нэрийг энэ мессежид хариу болгож бичнэ үү:`;

async function runOrder(chatId, product, note, method) {
  try {
    const o = await createOrder(product, note, method);
    if (method === 'bank') {
      await reply(chatId, `🏦 ${o.note || ''} — ${o.product} ${fmtMnt(o.amount)} (банк) бүртгэлээ. Send:`);
      await reply(chatId, customerText(o));
    } else {
      // Хуулахад бэлэн: тусдаа мессеж (зөвхөн qPay_shortUrl; байхгүй бол QR зураг)
      if (o.qpay_short_url) await reply(chatId, invoiceMessage(o));
      else if (o.qr_image)
        await tgPhotoBase64(chatId, o.qr_image, `💳 ${o.product} – ${fmtMnt(o.amount)}
QR кодыг банкны аппаар уншуулж төлнө үү.`);
      else await reply(chatId, `⚠️ ${o.id}: QPay төлбөрийн холбоос ч, QR ч ирсэнгүй. /check ${o.id} эсвэл дахин үүсгэнэ үү.`);
      await reply(chatId, `ℹ️ Захиалга ${o.id} · ${o.note || 'нэргүй'} — төлөгдмөгц энд мэдэгдэнэ.`);
    }
  } catch (err) {
    await reply(chatId, `⚠️ ${err.message}`);
  }
}

// Улаанбаатарын өнөөдрийн 00:00 (UTC+8)
const todayStartUb = () => {
  const ub = new Date(Date.now() + 8 * 3600e3);
  ub.setUTCHours(0, 0, 0, 0);
  return new Date(ub.getTime() - 8 * 3600e3).toISOString();
};

async function listOrders(chatId) {
  // QPay-ийн мэдэгдэл ирээгүй байж магадгүй — хүлээгдэж буйг дахин шалгана
  const { data: pending } = await db()
    .from('kino_orders')
    .select('id')
    .eq('status', 'waiting')
    .not('qpay_invoice_id', 'is', null)
    .gte('created_at', todayStartUb())
    .limit(20);
  await Promise.all((pending || []).map((o) => settleOrder(o.id).catch(() => null)));

  const { data, error } = await db()
    .from('kino_orders')
    .select('*')
    .in('status', ['waiting', 'paid'])
    .gte('created_at', todayStartUb())
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) return reply(chatId, `⚠️ ${error.message}`);
  if (!data.length) return reply(chatId, 'Өнөөдөр хүлээгдэж буй эсвэл төлөгдсөн захиалга алга.');
  const waiting = data.filter((o) => o.status === 'waiting');
  const paid = data.filter((o) => o.status === 'paid');
  const line = (o) => `• ${o.id} · ${o.note || 'нэргүй'} · ${o.product} ${fmtMnt(o.amount)}`;
  const parts = [];
  if (waiting.length) parts.push(`⏳ Хүлээгдэж буй (${waiting.length})`, ...waiting.map(line), '');
  if (paid.length)
    parts.push(
      `✅ Төлөгдсөн, холбоос ашиглаагүй (${paid.length})`,
      ...paid.map((o) => `${line(o)}\n   ${customerText(o)}`)
    );
  return reply(chatId, parts.join('\n').slice(0, 4000));
}

async function onMessage(msg) {
  const chatId = msg.chat?.id;
  const text = String(msg.text || '').trim();
  if (!text) return;

  // Товч дарсны дараах хариу (нэр)
  const asked = msg.reply_to_message?.text || '';
  const m = asked.match(/^📝 (QPay|Банк) · ([a-z0-9-]+)/);
  if (m && !text.startsWith('/')) {
    await runOrder(chatId, m[2], text, m[1] === 'QPay' ? 'qpay' : 'bank');
    return;
  }

  if (!text.startsWith('/')) {
    await reply(chatId, HELP, { reply_markup: presetKeyboard() });
    return;
  }

  const [rawCmd, ...rest] = text.split(/\s+/);
  const cmd = rawCmd.slice(1).split('@')[0].toLowerCase();

  if (cmd === 'start' || cmd === 'help') {
    await reply(chatId, HELP, { reply_markup: presetKeyboard() });
  } else if (cmd === 'orders') {
    await listOrders(chatId);
  } else if (cmd === 'movie') {
    if (!rest[0]) await reply(chatId, 'Жишээ: /movie 1995 Бат');
    else await runOrder(chatId, rest[0], rest.slice(1).join(' '), 'qpay');
  } else if (cmd === 'bank') {
    if (!rest[0]) await reply(chatId, 'Жишээ: /bank month Бат  эсвэл  /bank 1995 Бат');
    else await runOrder(chatId, rest[0], rest.slice(1).join(' '), 'bank');
  } else if (cmd === 'check') {
    const id = String(rest[0] || '').toUpperCase();
    if (!id) {
      await reply(chatId, 'Жишээ: /check K7Q2M9XA');
      return;
    }
    try {
      const o = await settleOrder(id);
      if (!o) await reply(chatId, 'Захиалга олдсонгүй');
      else if (o.status === 'waiting') await reply(chatId, `⏳ ${o.id} — төлөгдөөгүй байна.`);
      else if (o.claim_code) await reply(chatId, `${o.status === 'claimed' ? '☑️ Ашигласан' : '✅ Төлөгдсөн'} · ${o.note}\n${customerText(o)}`);
      else await reply(chatId, `${o.id}: ${o.status}`);
    } catch (err) {
      await reply(chatId, `⚠️ ${err.message}`);
    }
  } else if (PLAN_PRODUCTS.some((p) => p.id === cmd)) {
    await runOrder(chatId, cmd, rest.join(' '), 'qpay');
  } else {
    await reply(chatId, HELP, { reply_markup: presetKeyboard() });
  }
}

async function onCallback(cb) {
  const chatId = cb.message?.chat?.id;
  await tg('answerCallbackQuery', { callback_query_id: cb.id });
  const data = String(cb.data || '');
  if (data === 'orders') return listOrders(chatId);
  const [mode, id] = data.split(':');
  if ((mode === 'q' || mode === 'b') && PLAN_PRODUCTS.some((p) => p.id === id)) {
    return reply(chatId, askText(mode, id), {
      reply_markup: { force_reply: true, input_field_placeholder: 'Үйлчлүүлэгчийн нэр' },
    });
  }
  return undefined;
}

export async function POST(request) {
  if (!secretOk(request)) return new Response('forbidden', { status: 403 });
  const update = await request.json().catch(() => ({}));
  try {
    if (update.message && isAdminChat(update.message.chat?.id)) await onMessage(update.message);
    else if (update.callback_query && isAdminChat(update.callback_query.message?.chat?.id))
      await onCallback(update.callback_query);
  } catch (err) {
    console.error('telegram webhook', err.message);
  }
  // Telegram дахин илгээхгүйн тулд үргэлж 200
  return ok();
}

// Төлөв шалгах (нууц утга буцаахгүй): тохиргоо байгаа эсэх + Telegram-ийн webhook-ийн сүүлийн алдаа
export async function GET() {
  const info = process.env.TELEGRAM_TOKEN ? await tg('getWebhookInfo', {}) : null;
  const want = 'https://444ulaanbaatar.com/api/telegram/';
  return Response.json(
    {
      env: {
        TELEGRAM_TOKEN: !!process.env.TELEGRAM_TOKEN,
        TELEGRAM_CHAT_ID: !!process.env.TELEGRAM_CHAT_ID,
        TELEGRAM_SECRET: !!process.env.TELEGRAM_SECRET,
        QPAY: !!(process.env.QPAY_USERNAME && process.env.QPAY_PASSWORD && process.env.QPAY_INVOICE_CODE),
      },
      webhook: info
        ? {
            set: !!info.url,
            urlCorrect: info.url === want,
            pending: info.pending_update_count,
            lastError: info.last_error_message || null,
            lastErrorAt: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : null,
          }
        : null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
