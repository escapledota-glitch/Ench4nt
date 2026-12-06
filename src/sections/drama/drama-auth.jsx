'use client';

import { createClient } from '@supabase/supabase-js';
import { useMemo, useState, useEffect, useContext, useCallback, createContext } from 'react';

import { OFFER_HOURS, setPersonalOffer } from './drama-data';

// ----------------------------------------------------------------------
// 444 Кино — нэвтрэлт ба захиалга (Supabase)
// Түлхүүрүүд: .env.local доторх NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY
// ----------------------------------------------------------------------

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabase = url && key ? createClient(url, key) : null;

// Утсаар нэвтэрсэн хэрэглэгчийн дотоод имэйл → харагдах утасны дугаар
const PHONE_EMAIL = /^p(d{8})@phone.444ulaanbaatar.com$/;
export const phoneOf = (u) => u?.user_metadata?.phone || u?.email?.match(PHONE_EMAIL)?.[1] || '';
export const contactOf = (u) => {
  const ph = phoneOf(u);
  return ph ? `${ph.slice(0, 4)} ${ph.slice(4)}` : u?.email || '';
};

const AuthContext = createContext(null);

const ERRORS = {
  'Invalid login credentials': 'Имэйл эсвэл нууц үг буруу байна.',
  'User already registered': 'Энэ имэйлээр бүртгэл үүссэн байна. Нэвтэрнэ үү.',
  'Email not confirmed': 'Имэйлээ баталгаажуулна уу. Баталгаажуулах холбоосыг таны имэйл рүү илгээсэн.',
  'Password should be at least 6 characters': 'Нууц үг хамгийн багадаа 6 тэмдэгттэй байх ёстой.',
  'Unable to validate email address: invalid format': 'Имэйл хаяг буруу байна.',
  'New password should be different from the old password': 'Шинэ нууц үг хуучнаасаа өөр байх ёстой.',
  'Auth session missing': 'Холбоосны хугацаа дууссан байна. Дахин илгээнэ үү.',
};

export function translateError(err) {
  if (!err) return '';
  const msg = err.message ?? String(err);
  const hit = Object.keys(ERRORS).find((k) => msg.includes(k));
  if (hit) return ERRORS[hit];
  if (/provider is not enabled|Unsupported provider/i.test(msg))
    return 'Энэ нэвтрэх арга одоогоор идэвхжээгүй байна.';
  if (/rate limit/i.test(msg)) return 'Хэт олон оролдлого хийлээ. Түр хүлээгээд дахин оролдоно уу.';
  if (/fetch/i.test(msg)) return 'Сервертэй холбогдож чадсангүй. Интернэтээ шалгана уу.';
  return msg;
}

// ----------------------------------------------------------------------

