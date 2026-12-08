import { db } from 'src/app/api/kino/admin/_lib';
import { ORDER_EXPIRE_HOURS } from 'src/lib/order-products';

// ----------------------------------------------------------------------
// Өдөр бүр (Vercel Cron, УБ-ын цагаар 03:00): 24 цагаас дээш төлөгдөөгүй захиалгыг
// "expired" болгоно. Төлөгдсөн захиалгыг ХЭЗЭЭ Ч устгахгүй, өөрчлөхгүй.
// Vercel нь "Authorization: Bearer <CRON_SECRET>" толгойтой дуудна.
// ----------------------------------------------------------------------

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return new Response('forbidden', { status: 403 });
  }
  const before = new Date(Date.now() - ORDER_EXPIRE_HOURS * 3600e3).toISOString();
  const { data, error } = await db()
    .from('kino_orders')
    .update({ status: 'expired' })
    .eq('status', 'waiting')
    .lt('created_at', before)
    .select('id');
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ expired: data.length });
}
