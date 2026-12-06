import { PROMO_ENDS, OFFER_HOURS, promoActive } from 'src/sections/drama/drama-data';

import { db, HttpError, errorResponse } from '../admin/_lib';

// ----------------------------------------------------------------------
// Сарын багцын хувийн хямдрал
//   POST { start: true }  → сайтад орж ирэх бүрд: хямдралыг дахин OFFER_HOURS (3 цаг) болгож сунгана
//   POST { start: false } → одоогийнхыг л буцаана
//   → { until }  (ms; 0 = хямдралгүй)
// Толгойд: Authorization: Bearer <Supabase хэрэглэгчийн токен>
// Хугацааг Auth app_metadata.offer_until-д хадгална (хэрэглэгч өөрөө өөрчилж чадахгүй).
// ----------------------------------------------------------------------

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const noStore = { headers: { 'Cache-Control': 'no-store' } };

export async function POST(request) {
  try {
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) throw new HttpError(401, 'Нэвтэрнэ үү');
    const body = await request.json().catch(() => ({}));
    const { data } = await db().auth.getUser(token);
    const user = data?.user;
    if (!user) throw new HttpError(401, 'Нэвтрэлтийн хугацаа дууссан');

    const now = Date.now();
    if (promoActive(now)) return Response.json({ until: PROMO_ENDS, global: true }, noStore);

    const meta = user.app_metadata || {};
    let until = Number(meta.offer_until) || 0;
    // Орж ирэх бүрд дахин бүтэн хугацаагаар сунгана
    if (body.start === true) {
      until = now + OFFER_HOURS * 3600 * 1000;
      const { error } = await db().auth.admin.updateUserById(user.id, {
        app_metadata: { ...meta, offer_until: until },
      });
      if (error) throw new HttpError(500, error.message);
    }
    return Response.json({ until: until > now ? until : 0, global: false }, noStore);
  } catch (err) {
    return errorResponse(err);
  }
}
