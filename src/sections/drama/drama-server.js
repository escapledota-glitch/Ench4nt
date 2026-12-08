import { SERIES, getSeries } from './drama-data';

// ----------------------------------------------------------------------
// Сервер талд (хуудасны гарчиг, Facebook-ийн preview) цувралын мэдээлэл авах.
// Supabase холбоогүй эсвэл олдохгүй бол жишээ өгөгдлөөс хайна.
// ----------------------------------------------------------------------

export async function fetchSeriesMeta(id) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (url && key) {
    try {
      const res = await fetch(
        `${url}/rest/v1/series?id=eq.${encodeURIComponent(id)}&select=id,title,description,poster,backdrop,episodes`,
        { headers: { apikey: key, Authorization: `Bearer ${key}` }, next: { revalidate: 300 } }
      );
      if (res.ok) {
        const [row] = await res.json();
        if (row) return row;
      }
    } catch {
      // сүлжээний алдаа — доорх жишээ өгөгдөл рүү
    }
  }
  return getSeries(id, SERIES);
}

export function seriesMetadata(series, suffix = '') {
  if (!series) return { title: '444 Кино' };
  const title = `${series.title}${suffix} — 444 Кино`;
  const description = series.description || 'Бүтэн цувралыг 444 Кино дээр үзээрэй.';
  // Зураг: /og/<id>/ — постероос хийсэн 1200×630 (төгсгөлийн "/" — redirect-гүй)
  const image = { url: `/og/${encodeURIComponent(series.id)}/`, width: 1200, height: 630, alt: series.title, type: 'image/png' };
  return {
    title,
    description,
    openGraph: { title, description, type: 'video.tv_show', siteName: '444 Кино', locale: 'mn_MN', images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  };
}
