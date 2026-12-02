import { checkInvoice } from 'src/lib/qpay';

import { db, HttpError } from '../admin/_lib';

// Нэхэмжлэхийг QPay-ээс шалгаж, төлөгдсөн бол эрхийг олгоно (callback ч үүнийг дуудна)
export async function settle(id, userId = null) {
  let q = db().from('payments').select('*').eq('id', id);
  if (userId) q = q.eq('user_id', userId);
  const { data: p } = await q.maybeSingle();
  if (!p) throw new HttpError(404, 'Нэхэмжлэх олдсонгүй');
  if (p.status === 'paid') return { paid: true, kind: p.kind, item: p.item };
  if (!p.invoice_id) return { paid: false };

  const r = await checkInvoice(p.invoice_id);
  if (!r.paid || r.paidAmount < p.amount) return { paid: false };

  const { error } = await db().rpc('complete_payment', {
    p_id: p.id,
    p_qpay_payment_id: r.paymentId,
  });
  if (error) throw new HttpError(500, error.message);
  return { paid: true, kind: p.kind, item: p.item };
}
