// ----------------------------------------------------------------------
// Telegram Bot API — зөвхөн сервер дээр.
//   TELEGRAM_TOKEN   — @BotFather-ээс авсан токен
//   TELEGRAM_CHAT_ID — зөвхөн энэ чат руу бичнэ / зөвхөн энэ чатаас команд хүлээж авна
// ----------------------------------------------------------------------

export const telegramEnabled = () => !!(process.env.TELEGRAM_TOKEN && process.env.TELEGRAM_CHAT_ID);

export async function tg(method, payload) {
  const token = process.env.TELEGRAM_TOKEN;
  if (!token) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });
    const body = await res.json().catch(() => ({}));
    if (!body.ok) console.error('telegram', method, body.description);
    return body.result ?? null;
  } catch (err) {
    console.error('telegram', method, err.message);
    return null;
  }
}

// Зураг илгээх (base64 PNG — ж: QPay-ийн qr_image). Telegram base64 хүлээж авдаггүй тул файл болгож илгээнэ.
export async function tgPhotoBase64(chatId, base64, caption = '', { parse_mode } = {}) {
  const token = process.env.TELEGRAM_TOKEN;
  if (!token || !base64) return null;
  try {
    const bytes = Buffer.from(String(base64).replace(/^data:image\/\w+;base64,/, ''), 'base64');
    const form = new FormData();
    form.append('chat_id', String(chatId));
    if (caption) form.append('caption', caption.slice(0, 1024));
    if (parse_mode) form.append('parse_mode', parse_mode);
    form.append('photo', new Blob([bytes], { type: 'image/png' }), 'qpay.png');
    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, { method: 'POST', body: form, cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    if (!body.ok) console.error('telegram sendPhoto', body.description);
    return body.result ?? null;
  } catch (err) {
    console.error('telegram sendPhoto', err.message);
    return null;
  }
}

// Админ руу мессеж (HTML горимгүй — хэрэглэгчийн бичсэн нэр алдаа үүсгэхгүй)
export const notifyAdmin = (text, extra = {}) =>
  tg('sendMessage', { chat_id: process.env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true, ...extra });
