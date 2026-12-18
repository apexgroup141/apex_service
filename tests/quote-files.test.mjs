import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import worker from "../worker.js";
import { TURNSTILE_VERIFY_URL } from "../lead-guard.js";
import { isAllowedQuoteFile, quoteFileName } from "../quote-files.js";

const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

const createD1 = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(read("migrations/0002_leads_and_call_clicks.sql"));
  db.exec(read("migrations/0003_add_email_to_leads.sql"));
  db.exec(read("migrations/0005_lead_delivery_and_attribution.sql"));
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    run: async () => {
      const result = db.prepare(sql).run(...values);
      return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
    },
    first: async () => db.prepare(sql).get(...values) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...values) })
  });
  return { db, binding: { prepare: (sql) => statement(sql) } };
};

// Records Telegram text messages and uploaded documents.
const network = async (run, { failDocuments = false } = {}) => {
  const messages = [];
  const documents = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url) === TURNSTILE_VERIFY_URL) return new Response(JSON.stringify({ success: true }), { status: 200 });
    if (String(url).endsWith("/sendDocument")) {
      if (failDocuments) return new Response("{}", { status: 500 });
      const file = options.body.get("document");
      documents.push({ name: file.name, size: file.size, caption: options.body.get("caption"), chat: options.body.get("chat_id") });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    messages.push(JSON.parse(options.body).text);
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try { await run({ messages, documents }); } finally { globalThis.fetch = originalFetch; }
};

const env = (binding) => ({ DB: binding, TELEGRAM_BOT_TOKEN: "local-test-token", TELEGRAM_CHAT_ID: "local-test-chat" });

let ip = 0;
const postLead = (environment, extra = {}) => worker.fetch(new Request("https://apexgroupwa.com/api/lead", {
  method: "POST",
  headers: { "content-type": "application/json", referer: "https://apexgroupwa.com/get-estimate?offer=second-opinion", "CF-Connecting-IP": `198.51.100.${(ip += 1)}` },
  body: JSON.stringify({
    name: "Maria Lopez", phone: "+12535550123", area: "Tacoma, WA 98404", service: "Heat pump installation",
    message: "Second opinion: I already have a quote from another company.", form_elapsed_ms: 40000, ...extra
  })
}), environment);

const postFiles = (environment, ref, files) => {
  const body = new FormData();
  if (ref) body.append("ref", ref);
  for (const file of files) body.append("files", file, file.name);
  return worker.fetch(new Request("https://apexgroupwa.com/api/lead-files", { method: "POST", body }), environment);
};

const pdf = (name = "Competitor Quote.pdf", size = 2048) => new File([new Uint8Array(size)], name, { type: "application/pdf" });

test("a second-opinion lead says a quote is attached, and the files reach Telegram once", async () => {
  const { db, binding } = createD1();
  await network(async ({ messages, documents }) => {
    const ref = "quote-lead-000000001";
    assert.equal((await postLead(env(binding), { submission_id: ref, quote_files_count: 2 })).status, 200);
    assert.match(messages[0], /<b>Quote attached:<\/b> 2 files, sent in the next messages/);

    const photo = new File([new Uint8Array(4096)], "IMG_2041.HEIC", { type: "image/heic" });
    const response = await postFiles(env(binding), ref, [pdf(), photo]);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, sent: 2 });
    assert.equal(documents.length, 2);
    assert.equal(documents[0].name, "Competitor-Quote.pdf");
    assert.equal(documents[0].chat, "local-test-chat");
    assert.match(documents[0].caption, /Quote from another company \(1 of 2\)\nLead #1: Maria Lopez, \+12535550123\nService: Heat pump installation/);
    assert.match(db.prepare("SELECT message FROM leads").get().message, /Quote files sent to Telegram: 2$/);

    // A repeated upload (double tap, retry) is not sent again.
    assert.deepEqual(await (await postFiles(env(binding), ref, [pdf()])).json(), { ok: true, duplicate: true });
    assert.equal(documents.length, 2);
  });
});

