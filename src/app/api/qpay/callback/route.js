import { settleOrder } from 'src/lib/orders';

// ----------------------------------------------------------------------
// QPay → Messenger захиалгын төлбөрийн мэдэгдэл (?order=<код>).
// Мэдэгдэлд итгэхгүй: settleOrder() QPay-ийн payment/check-ээр ШУУД шалгаж байж
// "paid" болгоно, claim холбоос үүсгээд Telegram-д мэдэгдэнэ.
// ----------------------------------------------------------------------

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(request) {
  const id = String(new URL(request.url).searchParams.get('order') || '').toUpperCase();
  if (/^[0-9A-Z]{8}$/.test(id)) {
    try {
      await settleOrder(id);
    } catch (err) {
      console.error('qpay order callback', id, err.message);
    }
  }
  return new Response('SUCCESS', { status: 200 });
}

export const GET = handle;
export const POST = handle;
