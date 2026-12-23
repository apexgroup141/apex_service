import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const generator = fileURLToPath(new URL("../scripts/generate-local-seo-pages.mjs", import.meta.url));

// A tiny site with two commits, cloned the way Cloudflare does it: only the last commit.
const shallowSite = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apex-sitemap-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const origin = path.join(dir, "origin");
  const clone = path.join(dir, "clone");
  const git = (cwd, args, date) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "core.autocrlf=false", ...args],
    { cwd, stdio: "ignore", env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  fs.mkdirSync(origin);
  git(origin, ["init"]);
  fs.writeFileSync(path.join(origin, "index.html"), "home");
  fs.writeFileSync(path.join(origin, "sitemap.xml"), "<url><loc>https://apexgroupwa.com/</loc><lastmod>2026-02-03</lastmod></url>");
  git(origin, ["add", "."], "2026-03-04T12:00:00Z");
  git(origin, ["commit", "-m", "one"], "2026-03-04T12:00:00Z");
  fs.writeFileSync(path.join(origin, "about.html"), "about");
  git(origin, ["add", "."], "2026-05-06T12:00:00Z");
  git(origin, ["commit", "-m", "two"], "2026-05-06T12:00:00Z");
  git(dir, ["clone", "--depth", "1", pathToFileURL(origin).href, clone]);
  assert.equal(execFileSync("git", ["rev-parse", "--is-shallow-repository"], { cwd: clone, encoding: "utf8" }).trim(), "true");
  return { clone, git };
};
const homeDate = (clone) => {
  execFileSync(process.execPath, [generator], { cwd: clone, stdio: "ignore" });
  return fs.readFileSync(path.join(clone, "sitemap.xml"), "utf8").match(/<loc>https:\/\/apexgroupwa\.com\/<\/loc><lastmod>([^<]+)/)?.[1];
};

test("a build from the last commit alone still gives pages their real dates in the sitemap", (t) => {
  assert.equal(homeDate(shallowSite(t).clone), "2026-03-04");
});

test("when the history cannot be fetched, the dates of the committed sitemap stay", (t) => {
  const { clone, git } = shallowSite(t);
  git(clone, ["remote", "remove", "origin"]);
  assert.equal(homeDate(clone), "2026-02-03");
});
