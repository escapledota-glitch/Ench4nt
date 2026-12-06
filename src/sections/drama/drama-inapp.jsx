'use client';

import { createPortal } from 'react-dom';
import { useState, useEffect } from 'react';

import Box from '@mui/material/Box';

import { C } from './drama-ui';
import { useDramaAuth } from './drama-auth';

// ----------------------------------------------------------------------
// Facebook / Instagram / Messenger доторх хөтөчөөр орж ирсэн, нэвтрээгүй хэрэглэгчид
// "жинхэнэ хөтөч дээр нээх" заавар харуулна (••• → Open in external browser).
// Тэнд нэвтрэлт хадгалагдахгүй, QPay → банкны апп руу шилжих нь муу ажилладаг.
// Нэг удаа нээхэд (session) нэг л удаа, интро дууссаны дараа гарна.
// ----------------------------------------------------------------------

const SEEN_KEY = 'kino444-iab';

function detect() {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent || '';
  const app = /Instagram/i.test(ua)
    ? 'Instagram'
    : /FBAN|FBAV|FB_IAB|FBIOS|FB4A|Messenger|MessengerForiOS/i.test(ua)
      ? 'Facebook'
      : /Line\//i.test(ua)
        ? 'LINE'
        : null;
  if (!app) return null;
  const ios = /iPhone|iPad|iPod/i.test(ua);
  return { app, ios, android: /Android/i.test(ua) };
}

