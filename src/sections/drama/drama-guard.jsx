'use client';

import { useEffect } from 'react';

// ----------------------------------------------------------------------
// Энгийн хэрэглэгчийг "Inspect", эх кодыг харах, хуудсыг хадгалах, зураг/видеог
// баруун товчоор татахаас саатуулна. Анхаар: энэ нь зөвхөн саад — туршлагатай хүн
// тойрч чадна. Жинхэнэ хамгаалалт нь серверт (гарын үсэгтэй, хугацаатай видео холбоос).
// ----------------------------------------------------------------------

const blockedKey = (e) => {
  const k = (e.key || '').toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  if (k === 'f12') return true;
  // Ctrl+Shift+I / J / C (Mac: Cmd+Option+I / J / C)
  if (mod && (e.shiftKey || e.altKey) && ['i', 'j', 'c'].includes(k)) return true;
  // Ctrl+U (эх код), Ctrl+S (хадгалах)
  if (mod && !e.shiftKey && ['u', 's'].includes(k)) return true;
  return false;
};

export function DramaGuard() {
  useEffect(() => {
    const onKey = (e) => {
      if (blockedKey(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Видео, зураг дээр баруун товч / удаан дарах цэс гаргахгүй (холбоос, бичвэр дээр хэвээр)
    const onMenu = (e) => {
      const t = e.target;
      if (t?.closest?.('video, img, picture, canvas')) e.preventDefault();
    };
    const onDrag = (e) => {
      if (e.target?.closest?.('video, img')) e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('contextmenu', onMenu, true);
    document.addEventListener('dragstart', onDrag, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('contextmenu', onMenu, true);
      document.removeEventListener('dragstart', onDrag, true);
    };
  }, []);

  return null;
}
