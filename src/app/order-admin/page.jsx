'use client';

import { useState, useEffect } from 'react';

// ----------------------------------------------------------------------
// Захиалгын засварын жижиг хуудас (ADMIN_KEY-ээр). Зөвхөн засахад:
// хайх, QPay дахин шалгах, claim холбоос шинэчлэх, өөр данс руу шилжүүлэх.
// ----------------------------------------------------------------------

const KEY = 'kino444-order-admin';
const STATUS = { waiting: '⏳ хүлээгдэж буй', paid: '✅ төлөгдсөн', claimed: '☑️ ашигласан', expired: '⌛ хугацаа дууссан' };
const mnt = (n) => `₮${Number(n || 0).toLocaleString('en-US')}`;
const when = (t) => (t ? new Date(t).toLocaleString('mn-MN', { timeZone: 'Asia/Ulaanbaatar' }) : '');

const s = {
  page: { maxWidth: 900, margin: '0 auto', padding: 16, fontFamily: 'system-ui, sans-serif', color: '#eee', background: '#111', minHeight: '100vh' },
  input: { padding: '10px 12px', borderRadius: 8, border: '1px solid #444', background: '#1b1b1b', color: '#eee', fontSize: 15 },
  btn: { padding: '10px 14px', borderRadius: 8, border: 0, background: '#d4af6a', color: '#1b1408', fontWeight: 700, cursor: 'pointer' },
  small: { padding: '6px 10px', borderRadius: 6, border: '1px solid #555', background: '#222', color: '#eee', cursor: 'pointer', fontSize: 13 },
  card: { border: '1px solid #333', borderRadius: 10, padding: 12, marginTop: 10, background: '#181818' },
};

export default function OrderAdminPage() {
  const [key, setKey] = useState('');
  const [authed, setAuthed] = useState(false);
  const [q, setQ] = useState('');
  const [orders, setOrders] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const k = sessionStorage.getItem(KEY);
    if (k) {
      setKey(k);
      setAuthed(true);
    }
  }, []);

  const api = async (body) => {
    setBusy(true);
    setMsg('');
    try {
      const res = await fetch('/api/order-admin/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        sessionStorage.removeItem(KEY);
        setAuthed(false);
      }
      if (!res.ok) throw new Error(json.error || 'Алдаа');
      return json;
    } catch (err) {
      setMsg(`⚠️ ${err.message}`);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const search = async (e) => {
    e?.preventDefault();
    const r = await api({ action: 'search', q });
    if (r) {
      setOrders(r.orders);
      if (!authed) {
        sessionStorage.setItem(KEY, key);
        setAuthed(true);
      }
    }
  };

  const act = async (action, o, extra = {}) => {
    const r = await api({ action, id: o.id, ...extra });
    if (r) {
      setMsg(action === 'move' ? '✅ Шилжүүллээ' : action === 'regenerate' ? '✅ Шинэ холбоос үүслээ' : '✅ Шалгалаа');
      const again = await api({ action: 'search', q });
      if (again) setOrders(again.orders);
    }
  };

  if (!authed) {
    return (
      <div style={s.page}>
        <h2>Захиалгын админ</h2>
        <form onSubmit={search} style={{ display: 'flex', gap: 8 }}>
          <input type="password" placeholder="ADMIN_KEY" value={key} onChange={(e) => setKey(e.target.value)} style={{ ...s.input, flex: 1 }} />
          <button type="submit" style={s.btn} disabled={busy || !key}>
            Нэвтрэх
          </button>
        </form>
        {msg && <p>{msg}</p>}
      </div>
    );
  }

  return (
    <div style={s.page}>
      <h2 style={{ marginTop: 0 }}>Захиалгын админ</h2>
      <form onSubmit={search} style={{ display: 'flex', gap: 8 }}>
        <input
          placeholder="Захиалгын код, claim код, утас эсвэл нэр (хоосон = сүүлийн 50)"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ ...s.input, flex: 1 }}
        />
        <button type="submit" style={s.btn} disabled={busy}>
          Хайх
        </button>
      </form>
      {msg && <p>{msg}</p>}

      {orders.map((o) => (
        <div key={o.id} style={s.card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <b>
              {o.id} · {o.note || 'нэргүй'}
            </b>
            <span>{STATUS[o.status] || o.status}</span>
          </div>
          <div style={{ color: '#aaa', fontSize: 14, marginTop: 4 }}>
            {o.product} · {mnt(o.amount)} · {o.payment_method} · {when(o.created_at)}
            {o.claimed_by ? ` · данс: ${o.claimed_by}` : ''}
          </div>
          {o.customer_text && o.status === 'paid' && (
            <div style={{ marginTop: 8, padding: 8, background: '#222', borderRadius: 6, fontSize: 14, wordBreak: 'break-all' }}>
              {o.customer_text}{' '}
              <button type="button" style={s.small} onClick={() => navigator.clipboard?.writeText(o.customer_text)}>
                Хуулах
              </button>
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            {['waiting', 'expired'].includes(o.status) && o.payment_method === 'qpay' && (
              <button type="button" style={s.small} disabled={busy} onClick={() => act('check', o)}>
                QPay дахин шалгах
              </button>
            )}
            {o.status === 'paid' && (
              <button
                type="button"
                style={s.small}
                disabled={busy}
                onClick={() => window.confirm('Хуучин холбоос ажиллахаа болино. Үргэлжлүүлэх үү?') && act('regenerate', o)}
              >
                Шинэ claim холбоос
              </button>
            )}
            {['paid', 'claimed'].includes(o.status) && (
              <button
                type="button"
                style={s.small}
                disabled={busy}
                onClick={() => {
                  const phone = window.prompt('Аль утасны дугаартай данс руу шилжүүлэх вэ? (тэр хүн нэг удаа нэвтэрсэн байх ёстой)');
                  if (phone) act('move', o, { phone });
                }}
              >
                Өөр данс руу шилжүүлэх
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