export function InAppBrowserHint() {
  const { loading, user } = useDramaAuth();
  const [env, setEnv] = useState(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const d = detect();
    if (!d) return undefined;
    try {
      if (window.sessionStorage.getItem(SEEN_KEY) === '1') return undefined;
    } catch {
      // ignore
    }
    setEnv(d);
    // Интро (#kino-splash) алга болмогц гаргана
    const t = setInterval(() => {
      if (!document.getElementById('kino-splash')) {
        clearInterval(t);
        setTimeout(() => setOpen(true), 400);
      }
    }, 300);
    return () => clearInterval(t);
  }, []);

  const close = () => {
    setOpen(false);
    try {
      window.sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  if (!env || !open || loading || user) return null;

  const here = window.location.href;
  // Android: Chrome-оор шууд нээнэ (Chrome байхгүй бол үндсэн хөтөч)
  const chromeIntent = `intent://${here.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(here)};end`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(here);
    } catch {
      const el = document.createElement('textarea');
      el.value = here;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setCopied(true);
  };

  const menuLabel = env.ios ? 'Open in external browser' : 'Open in browser';

  return createPortal(
    <Box
      role="dialog"
      aria-modal="true"
      aria-label="Хөтөч дээр нээх"
      sx={{
        position: 'fixed',
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        zIndex: 2500,
        bgcolor: 'rgba(0,0,0,0.72)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        animation: 'iabFade 250ms ease',
        '@keyframes iabFade': { from: { opacity: 0 }, to: { opacity: 1 } },
      }}
    >
      {/* Баруун дээд булан руу заасан сум (••• тэнд байна) */}
      <Box
        aria-hidden
        sx={{
          position: 'absolute',
          top: 'calc(env(safe-area-inset-top, 0px) + 6px)',
          right: 14,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          color: C.gold,
          animation: 'iabBounce 1.1s ease-in-out infinite',
          '@keyframes iabBounce': { '0%,100%': { transform: 'translate(0,0)' }, '50%': { transform: 'translate(4px,-8px)' } },
        }}
      >
        <svg width="70" height="70" viewBox="0 0 70 70" fill="none">
          <path d="M10 62 C 22 40, 36 24, 58 10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
          <path d="M40 9 L 59 9 L 57 28" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <Box sx={{ mt: -0.5, mr: 1, px: 1.2, py: 0.5, borderRadius: 2, background: C.grad, color: C.ink, fontSize: 13, fontWeight: 800 }}>
          {env.ios ? '•••' : '⋮'} дээр дарна уу
        </Box>
      </Box>

      <Box
        sx={{
          width: 1,
          maxWidth: 460,
          bgcolor: C.surface,
          color: C.text,
          borderRadius: '24px 24px 0 0',
          border: `1px solid ${C.line}`,
          borderBottom: 0,
          px: 2.5,
          pt: 2.5,
          pb: 'calc(env(safe-area-inset-bottom, 0px) + 18px)',
          animation: 'iabUp 380ms cubic-bezier(.2,.8,.2,1)',
          '@keyframes iabUp': { from: { transform: 'translateY(40px)', opacity: 0 }, to: { transform: 'none', opacity: 1 } },
        }}
      >
        <Box sx={{ fontSize: 19, fontWeight: 900, lineHeight: 1.25 }}>Хөтөч дээр нээгээд үзээрэй</Box>
        <Box sx={{ mt: 0.75, fontSize: 13.5, color: C.muted, lineHeight: 1.5 }}>
          {env.app} дотор нэвтрэлт хадгалагдахгүй, төлбөр төлөхөд асуудал гардаг. Safari / Chrome дээр тасалдалгүй үзнэ.
        </Box>

        {/* Алхамууд */}
        <Box sx={{ mt: 2, display: 'grid', gap: 1.25 }}>
          <Step n={1}>
            Баруун дээд буланд байгаа{' '}
            <Box component="span" sx={{ display: 'inline-flex', px: 0.8, borderRadius: 1, bgcolor: 'rgba(255,255,255,0.12)', fontWeight: 900, letterSpacing: 1 }}>
              {env.ios ? '•••' : '⋮'}
            </Box>{' '}
            дээр дарна
          </Step>
          <Step n={2}>
            Гарч ирсэн цэснээс доорхыг сонгоно:
            {/* Facebook-ийн цэсний мөр шиг */}
            <Box
              sx={{
                mt: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                px: 1.5,
                py: 1.1,
                borderRadius: 2,
                bgcolor: '#f2f3f5',
                color: '#111',
                fontSize: 15,
                fontWeight: 600,
                boxShadow: `0 0 0 2px ${C.accent}`,
              }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="1.8">
                <circle cx="12" cy="12" r="9.5" />
                <path d="M2.5 12h19M12 2.5c2.8 3 2.8 16 0 19M12 2.5c-2.8 3-2.8 16 0 19" />
              </svg>
              {menuLabel}
            </Box>
          </Step>
        </Box>

        <Box sx={{ mt: 2.25, display: 'grid', gap: 1 }}>
          {env.android && (
            <Box
              component="a"
              href={chromeIntent}
              onClick={close}
              sx={{
                height: 50,
                borderRadius: 6,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: C.grad,
                color: C.ink,
                fontWeight: 800,
                fontSize: 16,
                textDecoration: 'none',
              }}
            >
              Chrome-оор нээх
            </Box>
          )}
          <Box
            component="button"
            type="button"
            onClick={copy}
            sx={{
              height: 46,
              border: `1px solid ${C.line}`,
              borderRadius: 6,
              bgcolor: C.surface2,
              color: C.text,
              fontFamily: 'inherit',
              fontWeight: 700,
              fontSize: 14.5,
              cursor: 'pointer',
            }}
          >
            {copied ? '✓ Хуулсан — Safari / Chrome-д буулгаарай' : 'Холбоос хуулах'}
          </Box>
          <Box
            component="button"
            type="button"
            onClick={close}
            sx={{ border: 0, bgcolor: 'transparent', color: C.muted, fontFamily: 'inherit', fontSize: 13, py: 1, cursor: 'pointer' }}
          >
            Энд үргэлжлүүлэх
          </Box>
        </Box>
      </Box>
    </Box>,
    document.body
  );
}

function Step({ n, children }) {
  return (
    <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'flex-start' }}>
      <Box
        sx={{
          flexShrink: 0,
          width: 26,
          height: 26,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          background: C.grad,
          color: C.ink,
          fontSize: 13,
          fontWeight: 900,
        }}
      >
        {n}
      </Box>
      <Box sx={{ flex: 1, pt: 0.3, fontSize: 14.5, lineHeight: 1.45 }}>{children}</Box>
    </Box>
  );
}
