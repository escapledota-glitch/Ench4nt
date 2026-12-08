import { DramaClaimView } from 'src/sections/drama/view/drama-claim-view';

// ----------------------------------------------------------------------

export const metadata = { title: 'Худалдан авалт — 444 Кино', robots: { index: false } };

export default async function Page({ params }) {
  const { code } = await params;
  return <DramaClaimView code={String(code || '').toUpperCase()} />;
}
