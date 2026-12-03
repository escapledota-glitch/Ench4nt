// ----------------------------------------------------------------------
// QPay Merchant API v2 — зөвхөн сервер дээр ашиглана.
// Түлхүүрүүд (Vercel → Environment Variables):
//   QPAY_USERNAME, QPAY_PASSWORD, QPAY_INVOICE_CODE
//   QPAY_BASE_URL — заавал биш (анхдагч: https://merchant.qpay.mn,
//                   туршилтад: https://merchant-sandbox.qpay.mn)
// ----------------------------------------------------------------------

const base = () => (process.env.QPAY_BASE_URL || 'https://merchant.qpay.mn').replace(/\/+$/, '');

export const qpayEnabled = () =>
  !!(process.env.QPAY_USERNAME && process.env.QPAY_PASSWORD && process.env.QPAY_INVOICE_CODE);

let cached = { token: '', until: 0 };

async function token() {
  if (cached.token && Date.now() < cached.until) return cached.token;
  const basic = Buffer.from(`${process.env.QPAY_USERNAME}:${process.env.QPAY_PASSWORD}`).toString(
    'base64'
  );
  const res = await fetch(`${base()}/v2/auth/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}` },
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    console.error('qpay token', res.status, body);
    throw new Error('QPay-тэй холбогдож чадсангүй');
  }
  // QPay-ийн шаардлага: токеныг нэг удаа авч, хугацаа (expires_in = unix timestamp)
  // дуусах хүртэл дахин ашиглана. Хугацаа дуусахаас 1 минутын өмнө шинэчилнэ.
  const exp = Number(body.expires_in) || 0;
  let untilMs = exp > 1e9 ? exp * 1000 : Date.now() + (exp || 1800) * 1000;
  // Хугацаа нь өнгөрсөн/буруу ирвэл 30 минут ашиглана (401 ирвэл call() дахин авна)
  if (untilMs < Date.now() + 2 * 60 * 1000) untilMs = Date.now() + 30 * 60 * 1000;
  cached = { token: body.access_token, until: untilMs - 60 * 1000 };
  return cached.token;
}

async function call(path, init = {}, retry = true) {
  const res = await fetch(`${base()}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await token()}`,
      ...(init.headers || {}),
    },
    cache: 'no-store',
  });
  if (res.status === 401 && retry) {
    cached = { token: '', until: 0 };
    return call(path, init, false);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('qpay', path, res.status, body);
    throw new Error(body.message || 'QPay алдаа');
  }
  return body;
}

// Нэхэмжлэх үүсгэнэ → { invoice_id, qr_text, qr_image, qPay_shortUrl, urls[] }
export function createInvoice({ senderNo, receiver, description, amount, callbackUrl }) {
  return call('/v2/invoice', {
    method: 'POST',
    body: JSON.stringify({
      invoice_code: process.env.QPAY_INVOICE_CODE,
      sender_invoice_no: senderNo,
      invoice_receiver_code: receiver,
      invoice_description: description.slice(0, 200),
      amount,
      callback_url: callbackUrl,
    }),
  });
}

// Нэхэмжлэхийн төлбөр → { paid, paidAmount, paymentId }
export async function checkInvoice(invoiceId) {
  const r = await call('/v2/payment/check', {
    method: 'POST',
    body: JSON.stringify({
      object_type: 'INVOICE',
      object_id: invoiceId,
      offset: { page_number: 1, page_limit: 100 },
    }),
  });
  const rows = (r.rows || []).filter((x) => String(x.payment_status).toUpperCase() === 'PAID');
  const paidAmount =
    rows.reduce((s, x) => s + Number(x.payment_amount || 0), 0) || Number(r.paid_amount || 0);
  return {
    paid: rows.length > 0,
    paidAmount,
    paymentId: rows[0]?.payment_id ? String(rows[0].payment_id) : null,
  };
}
