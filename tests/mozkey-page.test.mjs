import assert from "node:assert/strict";
import test from "node:test";
import { buildReleaseRewriter, isNewRelease, serveMozkeyPage } from "../src/mozkey-page-runtime.mjs";
const version = "v1.4.0";
const base = "https://github.com/koyasi777/mozkey/releases/download/" + version + "/";
const asset = suffix => {
  const name = "Mozkey_" + version + "_" + suffix;
  return { name, url: base + name, size: 115044352, sha256: "a".repeat(64) };
};
const release = { version, publishedAt: "2026-12-13T06:16:02Z", checkedAt: new Date().toISOString(),
  releaseUrl: "https://github.com/koyasi777/mozkey/releases/tag/" + version,
  checksumsUrl: base + "SHA256SUMS.txt", assets: {
    windowsX64: asset("windows_x64.msi"), windowsArm64: asset("windows_arm64.msi"), macosUniversal: asset("macos_universal.pkg"),
  } };

test("New badge uses JST calendar days with month-end clamping", () => {
  assert.equal(isNewRelease("2026-01-31T00:00:00Z", Date.parse("2026-04-29T14:59:59Z")), true);
  assert.equal(isNewRelease("2026-01-31T00:00:00Z", Date.parse("2026-04-29T15:00:00Z")), false);
});

test("all platform metadata is rewritten from the same release", () => {
  const previous = globalThis.HTMLRewriter;
  try {
    globalThis.HTMLRewriter = class {
      handlers = new Map();
      on(selector, handler) { this.handlers.set(selector, handler); return this; }
    };
    const rw = buildReleaseRewriter(release, Date.parse(release.publishedAt));
    const run = selector => {
      const output = {};
      rw.handlers.get(selector).element({ setInnerContent(v) { output.text = v; }, setAttribute(k,v) { output[k] = v; }, removeAttribute(k) { output[k] = null; } });
      return output;
    };
    assert.equal(run("[data-mz-file-version]").text, version);
    for (const [key, assetKey] of [["windows-x64","windowsX64"],["windows-arm64","windowsArm64"],["macos","macosUniversal"]]) {
      assert.equal(run('[data-mz-file="' + key + '"]').href, release.assets[assetKey].url);
      assert.equal(run('[data-mz-platform="' + key + '"] [data-mz-file-sha256]').text, release.assets[assetKey].sha256);
    }
    assert.equal(run("[data-mz-checksums]").href, release.checksumsUrl);
    assert.equal(run("[data-mz-card-new]").hidden, null);
  } finally { globalThis.HTMLRewriter = previous; }
});

test("missing or invalid KV keeps static fallback without stale asset validators", async () => {
  const env = { ASSETS: { async fetch(req) {
    assert.equal(req.headers.get("if-none-match"), null);
    return new Response("fallback", { headers: { "content-type": "text/html", etag: '"static"' } });
  } }, MOZKEY_CACHE: { async get() { return { ...release, assets: {} }; }, async put() {} } };
  const response = await serveMozkeyPage(new Request("https://koyasi777.com/mozkey/", { headers: { "if-none-match": '"static"' } }), env);
  assert.equal(await response.text(), "fallback");
  assert.equal(response.headers.get("etag"), null);
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("static redirects are preserved", async () => {
  const response = await serveMozkeyPage(new Request("https://koyasi777.com/mozkey"), { ASSETS: { fetch() { return new Response(null, { status: 307, headers: { location: "/mozkey/" } }); } } });
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), "/mozkey/");
});
