// Quotes from other companies, attached on the estimate form for a free second opinion.
// The lead is saved first (/api/lead); the page then sends the files here with the lead's
// submission id, and they go straight to the owner's Telegram. Files are not stored.

export const MAX_QUOTE_FILES = 5;
export const MAX_QUOTE_FILE_BYTES = 10 * 1024 * 1024;
// Multipart overhead on top of the files themselves.
export const MAX_QUOTE_REQUEST_BYTES = MAX_QUOTE_FILES * MAX_QUOTE_FILE_BYTES + 256 * 1024;
// Files are accepted only shortly after their lead was saved.
export const QUOTE_UPLOAD_WINDOW_MS = 30 * 60 * 1000;
export const QUOTE_FILES_MARK = "Quote files sent to Telegram:";

const ALLOWED_EXTENSIONS = new Set(["pdf", "doc", "docx", "jpg", "jpeg", "png", "webp", "gif", "heic", "heif"]);
const TELEGRAM_FILE_TIMEOUT_MS = 30000;

const extensionOf = (name) => String(name || "").toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1] || "";

export const isAllowedQuoteFile = (file) => {
  if (!file || typeof file !== "object" || typeof file.arrayBuffer !== "function") return false;
  if (!(file.size > 0) || file.size > MAX_QUOTE_FILE_BYTES) return false;
  return ALLOWED_EXTENSIONS.has(extensionOf(file.name)) || /^image\//i.test(String(file.type || ""));
};

// A safe file name for Telegram: letters, digits, dot, dash and underscore only.
export const quoteFileName = (file, index) => {
  const extension = extensionOf(file?.name) || (/^image\//i.test(String(file?.type || "")) ? "jpg" : "bin");
  const base = String(file?.name || "").replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${base || `quote-${index + 1}`}.${extension}`;
};

// The four ventilation pages ask for plans and site photos, not a competitor's quote.
const PLAN_FILE_SERVICES = new Set(["Commercial Ventilation", "Commercial Ductwork", "Residential Ventilation", "ERV & HRV Installation"]);
export const isPlanFileService = (service) => PLAN_FILE_SERVICES.has(String(service || ""));

// Telegram captions are plain text here (no parse_mode), so nothing needs escaping.
export const quoteCaption = (lead, index, total) => [
  `${isPlanFileService(lead.service) ? "Project plans & photos" : "Quote from another company"} (${index + 1} of ${total})`,
  `Lead #${lead.id}: ${lead.name || "No name"}${lead.phone ? `, ${lead.phone}` : ""}`,
  lead.service ? `Service: ${lead.service}` : ""
].filter(Boolean).join("\n").slice(0, 1000);

export const sendTelegramDocument = async (env, file, fileName, caption) => {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    throw new Error("Telegram environment variables are missing");
  }
  const body = new FormData();
  body.append("chat_id", env.TELEGRAM_CHAT_ID);
  body.append("caption", caption);
  body.append("document", new Blob([await file.arrayBuffer()], { type: file.type || "application/octet-stream" }), fileName);
  const options = { method: "POST", body };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    options.signal = AbortSignal.timeout(TELEGRAM_FILE_TIMEOUT_MS);
  }
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendDocument`, options);
  if (!response.ok) throw new Error(`Telegram file upload failed with ${response.status}`);
};
