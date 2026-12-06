import { qpayEnabled, createInvoice } from 'src/lib/qpay';

import { PLANS, planPriceFor, DEFAULT_PRICE } from 'src/sections/drama/drama-data';

import { settle } from './_settle';
import { db, HttpError, errorResponse } from '../admin/_lib';

// ----------------------------------------------------------------------
// QPay төлбөр
//   GET                                   → { enabled }  (QPay тохируулсан эсэх)
//   POST { action: 'create', kind, item }  → нэхэмжлэх (QR + банкны апп холбоосууд)
//   POST { action: 'check', id }           → { paid }   (төлөгдсөн бол эрхийг олгоно)
// Толгойд: Authorization: Bearer <Supabase хэрэглэгчийн токен>
// Үнийг ҮРГЭЛЖ сервер тооцно — хөтчөөс ирсэн дүнд итгэхгүй.
// ----------------------------------------------------------------------

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { headers: { 'Cache-Control': 'no-store' } };

async function requireUser(request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Нэвтэрнэ үү');
  const { data } = await db().auth.getUser(token);
  if (!data?.user) throw new HttpError(401, 'Нэвтрэлтийн хугацаа дууссан. Дахин нэвтэрнэ үү.');
  return data.user;
}

async function priceFor(kind, item, user) {
  if (kind === 'plan') {
    const plan = PLANS.find((p) => p.id === item);
    if (!plan) throw new HttpError(400, 'Буруу багц');
    // Сарын хямдрал: нийтийн 48 цаг эсвэл хэрэглэгчийн хувийн 24 цаг (app_metadata.offer_until)
    const amount = planPriceFor(plan.id, user?.app_metadata?.offer_until);
    return { amount, description: `444 Кино — ${plan.name} багц` };
  }
  if (kind === 'movie') {
    const { data: s } = await db()
      .from('series')
      .select('id, title, price, published')
      .eq('id', String(item))
      .maybeSingle();
    if (!s || !s.published) throw new HttpError(404, 'Кино олдсонгүй');
    const amount = s.price ?? DEFAULT_PRICE;
    if (!(amount > 0)) throw new HttpError(400, 'Энэ кино тусдаа зарагдахгүй — багцаар үзнэ үү');
    return { amount, description: `444 Кино — ${s.title}` };
  }
  throw new HttpError(400, 'Буруу хүсэлт');
}

async function create(request, user, kind, item) {
  if (!qpayEnabled()) throw new HttpError(503, 'Төлбөрийн систем одоогоор идэвхжээгүй байна.');
  const { amount, description } = await priceFor(kind, item, user);

  const { data: row, error } = await db()
    .from('payments')
    .insert({ user_id: user.id, kind, item: String(item), amount })
    .select('id')
    .single();
  if (error)
    throw new HttpError(
      500,
      /payments/.test(error.message)
        ? 'Төлбөрийн хүснэгт бэлэн биш (supabase/qpay.sql).'
        : error.message
    );

  const origin = new URL(request.url).origin;
  const inv = await createInvoice({
    senderNo: row.id,
    receiver: user.id.slice(0, 20),
    description,
    amount,
    callbackUrl: `${origin}/api/kino/pay/callback/?id=${row.id}`,
  }).catch((err) => {
    throw new HttpError(502, err.message || 'QPay нэхэмжлэх үүссэнгүй. Дахин оролдоно уу.');
  });

  await db().from('payments').update({ invoice_id: inv.invoice_id }).eq('id', row.id);

  return {
    id: row.id,
    amount,
    qrImage: inv.qr_image ? `data:image/png;base64,${inv.qr_image}` : null,
    shortUrl: inv.qPay_shortUrl || null,
    banks: (inv.urls || []).map((u) => ({
      name: u.description || u.name,
      logo: u.logo,
      link: u.link,
    })),
  };
}

export async function GET() {
  return Response.json({ enabled: qpayEnabled() }, noStore);
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const user = await requireUser(request);
    if (body.action === 'create')
      return Response.json(await create(request, user, body.kind, body.item), noStore);
    if (body.action === 'check') {
      if (!/^[0-9a-f-]{36}$/i.test(String(body.id || ''))) throw new HttpError(400, 'Буруу хүсэлт');
      return Response.json(await settle(body.id, user.id), noStore);
    }
    throw new HttpError(400, 'Буруу хүсэлт');
  } catch (err) {
    return errorResponse(err);
  }
}