export function DramaAuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [subscription, setSubscription] = useState(null);
  const [loading, setLoading] = useState(!!supabase);

  // Худалдаж авсан киноны id-ууд
  const [owned, setOwned] = useState([]);

  // Сарын багцын хямдрал (сайтад орох бүрд 3 цаг болж сунгагдана) — дуусах мөч, ms
  // Зочин: хөтөч дээр; нэвтэрсэн: серверт (төлбөрийн үнэ үүгээр тооцогдоно)
  const [offerUntil, setOfferUntil] = useState(0);
  const syncOffer = useCallback(async (session, start) => {
    if (!session?.access_token) {
      const until = Date.now() + OFFER_HOURS * 3600 * 1000;
      setPersonalOffer(until);
      setOfferUntil(until);
      return;
    }
    try {
      const res = await fetch('/api/kino/offer/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ start }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        setPersonalOffer(body.until || 0);
        setOfferUntil(body.until || 0);
      }
    } catch {
      // сүлжээний алдаа — хямдралгүй үнэ харагдана
    }
  }, []);

  const loadSubscription = useCallback(async (u) => {
    if (!supabase || !u) {
      setSubscription(null);
      setOwned([]);
      return;
    }
    const [subRes, buyRes] = await Promise.all([
      supabase.from('subscriptions').select('*').eq('user_id', u.id).maybeSingle(),
      supabase.from('purchases').select('series_id'),
    ]);
    // Сүлжээний түр алдаа гарвал одоогийн төлөвийг хэвээр үлдээнэ
    // (үгүй бол үзэж байх үед багц "алга" болж видео/хадмал дахин ачаалагдана)
    if (!subRes.error) {
      const data = subRes.data ?? null;
      setSubscription((prev) => (JSON.stringify(prev) === JSON.stringify(data) ? prev : data));
    }
    if (!buyRes.error) {
      const ids = (buyRes.data ?? []).map((r) => r.series_id).sort();
      setOwned((prev) => (prev.join() === ids.join() ? prev : ids));
    }
  }, []);

  // Киног худалдаж авах (одоогоор туршилтын төлбөр)
  const buySeries = useCallback(
    async (seriesId) => {
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/kino/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}` },
        body: JSON.stringify({ seriesId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Худалдан авалт амжилтгүй');
      await loadSubscription(data.session?.user);
      return body;
    },
    [loadSubscription]
  );

  // Төлбөр төлсний дараа багц/худалдан авалтыг дахин уншина
  const refreshAccess = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await loadSubscription(data.session?.user);
  }, [loadSubscription]);

  useEffect(() => {
    if (!supabase) return undefined;

    supabase.auth.getSession().then(async ({ data }) => {
      const u = data.session?.user ?? null;
      setUser(u);
      await loadSubscription(u);
      setLoading(false);
      // Орж ирэх бүрд хямдрал 3 цаг болж сунгагдана
      syncOffer(data.session, true);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      const u = session?.user ?? null;
      // Цаг тутмын токен шинэчлэлт (TOKEN_REFRESHED) — ижил хэрэглэгч бол юу ч өөрчлөхгүй
      setUser((prev) => (event !== 'USER_UPDATED' && prev && u && prev.id === u.id ? prev : u));
      // Supabase-ийн callback дотор шууд await хийхгүй
      setTimeout(() => loadSubscription(u), 0);
      // Нэвтэрмэгц 24 цагийн хувийн хямдрал (хүчинтэй нь байвал түүнийгээ)
      if (event === 'SIGNED_IN') setTimeout(() => syncOffer(session, true), 0);
      if (event === 'SIGNED_OUT') setTimeout(() => syncOffer(null, true), 0);
    });

    return () => listener.subscription.unsubscribe();
  }, [loadSubscription, syncOffer]);

  const signIn = useCallback(async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const signUp = useCallback(async (name, email, password) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: name } },
    });
    if (error) throw error;
    // Имэйл баталгаажуулалт асаалттай бол session ирэхгүй
    return { needsConfirm: !data.session };
  }, []);

  // Google / Facebook. Нэвтэрсний дараа `next` хуудас руу буцаж ирнэ.
  const signInWithProvider = useCallback(async (provider, next = '/drama/my') => {
    const redirectTo = `${window.location.origin}/drama/login/?next=${encodeURIComponent(next)}`;
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo } });
    if (error) throw error;
  }, []);

  // Утсаар баталгаажсаны дараа серверээс ирсэн нэг удаагийн токеноор нэвтэрнэ
  const signInWithPhoneToken = useCallback(async (tokenHash) => {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'email' });
    if (error) throw error;
  }, []);

  // Нууц үг сэргээх холбоос имэйлээр илгээнэ
  const resetPassword = useCallback(async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/drama/reset/`,
    });
    if (error) throw error;
  }, []);

  const updatePassword = useCallback(async (password) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSubscription(null);
    setOwned([]);
  }, []);

  const startTestSubscription = useCallback(async (plan) => {
    const { data, error } = await supabase.rpc('start_test_subscription', { p_plan: plan });
    if (error) throw error;
    setSubscription(data);
    return data;
  }, []);

  const value = useMemo(() => {
    const isSubscribed =
      !!subscription && subscription.status === 'active' && new Date(subscription.expires_at) > new Date();
    return {
      configured: !!supabase,
      loading,
      user,
      displayName: user?.user_metadata?.full_name || contactOf(user) || user?.email?.split('@')[0] || '',
      subscription,
      isSubscribed,
      offerUntil,
      owned,
      // Энэ киног үзэх эрхтэй эсэх: багцтай эсвэл худалдаж авсан
      owns: (seriesId) => owned.includes(seriesId),
      canWatch: (seriesId) => isSubscribed || owned.includes(seriesId),
      buySeries,
      refreshAccess,
      signIn,
      signUp,
      signInWithProvider,
      signInWithPhoneToken,
      resetPassword,
      updatePassword,
      signOut,
      startTestSubscription,
    };
  }, [loading, user, subscription, offerUntil, owned, buySeries, refreshAccess, signIn, signUp, signInWithProvider, signInWithPhoneToken, resetPassword, updatePassword, signOut, startTestSubscription]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useDramaAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useDramaAuth must be used inside DramaAuthProvider');
  return ctx;
}

// Нэвтэрсэн хэрэглэгч админ эсэх (null = шалгаж байна)
export function useIsAdmin() {
  const { user, loading } = useDramaAuth();
  const [isAdmin, setIsAdmin] = useState(null);

  useEffect(() => {
    if (loading) return;
    if (!supabase || !user) {
      setIsAdmin(false);
      return;
    }
    setIsAdmin(null);
    supabase.rpc('is_admin').then(({ data }) => setIsAdmin(!!data));
  }, [user, loading]);

  return isAdmin;
}

export function formatDate(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}
