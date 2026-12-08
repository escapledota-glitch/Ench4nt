import { timingSafeEqual } from 'crypto';

import { db, HttpError, errorResponse } from 'src/app/api/kino/admin/_lib';
import { settleOrder, customerText, regenerateClaim, findUserByPhone } from 'src/lib/orders';

// ----------------------------------------------------------------------
// Жижиг засварын админ (ADMIN_KEY). Толгойд: x-admin-key
//   { action: 'search', q }         — код / claim код / утас / нэрээр хайх
//   { action: 'check', id }         — QPay-ээс дахин шалгах
//   { action: 'regenerate', id }    — шинэ claim холбоос (хуучин нь ажиллахаа болино)
//   { action: 'move', id, phone }   — худалдан авалтыг өөр данс руу шилжүүлэх
// ----------------------------------------------------------------------

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function requireKey(request) {
  const want = process.env.ADMIN_KEY || '';
  const got = request.headers.get('x-admin-key') || '';
  if (want.length < 12) throw new HttpError(503, 'ADMIN_KEY тохируулаагүй (12+ тэмдэгт) байна');
  if (want.length !== got.length || !timingSafeEqual(Buffer.from(want), Buffer.from(got))) {
    throw new HttpError(401, 'Нууц үг буруу');
  }
}

const withLink = (o) => ({ ...o, customer_text: o.claim_code ? customerText(o) : null });

async function search(q) {
  const s = String(q || '').trim();
  let query = db().from('kino_orders').select('*').order('created_at', { ascending: false }).limit(50);
  if (/^[0-9A-Za-z]{8}$/.test(s) && !/^\d{8}$/.test(s)) query = query.eq('id', s.toUpperCase());
  else if (/^[0-9A-Za-z]{12}$/.test(s)) query = query.eq('claim_code', s.toUpperCase());
  else if (/^\+?(976)?\d{8}$/.test(s.replace(/\s/g, ''))) {
    const user = await findUserByPhone(s);
    query = query.eq('claimed_by_user_id', user.id);
  } else if (s) query = query.ilike('note', `%${s.replace(/[%_]/g, '')}%`);
  const { data, error } = await query;
  if (error) throw new HttpError(500, error.message);

  // Данс эзэмшигчийн утсыг харуулна
  const ids = [...new Set(data.map((o) => o.claimed_by_user_id).filter(Boolean))];
  const phones = {};
  await Promise.all(
    ids.map(async (id) => {
      const { data: u } = await db().auth.admin.getUserById(id);
      phones[id] = u?.user?.user_metadata?.phone || u?.user?.email || id;
    })
  );
  return data.map((o) => ({ ...withLink(o), claimed_by: o.claimed_by_user_id ? phones[o.claimed_by_user_id] : null }));
}

export async function POST(request) {
  try {
    requireKey(request);
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || '').toUpperCase();
    switch (body.action) {
      case 'search':
        return Response.json({ orders: await search(body.q) });
      case 'check': {
        const o = await settleOrder(id);
        if (!o) throw new HttpError(404, 'Захиалга олдсонгүй');
        return Response.json({ order: withLink(o) });
      }
      case 'regenerate':
        return Response.json({ order: withLink(await regenerateClaim(id)) });
      case 'move': {
        const user = await findUserByPhone(body.phone);
        const { error } = await db().rpc('move_order', { p_order: id, p_user: user.id });
        if (error) throw new HttpError(400, error.message);
        return Response.json({ ok: true });
      }
      default:
        throw new HttpError(400, 'Буруу хүсэлт');
    }
  } catch (err) {
    return errorResponse(err);
  }
}
