import { db } from 'src/app/api/kino/admin/_lib';

// ----------------------------------------------------------------------
// Ботын яриа: (группын chat_id, хэрэглэгчийн id) бүрээр аль алхам дээр байгааг хадгална.
// Группт хэд хэдэн хүн зэрэг ажиллаж болно. 30 минут хөдөлгөөнгүй бол мартана.
// ----------------------------------------------------------------------

const TTL_MS = 30 * 60 * 1000;

export async function getSession(chatId, userId) {
  const { data } = await db()
    .from('bot_sessions')
    .select('state, updated_at')
    .eq('chat_id', chatId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!data) return {};
  if (Date.now() - new Date(data.updated_at).getTime() > TTL_MS) return {};
  return data.state || {};
}

export async function setSession(chatId, userId, state) {
  const { error } = await db()
    .from('bot_sessions')
    .upsert({ chat_id: chatId, user_id: userId, state, updated_at: new Date().toISOString() });
  if (error) {
    throw new Error(
      /bot_sessions/.test(error.message) ? 'bot_sessions хүснэгт алга — supabase/bot-v2.sql-ийг ажиллуулна уу' : error.message
    );
  }
}

export const clearSession = (chatId, userId) => setSession(chatId, userId, {});
