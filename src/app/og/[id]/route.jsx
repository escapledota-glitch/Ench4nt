import { ImageResponse } from 'next/og';

import { fetchSeriesMeta } from 'src/sections/drama/drama-server';

// ----------------------------------------------------------------------
// Кино бүрийн Facebook / Messenger preview зураг (1200×630) — /og/<id>/ :
// бүдэг постер дэвсгэр + голд нь тод постер. Бичиггүй (гарчиг нь preview-д тусдаа гарна).
// ----------------------------------------------------------------------

const size = { width: 1200, height: 630, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } };
export const runtime = 'nodejs';

const isHttp = (u) => /^https?:\/\//i.test(u || '');

export async function GET(_request, { params }) {
  const { id } = await params;
  const s = await fetchSeriesMeta(id);
  const poster = isHttp(s?.poster) ? s.poster : null;

  // Постергүй бол сайтын ерөнхий зураг
  if (!poster) {
    return new ImageResponse(
      (
        // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
        <img src="https://444ulaanbaatar.com/kino/og.jpg" width={1200} height={630} />
      ),
      size
    );
  }

  const pw = 470; // постерын өргөн (3:4 → 627 өндөр)
  return new ImageResponse(
    (
      <div style={{ width: 1200, height: 630, display: 'flex', position: 'relative', background: '#0b0a09' }}>
        {/* Дэвсгэр: постерыг томруулж, бараан болгоно */}
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        <img
          src={poster}
          width={1200}
          height={1600}
          style={{ position: 'absolute', left: 0, top: -485, width: 1200, height: 1600, objectFit: 'cover', opacity: 0.32 }}
        />
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: 1200,
            height: 630,
            display: 'flex',
            background: 'linear-gradient(90deg, rgba(11,10,9,0.92) 0%, rgba(11,10,9,0.35) 50%, rgba(11,10,9,0.92) 100%)',
          }}
        />
        {/* Голын тод постер */}
        <div
          style={{
            position: 'absolute',
            left: (1200 - pw) / 2,
            top: 22,
            width: pw,
            height: 586,
            display: 'flex',
            borderRadius: 18,
            overflow: 'hidden',
            border: '2px solid rgba(227,192,122,0.75)',
            boxShadow: '0 20px 60px rgba(0,0,0,0.7)',
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={poster} width={pw} height={586} style={{ width: pw, height: 586, objectFit: 'cover' }} />
        </div>
      </div>
    ),
    size
  );
}
