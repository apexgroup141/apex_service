// Telegram buttons for the Apex Estimates app. The bot token lives only here, on the website:
// the app never has it and asks through the private channel (crm-feed.js) to send or edit messages.
// Button presses go from Telegram straight to the app's webhook, which asks here whether the
// request really came from Telegram (checkWebhook) and which group is the allowed one.

export const APP_URL = "https://app.apexgroupwa.com";
export const WEBHOOK_URL = `${APP_URL}/api/public/telegram/webhook`;
const TIMEOUT_MS = 8000;

// Must match mainKeyboard() for a new request in apex-estimates/worker/telegram.js. "s53" = website lead 53.
export const newLeadKeyboard = (leadId) => {
  const ref = `s${leadId}`;
  const act = (text, action) => ({ text, callback_data: `${ref}:${action}` });
  return {
    inline_keyboard: [
      [act("🙋 Взять в работу", "w"), act("✅ Связались", "c")],
      [act("📵 Не ответил", "n"), act("⭐ Квалифицирована", "q")],
      [act("📅 Назначить визит", "v"), { text: "📝 Создать смету", url: `${APP_URL}/?estimate=${ref}` }],
      [act("👤 Ответственный", "o"), { text: "Открыть в CRM", url: `${APP_URL}/?lead=${ref}` }],
      [act("❌ Отказ", "x"), act("🚫 Спам", "j")]
    ]
  };
};

/** One Bot API call. Never throws and never puts the token in an error. */
export const telegramCall = async (env, method, params = {}) => {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return { ok: false, description: "Telegram environment variables are missing" };
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const data = await response.json().catch(() => ({}));
    return data.ok
      ? { ok: true, result: data.result }
      : { ok: false, error_code: data.error_code || response.status, description: String(data.description || `Telegram answered ${response.status}`).slice(0, 300) };
  } catch (error) {
    return { ok: false, description: error?.name === "TimeoutError" ? "Telegram request timed out" : "Telegram is unavailable" };
  }
};

/** Are the buttons switched on? Any doubt (no table yet, database error) means no buttons. */
export const buttonsOn = async (env) => {
  try {
    return (await env.DB.prepare("SELECT value FROM telegram_state WHERE key = 'buttons'").first())?.value === "on";
  } catch {
    return false;
  }
};
const setButtons = (env, on) => env.DB.prepare(
  "INSERT INTO telegram_state (key, value, updated_at) VALUES ('buttons', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
).bind(on ? "on" : "off", new Date().toISOString()).run();

/** Remembers which message shows the request. Best effort: the notification itself is already delivered. */
export const saveMessageId = async (env, leadId, messageId) => {
  if (!leadId || !messageId) return;
  try {
    await env.DB.prepare("UPDATE leads SET tg_message_id = ? WHERE id = ?").bind(messageId, leadId).run();
  } catch (error) {
    console.error("Could not save the Telegram message id", String(error?.message || error));
  }
};

// The webhook secret is derived from the bot token, so there is no second secret to keep or paste.
const webhookSecret = async (env) => {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(env.TELEGRAM_BOT_TOKEN), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode("apex-crm-webhook-v1"));
  return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const sameText = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

// What the app may ask for. "group" as chat_id means the owner's request group.
const APP_METHODS = new Set(["sendMessage", "editMessageReplyMarkup", "answerCallbackQuery"]);
const appCall = async (env, body) => {
  if (!APP_METHODS.has(body?.method)) return { ok: false, description: "Method not allowed" };
  const params = { ...(body.params || {}) };
  if (params.chat_id === "group") params.chat_id = env.TELEGRAM_CHAT_ID;
  return telegramCall(env, body.method, params);
};

const checkWebhook = async (env, body) => {
  if (!env.TELEGRAM_BOT_TOKEN || typeof body?.secret !== "string") return { ok: false };
  if (!sameText(body.secret, await webhookSecret(env))) return { ok: false };
  return { ok: true, group_id: String(env.TELEGRAM_CHAT_ID || "") };
};

const status = async (env) => {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return { configured: false };
  const [me, hook, buttons] = await Promise.all([telegramCall(env, "getMe"), telegramCall(env, "getWebhookInfo"), buttonsOn(env)]);
  return {
    configured: true,
    bot: me.result?.username || null,
    connected: hook.result?.url === WEBHOOK_URL,
    other_webhook: Boolean(hook.result?.url && hook.result.url !== WEBHOOK_URL),
    pending: hook.result?.pending_update_count || 0,
    last_error: hook.result?.last_error_message || null,
    last_error_at: hook.result?.last_error_date ? new Date(hook.result.last_error_date * 1000).toISOString() : null,
    buttons,
    error: me.ok && hook.ok ? null : me.description || hook.description
  };
};

// On: Telegram starts sending button presses to the app, then new notifications get buttons.
// Off: the other way round. Notifications themselves are sent either way.
const setup = async (env, body) => {
  if (body?.on) {
    const hook = await telegramCall(env, "getWebhookInfo");
    if (!hook.ok) return { ok: false, description: hook.description };
    if (hook.result?.url && hook.result.url !== WEBHOOK_URL) return { ok: false, description: "The bot is already connected to another service" };
    const set = await telegramCall(env, "setWebhook", {
      url: WEBHOOK_URL,
      secret_token: await webhookSecret(env),
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: true,
      max_connections: 10
    });
    if (!set.ok) return set;
    await setButtons(env, true);
    return { ok: true };
  }
  await setButtons(env, false);
  const hook = await telegramCall(env, "getWebhookInfo");
  if (hook.result?.url !== WEBHOOK_URL) return hook.ok ? { ok: true } : hook;
  const off = await telegramCall(env, "deleteWebhook");
  return off.ok ? { ok: true } : off;
};

/** Private channel routes: POST /telegram/call, /telegram/check, /telegram/setup, GET /telegram/status. Null for others. */
export const handleTelegramFeed = async (request, env, url) => {
  if (!url.pathname.startsWith("/telegram/")) return null;
  if (request.method === "GET" && url.pathname === "/telegram/status") return status(env);
  if (request.method !== "POST") return null;
  let body;
  try { body = await request.json(); } catch { return { ok: false, description: "Invalid request" }; }
  if (url.pathname === "/telegram/call") return appCall(env, body);
  if (url.pathname === "/telegram/check") return checkWebhook(env, body);
  if (url.pathname === "/telegram/setup") return setup(env, body);
  return null;
};
