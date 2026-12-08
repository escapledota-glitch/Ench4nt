import { db, HttpError, errorResponse } from 'src/app/api/kino/admin/_lib';

// ----------------------------------------------------------------------
// Claim холбоос: POST { code } + Authorization: Bearer <хэрэглэгчийн токен>
// Эрхийг нэвтэрсэн данс руу хадгалсны ДАРАА л "ашигласан" болгоно (claim_order — нэг транзакц).
// → { result: 'ok', redirect } | { result: 'used' | 'expired' | 'not_paid' | 'not_found' }
// ----------------------------------------------------------------------

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request) {
  try {
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) throw new HttpError(401, 'Нэвтэрнэ үү');
    const { data: auth } = await db().auth.getUser(token);
    const user = auth?.user;
    if (!user) throw new HttpError(401, 'Нэвтрэлтийн хугацаа дууссан. Дахин нэвтэрнэ үү.');

    const { code } = await request.json().catch(() => ({}));
    const clean = String(code || '').toUpperCase();
    if (!/^[0-9A-Z]{12}$/.test(clean)) return Response.json({ result: 'not_found' });

    const { data, error } = await db().rpc('claim_order', { p_code: clean, p_user: user.id });
    if (error) throw new HttpError(500, error.message);

    if (data?.result === 'ok') {
      const redirect = data.kind === 'movie' ? `/drama/${data.item}/1` : '/drama/browse';
      return Response.json({ ...data, redirect }, { headers: { 'Cache-Control': 'no-store' } });
    }
    return Response.json({ result: data?.result || 'not_found' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
