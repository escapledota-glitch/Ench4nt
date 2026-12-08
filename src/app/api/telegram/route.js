import { timingSafeEqual } from 'crypto';

import { tg, tgPhotoBase64 } from 'src/lib/telegram';
import { db } from 'src/app/api/kino/admin/_lib';
import { getSession, setSession, clearSession } from 'src/lib/bot/session';
import { MOVIE_PRICE, planProduct, PLAN_PRODUCTS } from 'src/lib/order-products';
import { movieById, priceText, productKeyboard, movieIdFromText, looksLikeSiteLink } from 'src/lib/bot/catalog';
import {
  fmtMnt,
  markPaid,
  createOrder,
  settleOrder,
  claimButtons,
  customerText,
  invoiceMessage,
  regenerateClaim,
} from 'src/lib/orders';
import { normPhone, lookup, cardText, cardKeyboard, removeKeyboard, grantTarget, grant, revoke, PAYMENT_LABEL } from 'src/lib/bot/access';

// ----------------------------------------------------------------------
// Telegram админ бот (webhook, группт). Зөвхөн TELEGRAM_CHAT_ID-аас ирснийг гүйцэтгэнэ,
// X-Telegram-Bot-Api-Secret-Token заавал таарна. Бүгд товчлуураар (Монгол).
// Хуучин командууд (/month, /movie, /bank, /orders, /check) хэвээр ажиллана.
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

