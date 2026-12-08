'use client';

import { useRef, useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';

import Box from '@mui/material/Box';

import { C, FONT } from '../drama-ui';
import { supabase, useDramaAuth } from '../drama-auth';

// ----------------------------------------------------------------------
// Messenger-ээр илгээсэн claim холбоос: /claim/<код> → энд.
// Нэвтрээгүй бол утсаар нэвтрүүлээд буцааж авчирна → эрхийг дансанд хадгална → кино руу.
// ----------------------------------------------------------------------

const MESSAGES = {
  used: 'Энэ холбоос ашиглагдсан байна. Худалдан авсан утасны дугаараараа нэвтэрнэ үү.',
  expired: 'Энэ холбоосны хугацаа дууссан байна. Messenger-ээр бидэнтэй холбогдоно уу.',
  not_paid: 'Төлбөр хараахан баталгаажаагүй байна. Түр хүлээгээд дахин нээнэ үү.',
  not_found: 'Холбоос буруу байна. Messenger-ээр ирсэн холбоосоо бүтнээр нь нээнэ үү.',
};

export function DramaClaimView({ code }) {
  const router = useRouter();
  const { user, loading, refreshAccess, signOut } = useDramaAuth();
  const [state, setState] = useState({ status: 'working', message: '' });
  const started = useRef(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (loading || started.current) return;
    const here = `/drama/claim/${code}`;
    if (!user) {
      router.replace(`/drama/login?next=${encodeURIComponent(here)}`);
      return;
    }
    started.current = true;
    setState({ status: 'working', message: '' });
    (async () => {
      let body = null;
      // Сүлжээ түр тасарвал 3 хүртэл удаа дахин оролдоно (давхар дуудахад аюулгүй — ижил данс бол "ok")
      for (let i = 0; i < 3 && !body; i += 1) {
        try {
          const { data } = await supabase.auth.getSession();
          const res = await fetch('/api/claim/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
            body: JSON.stringify({ code }),
          });
          body = await res.json().catch(() => ({ error: `Серверийн алдаа (${res.status})` }));
        } catch {
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
      if (!body) {
        started.current = false;
        setState({ status: 'error', result: 'network', message: 'Интернэт холболтоо шалгаад дахин оролдоно уу.' });
        return;
      }
      if (body.result === 'ok') {
        setState({ status: 'ok', message: 'Амжилттай! Таны дансанд нэмэгдлээ 🎬' });
        // Эрх аль хэдийн хадгалагдсан — эндээс гарах алдаа хэрэглэгчид нөлөөлөхгүй
        try {
          await refreshAccess?.();
        } catch {
          // ignore
        }
        router.replace(body.redirect || '/drama');
        return;
      }
      setState({ status: 'error', result: body.result, message: MESSAGES[body.result] || body.error || MESSAGES.not_found });
    })();
  }, [loading, user, code, router, refreshAccess, attempt]);

  const switchAccount = async () => {
    await signOut?.();
    router.replace(`/drama/login?next=${encodeURIComponent(`/drama/claim/${code}`)}`);
  };

  const btn = {
    display: 'block',
    width: 1,
    py: 1.5,
    mt: 1.5,
    border: 0,
    borderRadius: 2,
    fontFamily: FONT,
    fontSize: 15,
    fontWeight: 700,
    cursor: 'pointer',
    textAlign: 'center',
    textDecoration: 'none',
  };

  return (
    <Box sx={{ minHeight: '80vh', display: 'grid', placeItems: 'center', px: 2.5, fontFamily: FONT, color: C.text }}>
      <Box sx={{ width: 1, maxWidth: 380, textAlign: 'center', p: 3, borderRadius: 3, bgcolor: C.surface, border: `1px solid ${C.line}` }}>
        <Box sx={{ fontSize: 40, mb: 1 }}>{state.status === 'error' ? '⚠️' : '🎬'}</Box>
        <Box sx={{ fontSize: 17, fontWeight: 700, lineHeight: 1.45 }}>
          {state.status === 'working' ? 'Таны худалдан авалтыг дансанд нэмж байна…' : state.message}
        </Box>
        {state.status === 'working' && (
          <Box sx={{ mt: 2.5, height: 3, borderRadius: 2, overflow: 'hidden', bgcolor: C.line }}>
            <Box
              sx={{
                width: '40%',
                height: 1,
                background: C.grad,
                animation: 'claimBar 1.1s ease-in-out infinite',
                '@keyframes claimBar': { from: { transform: 'translateX(-100%)' }, to: { transform: 'translateX(250%)' } },
              }}
            />
          </Box>
        )}
        {state.status === 'error' && state.result === 'network' && (
          <Box component="button" onClick={() => setAttempt((a) => a + 1)} sx={{ ...btn, background: C.grad, color: C.ink }}>
            Дахин оролдох
          </Box>
        )}
        {state.status === 'error' && state.result === 'used' && (
          <Box component="button" onClick={switchAccount} sx={{ ...btn, background: C.grad, color: C.ink }}>
            Өөр дугаараар нэвтрэх
          </Box>
        )}
        {state.status === 'error' && (
          <Box component="a" href="/drama" sx={{ ...btn, bgcolor: 'rgba(255,255,255,0.08)', color: C.text }}>
            Нүүр хуудас
          </Box>
        )}
      </Box>
    </Box>
  );
}
