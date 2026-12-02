import { settle } from '../_settle';

// QPay төлбөр төлөгдмөгц энэ хаяг руу мэдэгдэнэ (GET ?id=<манай нэхэмжлэхийн id>).
// Мэдэгдэлд итгэхгүй — settle() нь QPay-ээс шууд шалгаж байж эрх олгоно.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handle(request) {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (/^[0-9a-f-]{36}$/i.test(id)) {
    try {
      await settle(id);
    } catch (err) {
      console.error('qpay callback', id, err.message);
    }
  }
  return new Response('SUCCESS', { status: 200 });
}

export const GET = handle;
export const POST = handle;