test("plans from every ventilation type (PDF and JPG) reach Telegram as project plans", async () => {
  for (const [index, service] of ["Residential Ventilation", "ERV & HRV Installation", "Commercial Ventilation", "Commercial Ductwork"].entries()) {
    const { binding } = createD1();
    await network(async ({ messages, documents }) => {
      const ref = `plans-lead-00000000${index}`;
      assert.equal((await postLead(env(binding), { submission_id: ref, service, message: "Plans attached.", quote_files_count: 2 })).status, 200);
      assert.match(messages[0], /<b>Project plans &amp; photos attached:<\/b> 2 files/, service);
      const photo = new File([new Uint8Array(4096)], "attic.jpg", { type: "image/jpeg" });
      const response = await postFiles(env(binding), ref, [pdf("Floor Plan.pdf"), photo]);
      assert.deepEqual(await response.json(), { ok: true, sent: 2 });
      assert.deepEqual(documents.map(({ name }) => name), ["Floor-Plan.pdf", "attic.jpg"]);
      assert.match(documents[1].caption, new RegExp(`^Project plans & photos \\(2 of 2\\)[\\s\\S]*Service: ${service}`));
    });
  }
});

test("files need a saved, recent, non-held lead and stay within the limits", async () => {
  const { db, binding } = createD1();
  await network(async ({ documents }) => {
    assert.equal((await postFiles(env(binding), "no-such-lead-0000001", [pdf()])).status, 404);
    assert.equal((await postFiles(env(binding), "", [pdf()])).status, 400);

    const ref = "quote-lead-000000002";
    await postLead(env(binding), { submission_id: ref });
    assert.equal((await postFiles(env(binding), ref, Array.from({ length: 6 }, (_, i) => pdf(`q${i}.pdf`)))).status, 400);
    assert.equal((await postFiles(env(binding), ref, [pdf("quote.exe")])).status, 400);
    assert.equal((await postFiles(env(binding), ref, [pdf("big.pdf", 10 * 1024 * 1024 + 1)])).status, 400);

    db.prepare("UPDATE leads SET created_at = ? WHERE submission_id = ?").run(new Date(Date.now() - 31 * 60 * 1000).toISOString(), ref);
    assert.equal((await postFiles(env(binding), ref, [pdf()])).status, 404);

    db.prepare("UPDATE leads SET created_at = ?, notify_status = 'held' WHERE submission_id = ?").run(new Date().toISOString(), ref);
    assert.equal((await postFiles(env(binding), ref, [pdf()])).status, 404);
    assert.equal(documents.length, 0);
  });
});

test("a failed Telegram upload tells the owner to ask for the quote", async () => {
  const { binding } = createD1();
  await network(async ({ messages }) => {
    const ref = "quote-lead-000000003";
    await postLead(env(binding), { submission_id: ref, quote_files_count: 1 });
    const response = await postFiles(env(binding), ref, [pdf()]);
    assert.equal(response.status, 502);
    assert.match(messages.at(-1), /1 of 1 quote files could not be sent\. Ask the customer to text or email the quote\./);
  }, { failDocuments: true });
});

test("allowed quote files and safe names", () => {
  assert.equal(isAllowedQuoteFile(pdf("a.docx")), true);
  assert.equal(isAllowedQuoteFile(new File([new Uint8Array(10)], "camera", { type: "image/jpeg" })), true);
  assert.equal(isAllowedQuoteFile(pdf("a.zip")), false);
  assert.equal(isAllowedQuoteFile(pdf("a.pdf", 0)), false);
  assert.equal(quoteFileName(new File([new Uint8Array(1)], "../<b>x</b>.pdf"), 0), "b-x-b.pdf");
  assert.equal(quoteFileName(new File([new Uint8Array(1)], "photo", { type: "image/png" }), 2), "photo.jpg");
});

test("the estimate form offers the quote upload, opened on second-opinion links", () => {
  const form = read("get-estimate.html");
  assert.match(form, /data-quote-toggle>Already have a quote from another company\? Attach it<\/button>/);
  assert.match(form, /<input name="quote_files" type="file" accept="\.pdf,\.doc,\.docx,\.heic,\.heif,image\/\*" multiple data-quote-files \/>/);
  assert.match(form, /We'll send you our written quote within 24 hours\./);
  const script = read("script.js");
  assert.match(script, /params\.get\("offer"\) === "second-opinion"\) openQuoteUpload\(\)/);
  assert.match(script, /delete payload\.quote_files;/);
  assert.ok(script.includes('window.fetch("/api/lead-files"'));
  assert.doesNotMatch(script, /so I can send it to you/);
});
