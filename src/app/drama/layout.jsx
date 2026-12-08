import { DramaLayout } from 'src/sections/drama/drama-layout';
import { SPLASH_GO_SCRIPT } from 'src/sections/drama/drama-splash-script';

// ----------------------------------------------------------------------

export const viewport = { themeColor: '#0b0a09', viewportFit: 'cover' };

export const metadata = {
  title: '444 Кино',
  description: 'Хамгийн сонирхолтой богино цуврал кино утсаараа хаанаас ч, хэзээ ч үзээрэй.',
  applicationName: '444 Кино',
  manifest: '/kino/manifest.webmanifest',
  icons: {
    icon: [{ url: '/kino/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/kino/apple-touch-icon.png', sizes: '180x180' }],
  },
  appleWebApp: { capable: true, title: '444 Кино', statusBarStyle: 'black-translucent' },
  // Facebook / Messenger-ийн холбоосны preview: том, тод зураг (1200×630)
  metadataBase: new URL('https://444ulaanbaatar.com'),
  openGraph: {
    type: 'website',
    siteName: '444 Кино',
    locale: 'mn_MN',
    url: '/drama/',
    title: '444 Кино — Богино цуврал, кино онлайн',
    description: 'Хамгийн сонирхолтой богино цуврал кино утсаараа хаанаас ч, хэзээ ч үзээрэй.',
    images: [{ url: '/kino/og.jpg', width: 1200, height: 630, alt: '444 Кино', type: 'image/jpeg' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: '444 Кино — Богино цуврал, кино онлайн',
    description: 'Хамгийн сонирхолтой богино цуврал кино утсаараа хаанаас ч, хэзээ ч үзээрэй.',
    images: ['/kino/og.jpg'],
  },
};

export default function Layout({ children }) {
  return (
    <>
      {/* Интро зургийг хамгийн түрүүнд татна */}
      <link rel="preload" as="image" href="/kino/splash.webp" type="image/webp" fetchPriority="high" />
      <link rel="preload" as="image" href="/kino/fog-r.webp" type="image/webp" />
      {/* Интрог энэ удаад үзсэн бол зурахаас өмнө нууна */}
      <script
        dangerouslySetInnerHTML={{
          __html:
            "try{if(sessionStorage.getItem('kino444-intro')==='1'){var s=document.createElement('style');s.id='kino-splash-hide';s.textContent='#kino-splash{display:none!important}';document.head.appendChild(s)}}catch(e){}",
        }}
      />
      <DramaLayout>{children}</DramaLayout>
      {/* Интро зураг ачаалагдмагц үүл нээгдэж эхэлнэ */}
      <script dangerouslySetInnerHTML={{ __html: SPLASH_GO_SCRIPT }} />
    </>
  );
}