const send = (chatId, text, extra = {}) =>
  tg('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });

// ---------- Үндсэн цэс (байнгын товчлуур) ----------
const M = {
  qpay: '💳 QPay холбоос',
  bank: '🏦 Банкны төлбөр',
  access: '👤 Эрх удирдах',
  orders: '📋 Захиалгууд',
  today: '📊 Өнөөдөр',
  search: '🔍 Хайх',
  help: '❓ Заавар',
};
const MAIN_KEYBOARD = {
  keyboard: [
    [{ text: M.qpay }, { text: M.bank }],
    [{ text: M.access }, { text: M.orders }],
    [{ text: M.today }, { text: M.search }],
    [{ text: M.help }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

const GUIDE = [
  '❓ ЗААВАР — 444 Кино бот',
  '',
  '💳 QPay-ээр зарах:',
  '1. "💳 QPay холбоос" → кино эсвэл "1 сар" сонгоно (эсвэл киноны холбоосоо буулгана).',
  '2. Хэрэглэгчийн нэрийг бичнэ (эсвэл ⏭ Алгасах).',
  '3. Гарсан бичвэрийг хуулж Messenger-ээр илгээнэ.',
  '4. Төлөгдмөгц энд "✅ … төлсөн" гэж ирнэ — доторх линкийг хэрэглэгчид илгээнэ.',
  '',
  '🏦 Банкаар шилжүүлсэн бол:',
  '"🏦 Банкны төлбөр" → бүтээгдэхүүн → нэр → мөнгө орсныг шалгаад "✅ Тийм" → линкийг илгээнэ.',
  '',
  '😟 Төлсөн ч линк ирээгүй бол:',
  '• "📋 Захиалгууд" → тухайн захиалга → "🔄 QPay шалгах".',
  '• Эсвэл "👤 Эрх удирдах" → утасны дугаар → эрх нэмнэ.',
  '',
  '➖ Эрх хасах: "👤 Эрх удирдах" → дугаар → "➖ Эрх хасах" → шалтгаан → батална.',
  '',
  '/start — цэсийг дахин гаргах · /cancel — одоогийн үйлдлийг болих',
].join('\n');

const COPY_MAX = 256;
const copyRow = (label, text) => (text && text.length <= COPY_MAX ? [{ text: label, copy_text: { text } }] : null);

// ---------- Бүтээгдэхүүн ----------
async function productInfo(item) {
  const plan = planProduct(item);
  if (plan) return { item: plan.id, name: plan.name, price: plan.price };
  const mv = await movieById(item);
  return mv ? { item: mv.id, name: mv.title, price: MOVIE_PRICE } : null;
}

const FLOW_TITLE = { q: '💳 QPay холбоос', b: '🏦 Банкны төлбөр' };

async function startProductPick(chatId, userId, flow) {
  await setSession(chatId, userId, { flow, step: 'product' });
  return send(chatId, `${FLOW_TITLE[flow]}\nБүтээгдэхүүнээ сонгоно уу эсвэл сайтын киноны холбоосыг энд буулгана уу:`, {
    reply_markup: await productKeyboard(flow),
  });
}

async function askName(chatId, userId, flow, info) {
  await setSession(chatId, userId, { flow, step: 'name', item: info.item });
  return send(chatId, `${flow === 'b' ? '🏦' : '🎬'} ${info.name} – ${priceText(info.price)}\n\nХэрэглэгчийн нэр?`, {
    reply_markup: {
      inline_keyboard: [[{ text: '⏭ Алгасах', callback_data: 'skip' }, { text: '✖ Болих', callback_data: 'cancel' }]],
    },
  });
}

// Нэр авсны дараа: QPay → нэхэмжлэх, банк → баталгаажуулах асуулт
async function afterName(chatId, userId, state, name) {
  const info = await productInfo(state.item);
  if (!info) {
    await clearSession(chatId, userId);
    return send(chatId, '⚠️ Бүтээгдэхүүн олдсонгүй. Дахин эхлүүлнэ үү.', { reply_markup: MAIN_KEYBOARD });
  }
  if (state.flow === 'b') {
    await setSession(chatId, userId, { ...state, step: 'confirm', name });
    return send(
      chatId,
      `🏦 Банкны төлбөр\n👤 ${name || 'Нэргүй'}\n🎬 ${info.name} – ${priceText(info.price)}\n\nДансанд мөнгө орсныг шалгасан уу?`,
      {
        reply_markup: {
          inline_keyboard: [[{ text: '✅ Тийм, орсон', callback_data: 'bconf' }, { text: '❌ Үгүй', callback_data: 'cancel' }]],
        },
      }
    );
  }
  await clearSession(chatId, userId);
  return createQpay(chatId, state.item, name);
}

async function createQpay(chatId, item, name) {
  try {
    const o = await createOrder(item, name, 'qpay');
    const text = invoiceMessage(o);
    const rows = [copyRow('📋 Хуулах', text), copyRow('🔗 Холбоос хуулах', o.qpay_short_url)].filter(Boolean);
    if (o.qpay_short_url) await send(chatId, text, rows.length ? { reply_markup: { inline_keyboard: rows } } : {});
    else if (o.qr_image) await tgPhotoBase64(chatId, o.qr_image, invoiceMessage(o, null));
    else await send(chatId, `⚠️ ${o.id}: QPay холбоос ч, QR ч ирсэнгүй. Дахин оролдоно уу.`);
    return send(chatId, `ℹ️ Захиалга ${o.id} · ${o.note || 'нэргүй'} — төлөгдмөгц энд мэдэгдэнэ.`, {
      reply_markup: { inline_keyboard: [[{ text: '🔄 QPay шалгах', callback_data: `chk:${o.id}` }]] },
    });
  } catch (err) {
    return send(chatId, `⚠️ ${err.message}`);
  }
}

async function sendClaim(chatId, o, title) {
  if (title) await send(chatId, title);
  return send(chatId, customerText(o), { reply_markup: claimButtons(o) });
}

// ---------- Захиалгууд (түр: өнөөдрийнх; дараагийн алхамд хуудаслалттай) ----------
const todayStartUb = () => {
  const ub = new Date(Date.now() + 8 * 3600e3);
  ub.setUTCHours(0, 0, 0, 0);
  return new Date(ub.getTime() - 8 * 3600e3).toISOString();
};

async function listOrders(chatId) {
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
  if (error) return send(chatId, `⚠️ ${error.message}`);
  if (!data.length) return send(chatId, 'Өнөөдөр хүлээгдэж буй эсвэл төлөгдсөн захиалга алга.');
  const waiting = data.filter((o) => o.status === 'waiting');
  const paid = data.filter((o) => o.status === 'paid');
  const line = (o) => `• ${o.id} · ${o.note || 'нэргүй'} · ${o.product} ${fmtMnt(o.amount)}`;
  const parts = [];
  if (waiting.length) parts.push(`⏳ Хүлээгдэж буй (${waiting.length})`, ...waiting.map(line), '');
  if (paid.length) parts.push(`✅ Төлөгдсөн, холбоос ашиглаагүй (${paid.length})`, ...paid.map((o) => `${line(o)}\n   ${customerText(o)}`));
  return send(chatId, parts.join('\n').slice(0, 4000));
}

// ---------- Хуучин командууд (нийцтэй байлгах) ----------
async function legacyOrder(chatId, product, note, method) {
  if (method === 'qpay') return createQpay(chatId, product, note);
  try {
    const o = await createOrder(product, note, 'bank');
    return send(chatId, `🏦 ${o.note || 'Нэргүй'} — ${o.product} ${fmtMnt(o.amount)}\nДансанд мөнгө орсныг шалгасан уу?`, {
      reply_markup: {
        inline_keyboard: [[{ text: '✅ Тийм, орсон', callback_data: `bok:${o.id}` }, { text: '❌ Үгүй', callback_data: `bno:${o.id}` }]],
      },
    });
  } catch (err) {
    return send(chatId, `⚠️ ${err.message}`);
  }
}

async function checkOrder(chatId, id) {
  try {
    const o = await settleOrder(id);
    if (!o) return send(chatId, 'Захиалга олдсонгүй');
    if (o.status === 'waiting') return send(chatId, `⏳ ${o.id} — одоогоор төлөгдөөгүй байна.`);
    if (o.claim_code) return sendClaim(chatId, o, `${o.status === 'claimed' ? '☑️ Ашигласан' : '✅ Төлөгдсөн'} · ${o.note || 'нэргүй'} · ${o.product}`);
    return send(chatId, `${o.id}: ${o.status}`);
  } catch (err) {
    return send(chatId, `⚠️ ${err.message}`);
  }
}

const SOON = '🛠 Энэ хэсэг дараагийн алхамд нэмэгдэнэ.';

// ---------- 👤 Эрх удирдах ----------
const CANCEL_ROW = [{ text: '✖ Болих', callback_data: 'cancel' }];
const EXPIRED = '⌛ Хугацаа дууссан. "👤 Эрх удирдах"-аас дахин эхлүүлнэ үү.';
const tgUserName = (from) => (from?.username ? `@${from.username}` : [from?.first_name, from?.last_name].filter(Boolean).join(' ') || String(from?.id || ''));

async function askPhone(chatId, userId) {
  await setSession(chatId, userId, { flow: 'a', step: 'phone' });
  return send(chatId, '👤 Эрх удирдах\n📱 Хэрэглэгчийн утасны дугаар? (8 оронтой)', {
    reply_markup: { inline_keyboard: [CANCEL_ROW] },
  });
}

async function showCard(chatId, userId, phone) {
  const info = await lookup(phone);
  await setSession(chatId, userId, { flow: 'a', step: 'card', phone });
  const hint = info.user ? '' : '\n\nℹ️ Эрх нэмбэл энэ дугаараар сайтад анх нэвтрэхэд автоматаар идэвхжинэ.';
  return send(chatId, `${cardText(info)}${hint}`.slice(0, 4000), { reply_markup: cardKeyboard(info) });
}

async function askPayment(chatId, userId, state, target) {
  await setSession(chatId, userId, { ...state, step: 'pay', kind: target.kind, item: target.item });
  return send(chatId, `👤 ${state.phone}\n➕ ${target.name}\n\nТөлбөрийн төрөл?`, {
    reply_markup: {
      inline_keyboard: [
        [{ text: PAYMENT_LABEL.bank, callback_data: 'ap:bank' }],
        [{ text: PAYMENT_LABEL.qpay, callback_data: 'ap:qpay' }],
        [{ text: PAYMENT_LABEL.free, callback_data: 'ap:free' }],
        CANCEL_ROW,
      ],
    },
  });
}

async function accessPickMovie(chatId, userId, movieId, closeButtons) {
  const state = await getSession(chatId, userId);
  if (state.flow !== 'a' || !state.phone) return send(chatId, EXPIRED);
  const target = await grantTarget('movie', movieId);
  if (!target) return send(chatId, 'Энэ кино олдсонгүй. Доороос сонгоно уу:', { reply_markup: await productKeyboard('a') });
  if (closeButtons) await closeButtons();
  return askPayment(chatId, userId, state, target);
}

// Эрх удирдахын бичвэр алхмууд (дугаар, киноны холбоос, шалтгаан). Зохицсон бол true.
async function accessText(chatId, userId, state, text) {
  if (state.step === 'phone') {
    const phone = normPhone(text);
    if (!phone) {
      await send(chatId, '⚠️ 8 оронтой утасны дугаар оруулна уу (жишээ: 99112233).', { reply_markup: { inline_keyboard: [CANCEL_ROW] } });
      return true;
    }
    await showCard(chatId, userId, phone);
    return true;
  }
  if (state.step === 'movie' && looksLikeSiteLink(text)) {
    const id = movieIdFromText(text);
    await accessPickMovie(chatId, userId, id || '-', null);
    return true;
  }
  if (state.step === 'reason') {
    const reason = text.slice(0, 300);
    await setSession(chatId, userId, { ...state, step: 'rconfirm', reason });
    await send(chatId, `👤 ${state.phone}\n➖ ${state.whatName}\n📝 Шалтгаан: ${reason}\n\nЭрхийг хасах уу?`, {
      reply_markup: { inline_keyboard: [[{ text: '✅ Тийм', callback_data: 'arok' }, { text: '❌ Үгүй', callback_data: 'cancel' }]] },
    });
    return true;
  }
  return false;
}

// Эрх удирдахын товчнууд (ac:*, ap:*, ag*, ar*). Зохицсон бол true.
async function accessCallback(cb, data, closeButtons) {
  const chatId = cb.message?.chat?.id;
  const userId = cb.from?.id;
  if (!/^(ac|ap|ar):|^(agok|arok)$/.test(data)) return false;
  const state = await getSession(chatId, userId);
  if (state.flow !== 'a' || !state.phone) {
    await send(chatId, EXPIRED);
    return true;
  }

  let m = data.match(/^ac:add:(month|week)$/);
  if (m) {
    await closeButtons();
    await askPayment(chatId, userId, state, await grantTarget('plan', m[1]));
    return true;
  }
  if (data === 'ac:movie') {
    await closeButtons();
    await setSession(chatId, userId, { ...state, step: 'movie' });
    await send(chatId, `👤 ${state.phone}\n🎬 Кино сонгоно уу эсвэл киноны холбоосыг буулгана уу:`, { reply_markup: await productKeyboard('a') });
    return true;
  }
  m = data.match(/^ap:(bank|qpay|free)$/);
  if (m) {
    if (state.step !== 'pay') return send(chatId, EXPIRED).then(() => true);
    const target = await grantTarget(state.kind, state.item);
    await closeButtons();
    await setSession(chatId, userId, { ...state, step: 'gconfirm', payment: m[1] });
    const extend = target.kind === 'plan' ? '\n(Идэвхтэй эрх байвал дуусах өдрөөс нь сунгана)' : '';
    await send(chatId, `👤 ${state.phone}\n➕ ${target.name}\nТөлбөр: ${PAYMENT_LABEL[m[1]]}${extend}\n\nЭрх нэмэх үү?`, {
      reply_markup: { inline_keyboard: [[{ text: '✅ Тийм', callback_data: 'agok' }, { text: '❌ Үгүй', callback_data: 'cancel' }]] },
    });
    return true;
  }
  if (data === 'agok') {
    if (state.step !== 'gconfirm') return send(chatId, EXPIRED).then(() => true);
    await closeButtons();
    await setSession(chatId, userId, { flow: 'a', step: 'card', phone: state.phone }); // давхар дарахаас хамгаална
    try {
      const target = await grantTarget(state.kind, state.item);
      const res = await grant({ phone: state.phone, target, payment: state.payment, tgUser: tgUserName(cb.from) });
      const orderNote = res.order ? ` · захиалга ${res.order}` : '';
      await send(
        chatId,
        res.pregrant
          ? `⏳ ${state.phone}: ${target.name} хадгаллаа — сайтад анх нэвтрэхэд автоматаар идэвхжинэ${orderNote}.`
          : `✅ ${state.phone}: ${target.name} нэмэгдлээ${orderNote}.`
      );
    } catch (err) {
      await send(chatId, `⚠️ ${err.message}`);
    }
    await showCard(chatId, userId, state.phone);
    return true;
  }
  if (data === 'ac:rm') {
    const info = await lookup(state.phone);
    await closeButtons();
    await send(chatId, `👤 ${state.phone}\n➖ Юуг хасах вэ?`, { reply_markup: removeKeyboard(info) });
    return true;
  }
  m = data.match(/^ar:(sub|mv:[a-z0-9-]+|pg:\d+)$/);
  if (m) {
    const info = await lookup(state.phone);
    const what = m[1];
    let whatName = null;
    if (what === 'sub' && info.sub?.active) whatName = 'Сарын эрх';
    if (what.startsWith('mv:')) whatName = info.movies.find((x) => x.id === what.slice(3))?.title;
    if (what.startsWith('pg:')) whatName = info.pending.find((g) => String(g.id) === what.slice(3))?.title;
    if (!whatName) return send(chatId, 'Олдсонгүй — аль хэдийн хасагдсан байж магадгүй.').then(() => true);
    if (what.startsWith('pg:')) whatName += ' (урьдчилсан)';
    await closeButtons();
    await setSession(chatId, userId, { ...state, step: 'reason', what, whatName });
    await send(chatId, `👤 ${state.phone}\n➖ ${whatName}\n\n📝 Хасах шалтгаанаа бичнэ үү:`, { reply_markup: { inline_keyboard: [CANCEL_ROW] } });
    return true;
  }
  if (data === 'arok') {
    if (state.step !== 'rconfirm') return send(chatId, EXPIRED).then(() => true);
    await closeButtons();
    await setSession(chatId, userId, { flow: 'a', step: 'card', phone: state.phone });
    try {
      await revoke({ phone: state.phone, what: state.what, reason: state.reason, tgUser: tgUserName(cb.from) });
      await send(chatId, `✅ ${state.phone}: ${state.whatName} хасагдлаа.`);
    } catch (err) {
      await send(chatId, `⚠️ ${err.message}`);
    }
    await showCard(chatId, userId, state.phone);
    return true;
  }
  return false;
}

// ---------- Мессеж ----------
async function onMessage(msg) {
  const chatId = msg.chat?.id;
  const userId = msg.from?.id;
  const text = String(msg.text || '').trim();
  if (!text || !userId) return undefined;

  // Командууд (/cmd эсвэл /cmd@botname)
  if (text.startsWith('/')) {
    const [rawCmd, ...rest] = text.split(/\s+/);
    const cmd = rawCmd.slice(1).split('@')[0].toLowerCase();
    if (cmd === 'start' || cmd === 'help' || cmd === 'menu') {
      await clearSession(chatId, userId).catch(() => null);
      return send(chatId, '444 Кино бот — доорх цэснээс сонгоно уу 👇', { reply_markup: MAIN_KEYBOARD });
    }
    if (cmd === 'cancel') {
      await clearSession(chatId, userId);
      return send(chatId, '✖ Болиулсан.', { reply_markup: MAIN_KEYBOARD });
    }
    if (cmd === 'orders') return listOrders(chatId);
    if (cmd === 'check') return rest[0] ? checkOrder(chatId, rest[0].toUpperCase()) : send(chatId, 'Жишээ: /check K7Q2M9XA');
    if (cmd === 'movie') return rest[0] ? legacyOrder(chatId, rest[0], rest.slice(1).join(' '), 'qpay') : send(chatId, 'Жишээ: /movie 1995 Бат');
    if (cmd === 'bank') return rest[0] ? legacyOrder(chatId, rest[0], rest.slice(1).join(' '), 'bank') : send(chatId, 'Жишээ: /bank month Бат');
    if (PLAN_PRODUCTS.some((p) => p.id === cmd)) return legacyOrder(chatId, cmd, rest.join(' '), 'qpay');
    return undefined; // бусад командыг үл тооно
  }

  // Үндсэн цэс
  switch (text) {
    case M.qpay:
      return startProductPick(chatId, userId, 'q');
    case M.bank:
      return startProductPick(chatId, userId, 'b');
    case M.orders:
      await clearSession(chatId, userId);
      return listOrders(chatId);
    case M.help:
      return send(chatId, GUIDE, { reply_markup: MAIN_KEYBOARD });
    case M.access:
      return askPhone(chatId, userId);
    // (📊 / 🔍 — дараагийн алхамд)
    case M.today:
    case M.search:
      return send(chatId, SOON);
    default:
      break;
  }

  const state = await getSession(chatId, userId);

  // 👤 Эрх удирдах: дугаар / киноны холбоос / шалтгаан
  if (state.flow === 'a' && (await accessText(chatId, userId, state, text))) return undefined;

  // Бүтээгдэхүүн сонгох алхамд киноны холбоос буулгасан
  if (state.step === 'product' && looksLikeSiteLink(text)) {
    const id = movieIdFromText(text);
    const info = id ? await productInfo(id) : null;
    if (!info) {
      return send(chatId, 'Энэ киноны холбоос олдсонгүй. Доороос сонгоно уу:', {
        reply_markup: await productKeyboard(state.flow),
      });
    }
    return askName(chatId, userId, state.flow, info);
  }

  // Нэр хүлээж байна
  if (state.step === 'name') return afterName(chatId, userId, state, text.slice(0, 120));

  // Ямар ч алхамгүй үед киноны холбоос буулгавал → QPay эсвэл банк
  if (!state.step && looksLikeSiteLink(text)) {
    const id = movieIdFromText(text);
    const info = id ? await productInfo(id) : null;
    if (!info) return undefined;
    return send(chatId, `🎬 ${info.name} – ${priceText(info.price)}`, {
      reply_markup: {
        inline_keyboard: [[{ text: '💳 QPay холбоос', callback_data: `p:q:${info.item}` }, { text: '🏦 Банкны төлбөр', callback_data: `p:b:${info.item}` }]],
      },
    });
  }

  // Группын энгийн ярианд хариулахгүй
  return undefined;
}

// ---------- Товч (callback) ----------
async function onCallback(cb) {
  const chatId = cb.message?.chat?.id;
  const userId = cb.from?.id;
  const msgId = cb.message?.message_id;
  const data = String(cb.data || '');
  // Товч "ачаалж байна" гэж гацахгүйн тулд хамгийн түрүүнд хариулна
  await tg('answerCallbackQuery', { callback_query_id: cb.id });
  const closeButtons = () => tg('editMessageReplyMarkup', { chat_id: chatId, message_id: msgId, reply_markup: { inline_keyboard: [] } });

  if (data === 'noop') return undefined;
  if (data === 'close') return closeButtons();
  if (data === 'cancel') {
    await clearSession(chatId, userId);
    await closeButtons();
    return send(chatId, '✖ Болиулсан.');
  }

  if (await accessCallback(cb, data, closeButtons)) return undefined;

  let m = data.match(/^pp:([qba]):(\d+)$/);
  if (m) {
    return tg('editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: msgId,
      reply_markup: await productKeyboard(m[1], Number(m[2])),
    });
  }

  m = data.match(/^p:([qba]):([a-z0-9-]+)$/);
  if (m && m[1] === 'a') return accessPickMovie(chatId, userId, m[2], closeButtons);
  if (m) {
    const info = await productInfo(m[2]);
    if (!info) return send(chatId, '⚠️ Бүтээгдэхүүн олдсонгүй.');
    await closeButtons();
    return askName(chatId, userId, m[1], info);
  }

  if (data === 'skip') {
    const state = await getSession(chatId, userId);
    if (state.step !== 'name') return send(chatId, '⌛ Хугацаа дууссан. Дахин эхлүүлнэ үү.');
    await closeButtons();
    return afterName(chatId, userId, state, '');
  }

  if (data === 'bconf') {
    const state = await getSession(chatId, userId);
    if (state.step !== 'confirm' || state.flow !== 'b') return send(chatId, '⌛ Хугацаа дууссан. Дахин эхлүүлнэ үү.');
    await closeButtons();
    await clearSession(chatId, userId);
    try {
      const o = await createOrder(state.item, state.name, 'bank');
      const paid = await markPaid(o.id, null, { notify: false });
      if (!paid?.claim_code) return send(chatId, `⚠️ ${o.id}: ${paid?.status || 'алдаа'}`);
      return sendClaim(chatId, paid, `✅ ${paid.note || 'Нэргүй'} — ${paid.product} ${fmtMnt(paid.amount)} (банк) бүртгэлээ. Хэрэглэгчид илгээнэ үү:`);
    } catch (err) {
      return send(chatId, `⚠️ ${err.message}`);
    }
  }

  // Хуучин /bank командын баталгаажуулалт
  m = data.match(/^(bok|bno):([0-9A-Z]{8})$/);
  if (m) {
    const [, act, id] = m;
    const { data: o } = await db().from('kino_orders').select('*').eq('id', id).maybeSingle();
    if (!o || o.payment_method !== 'bank') return send(chatId, 'Захиалга олдсонгүй');
    await closeButtons();
    if (act === 'bno') {
      if (o.status === 'waiting') await db().from('kino_orders').update({ status: 'expired' }).eq('id', id).eq('status', 'waiting');
      return send(chatId, `✖ ${o.id} болиулсан. Эрх үүсээгүй.`);
    }
    const paid = await markPaid(id, null, { notify: false });
    if (!paid?.claim_code) return send(chatId, `⚠️ ${id}: ${paid?.status || 'алдаа'}`);
    return sendClaim(chatId, paid, `✅ ${paid.note || 'Нэргүй'} — ${paid.product} (банк) бүртгэлээ. Хэрэглэгчид илгээнэ үү:`);
  }

  m = data.match(/^chk:([0-9A-Z]{8})$/);
  if (m) return checkOrder(chatId, m[1]);

  // 🔁 Дахин гаргах: шинэ claim линк (хуучин нь ажиллахаа болино) — эхлээд асууна
  m = data.match(/^regen:([0-9A-Z]{8})$/);
  if (m) {
    const { data: o } = await db().from('kino_orders').select('*').eq('id', m[1]).maybeSingle();
    if (!o) return send(chatId, 'Захиалга олдсонгүй');
    if (o.status === 'claimed') {
      return send(
        chatId,
        `☑️ ${o.id} — хэрэглэгч энэ линкийг аль хэдийн ашигласан, эрх нь дансанд нь байна. Асуудал байвал "👤 Эрх удирдах"-аар шалгана уу.`
      );
    }
    if (o.status !== 'paid') return send(chatId, `${o.id}: ${o.status} — төлөгдсөн захиалга биш.`);
    return send(chatId, `🔁 ${o.note || 'Нэргүй'} · ${o.product}\nШинэ линк гаргах уу? Хуучин линк ажиллахаа болино.`, {
      reply_markup: {
        inline_keyboard: [[{ text: '✅ Тийм', callback_data: `regenok:${o.id}` }, { text: '❌ Үгүй', callback_data: 'close' }]],
      },
    });
  }
  m = data.match(/^regenok:([0-9A-Z]{8})$/);
  if (m) {
    await closeButtons();
    try {
      const o = await regenerateClaim(m[1]);
      return sendClaim(chatId, o, `🔁 Шинэ линк — ${o.note || 'Нэргүй'} · ${o.product}. Хуучин линк ажиллахаа больсон:`);
    } catch (err) {
      return send(chatId, `⚠️ ${err.message}`);
    }
  }

  return undefined;
}

export async function POST(request) {
  if (!secretOk(request)) return new Response('forbidden', { status: 403 });
  const update = await request.json().catch(() => ({}));
  try {
    if (update.message && isAdminChat(update.message.chat?.id)) await onMessage(update.message);
    else if (update.callback_query) {
      if (isAdminChat(update.callback_query.message?.chat?.id)) await onCallback(update.callback_query);
      else await tg('answerCallbackQuery', { callback_query_id: update.callback_query.id });
    }
  } catch (err) {
    console.error('telegram webhook', err.message);
    const chatId = update.message?.chat?.id || update.callback_query?.message?.chat?.id;
    if (chatId && isAdminChat(chatId)) await send(chatId, `⚠️ ${err.message}`).catch(() => null);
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
