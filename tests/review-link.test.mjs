import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker.js";

const REVIEW_URL = "https://g.page/r/CVyYkwHS-HsjEAE/review";

// Minimal D1 stand-in: answers the table check and records inserts.
const fakeDb = () => {
  const inserts = [];
  return {
    inserts,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first: async () => (/sqlite_master/i.test(sql) ? { name: "events" } : null),
            run: async () => { if (/INSERT INTO events/i.test(sql)) inserts.push(values); return { success: true }; },
            all: async () => ({ results: [] })
          };
        },
        first: async () => (/sqlite_master/i.test(sql) ? { name: "events" } : null),
        run: async () => ({ success: true }),
        all: async () => ({ results: [] })
      };
    }
  };
};

test("/review is a no-store 302 to the Google review form, from any scheme or host", async () => {
  for (const url of ["https://apexgroupwa.com/review", "http://www.apexgroupwa.com/review", "https://apexgroupwa.com/review/?src=card"]) {
    const response = await worker.fetch(new Request(url), {});
    assert.equal(response.status, 302, url);
    assert.equal(response.headers.get("Location"), REVIEW_URL);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});

test("/review logs one review_link event with a cleaned source", async () => {
  const DB = fakeDb();
  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  await worker.fetch(new Request("https://apexgroupwa.com/review?src=SMS<script>"), { DB }, ctx);
  await Promise.all(pending);
  assert.equal(DB.inserts.length, 1);
  assert.equal(DB.inserts[0][0], "review_link");
  assert.deepEqual(JSON.parse(DB.inserts[0][1]), { src: "smsscript" });
});

test("/review still redirects when logging fails", async () => {
  const DB = { prepare() { throw new Error("db down"); } };
  const response = await worker.fetch(new Request("https://apexgroupwa.com/review"), { DB }, { waitUntil() {} });
  assert.equal(response.status, 302);
});

test("the worker handles /review before static assets", () => {
  assert.match(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"), /"\/review"/);
});
