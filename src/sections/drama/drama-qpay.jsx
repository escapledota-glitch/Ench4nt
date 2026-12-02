'use client';

import { useRef, useState, useEffect, useCallback } from 'react';

import Box from '@mui/material/Box';

import { C, Icon } from './drama-ui';
import { formatPrice } from './drama-data';
import { supabase, useDramaAuth } from './drama-auth';

// ----------------------------------------------------------------------
// QPay төлбөр: нэхэмжлэх үүсгээд утсан дээр банкны апп-ууд, компьютер дээр QR харуулна.
// 3 сек тутам (мөн банкны аппаас буцаж ирэхэд) төлөгдсөн эсэхийг шалгана.
// ----------------------------------------------------------------------

async function api(payload) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/kino/pay/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.session?.access_token}`,
    },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'Алдаа гарлаа. Дахин оролдоно уу.');
  return body;
}

// QPay тохируулсан эсэх (тохируулаагүй бол хуучин туршилтын төлбөр ажиллана)
let enabledCache = null;
export function useQPayEnabled() {
  const [enabled, setEnabled] = useState(enabledCache);
  useEffect(() => {
    if (enabledCache !== null) return;
    fetch('/api/kino/pay/')
      .then((r) => r.json())
      .then((b) => {
        enabledCache = !!b.enabled;
        setEnabled(enabledCache);
      })
      .catch(() => setEnabled(false));
  }, []);
  return enabled;
}

const isPhone = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

export function QPayCheckout({ kind, item, amount, onPaid }) {
  const { refreshAccess } = useDramaAuth();
  const [invoice, setInvoice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showQr, setShowQr] = useState(false);
  const checking = useRef(false);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const inv = await api({ action: 'create', kind, item });
      setInvoice(inv);
      setShowQr(!isPhone());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const check = useCallback(
    async (manual = false) => {
      if (!invoice || checking.current) return;
      checking.current = true;
      try {
        const r = await api({ action: 'check', id: invoice.id });
        if (r.paid) {
          await refreshAccess();
          onPaid?.();
        } else if (manual) {
          setError('Төлбөр хараахан орж ирээгүй байна. Төлсний дараа хэдэн секунд хүлээнэ үү.');
        }
      } catch (err) {
        if (manual) setError(err.message);
      } finally {
        checking.current = false;
      }
    },
    [invoice, refreshAccess, onPaid]
  );

  useEffect(() => {
    if (!invoice) return undefined;
    const t = setInterval(() => check(), 3000);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [invoice, check]);

  const errorBox = error && (
    <Box
      role="alert"
      sx={{
        mt: 1.5,
        p: 1.5,
        borderRadius: 2,
        bgcolor: 'rgba(239,68,68,0.12)',
        color: '#fca5a5',
        fontSize: 13,
        lineHeight: 1.5,
      }}
    >
      {error}
    </Box>
  );

  if (!invoice) {
    return (
      <>
        {errorBox}
        <Box
          component="button"
          onClick={create}
          disabled={busy}
          sx={{
            mt: 2.5,
            width: 1,
            height: 52,
            border: 0,
            borderRadius: 6,
            background: C.grad,
            color: C.ink,
            fontFamily: 'inherit',
            fontWeight: 800,
            fontSize: 16,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1,
            '&:disabled': { opacity: 0.6 },
          }}
        >
          {busy ? 'Нэхэмжлэх үүсгэж байна…' : `QPay-ээр ${formatPrice(amount)} төлөх`}
        </Box>
        <Box sx={{ mt: 1.2, textAlign: 'center', fontSize: 12, color: C.muted }}>
          Бүх банкны апп болон QPay хэтэвчээр төлөх боломжтой
        </Box>
      </>
    );
  }

  return (
    <Box sx={{ mt: 2 }}>
      {/* Утсан дээр: банкны апп сонгоход шууд төлбөрийн цонх нээгдэнэ */}
      {invoice.banks?.length > 0 && (
        <>
          <Box sx={{ fontSize: 13, fontWeight: 700, mb: 1 }}>Банкны аппаа сонгоно уу</Box>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: 1,
              maxHeight: 236,
              overflowY: 'auto',
              pr: 0.5,
            }}
          >
            {invoice.banks.map((b) => (
              <Box
                key={b.link}
                component="a"
                href={b.link}
                sx={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 0.5,
                  p: 0.75,
                  borderRadius: 2,
                  bgcolor: C.bg,
                  border: `1px solid ${C.line}`,
                  color: C.text,
                  textDecoration: 'none',
                  '&:active': { transform: 'scale(0.96)' },
                }}
              >
                <Box
                  component="img"
                  src={b.logo}
                  alt=""
                  loading="lazy"
                  sx={{
                    width: 40,
                    height: 40,
                    borderRadius: 1.5,
                    objectFit: 'cover',
                    bgcolor: '#fff',
                  }}
                />
                <Box
                  sx={{
                    fontSize: 9.5,
                    lineHeight: 1.2,
                    textAlign: 'center',
                    color: C.muted,
                    overflow: 'hidden',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                  }}
                >
                  {b.name}
                </Box>
              </Box>
            ))}
          </Box>
        </>
      )}

      {/* Компьютер дээр: QR кодыг утасны банкны аппаар уншуулна */}
      {invoice.qrImage &&
        (showQr ? (
          <Box sx={{ mt: 2, textAlign: 'center' }}>
            <Box sx={{ fontSize: 13, color: C.muted, mb: 1 }}>
              Эсвэл банкны аппаараа QR уншуулна уу
            </Box>
            <Box
              component="img"
              src={invoice.qrImage}
              alt="QPay QR"
              sx={{ width: 200, height: 200, borderRadius: 2, bgcolor: '#fff', p: 1 }}
            />
          </Box>
        ) : (
          <Box
            component="button"
            onClick={() => setShowQr(true)}
            sx={{
              mt: 1.5,
              width: 1,
              border: 0,
              bgcolor: 'transparent',
              color: C.accent,
              fontFamily: 'inherit',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            QR код харуулах
          </Box>
        ))}

      <Box
        sx={{
          mt: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 1,
          fontSize: 13,
          color: C.muted,
        }}
      >
        <Box
          sx={{
            width: 14,
            height: 14,
            borderRadius: '50%',
            border: `2px solid ${C.accent}`,
            borderTopColor: 'transparent',
            animation: 'qpaySpin 0.9s linear infinite',
            '@keyframes qpaySpin': { to: { transform: 'rotate(360deg)' } },
          }}
        />
        Төлбөр хүлээж байна… ({formatPrice(invoice.amount)})
      </Box>

      {errorBox}

      <Box
        component="button"
        onClick={() => check(true)}
        sx={{
          mt: 1.5,
          width: 1,
          height: 46,
          borderRadius: 6,
          border: '1px solid rgba(212,175,106,0.55)',
          bgcolor: 'rgba(212,175,106,0.08)',
          color: C.gold,
          fontFamily: 'inherit',
          fontWeight: 700,
          fontSize: 14,
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 0.75,
        }}
      >
        <Icon name="check" size={16} /> Төлсөн
      </Box>
    </Box>
  );
}
