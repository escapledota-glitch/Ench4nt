import { db } from 'src/app/api/kino/admin/_lib';
import { MOVIE_PRICE, PLAN_PRODUCTS } from 'src/lib/order-products';

// ----------------------------------------------------------------------
// Ботод сонгох бүтээгдэхүүн: багцууд (order-products.js) + сайтын кинонууд.
// Сайтын холбоосоос кино таних: 444ulaanbaatar.com/drama/<id>  (мөн /watch/<id>)
// ----------------------------------------------------------------------

export const PAGE_SIZE = 10;

export async function listMovies() {
  const { data } = await db()
    .from('series')
    .select('id, title')
    .eq('published', true)
    .order('sort', { ascending: true })
    .order('created_at', { ascending: true });
  return data || [];
}

export async function movieById(id) {
  const { data } = await db().from('series').select('id, title').eq('id', String(id).toLowerCase()).maybeSingle();
  return data || null;
}

// Мессеж дотроос сайтын киноны холбоос олно → id (эсвэл null). www, параметр, "/" аль нь ч байж болно.
const NOT_MOVIES = new Set(['claim', 'browse', 'my', 'login', 'plans', 'forgot', 'reset', 'notifications']);
export function movieIdFromText(text) {
  const m = String(text || '').match(/(?:https?:\/\/)?(?:www\.)?444ulaanbaatar\.com\/(?:drama|watch)\/([a-z0-9-]+)/i);
  if (!m) return null;
  const id = m[1].toLowerCase();
  return NOT_MOVIES.has(id) ? null : id;
}
export const looksLikeSiteLink = (text) => /444ulaanbaatar\.com\//i.test(String(text || ''));

export const priceText = (n) => `${Number(n || 0).toLocaleString('en-US')}₮`;

// Бүтээгдэхүүн сонгох товчнууд. flow: 'q' (QPay) | 'b' (банк) | 'a' (эрх удирдах: зөвхөн кино); page: кинонуудын хуудас
export async function productKeyboard(flow, page = 0) {
  const movies = await listMovies();
  const pages = Math.max(1, Math.ceil(movies.length / PAGE_SIZE));
  const p = Math.min(Math.max(0, page), pages - 1);
  const rows = (flow === 'a' ? [] : PLAN_PRODUCTS).map((pl) => [
    { text: `📅 ${pl.button || pl.name} – ${priceText(pl.price)}`, callback_data: `p:${flow}:${pl.id}` },
  ]);
  movies.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE).forEach((mv) => {
    const title = mv.title.length > 34 ? `${mv.title.slice(0, 33)}…` : mv.title;
    const label = flow === 'a' ? `🎬 ${title}` : `🎬 ${title} – ${priceText(MOVIE_PRICE)}`;
    rows.push([{ text: label, callback_data: `p:${flow}:${mv.id}`.slice(0, 64) }]);
  });
  if (pages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: '◀ Өмнөх', callback_data: `pp:${flow}:${p - 1}` });
    nav.push({ text: `${p + 1}/${pages}`, callback_data: 'noop' });
    if (p < pages - 1) nav.push({ text: 'Дараах ▶', callback_data: `pp:${flow}:${p + 1}` });
    rows.push(nav);
  }
  rows.push([{ text: '✖ Болих', callback_data: 'cancel' }]);
  return { inline_keyboard: rows };
}
