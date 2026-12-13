import { readMozkeyReleaseSnapshot } from "./mozkey-gh-runtime.mjs";

const PLATFORMS = [
  ["windows-x64", "windowsX64", "Windows x64"],
  ["windows-arm64", "windowsArm64", "Windows ARM64"],
  ["macos", "macosUniversal", "macOS Universal"],
];
const formatter = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric",
});
const jstDay = (ms) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
export function isNewRelease(publishedAt, now = Date.now()) {
  const start = jstDay(Date.parse(publishedAt));
  const today = jstDay(now);
  const [year, month, day] = start.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + 3, 1));
  const y = target.getUTCFullYear(), m = target.getUTCMonth();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const end = new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10);
  return today >= start && today < end;
}

export function buildReleaseRewriter(release, now = Date.now()) {
  const rw = new HTMLRewriter();
  const on = (selector, fn) => rw.on(selector, { element: fn });
  const text = (selector, value) => on(selector, el => el.setInnerContent(value));
  const attr = (selector, name, value) => on(selector, el => el.setAttribute(name, value));
  const date = formatter.format(new Date(release.publishedAt));
  const freshBadge = isNewRelease(release.publishedAt, now);
  text("[data-mz-file-version]", release.version);
  text("[data-mz-install-version]", release.version);
  text("[data-mz-recommend-title]", "Mozkey " + release.version);
  attr("[data-mz-checksums]", "href", release.checksumsUrl);
  attr("[data-mz-release-notes]", "href", release.releaseUrl);
  attr(".mz-download", "data-mz-fallback-published", release.publishedAt);
  on("[data-mz-card-release-date]", el => {
    el.setAttribute("datetime", release.publishedAt);
    el.setInnerContent(date);
  });
  on("[data-mz-card-published]", el => el.removeAttribute("hidden"));
  on("[data-mz-card-new]", el => {
    if (freshBadge) el.removeAttribute("hidden");
    else el.setAttribute("hidden", "");
  });
  for (const [key, assetKey, label] of PLATFORMS) {
    const asset = release.assets[assetKey];
    const card = '[data-mz-platform="' + key + '"] ';
    text(card + "[data-mz-file-size]", Math.round(asset.size / 1048576) + " MB");
    text(card + "[data-mz-file-name]", asset.name);
    text(card + "[data-mz-file-sha256]", asset.sha256);
    on('[data-mz-file="' + key + '"]', el => {
      el.setAttribute("href", asset.url);
      el.setAttribute("aria-label", label + "版 Mozkey " + release.version + " をダウンロード");
    });
  }
  text("[data-mz-release-status]", release.stale
    ? "最後に確認できた正式版 " + release.version + " を表示しています。最新情報は一時的に確認できていません。"
    : "最後に確認した正式版 " + release.version + "（GitHub公開日：" + date + "・日本時間）。新しい正式リリースは反映まで時間がかかる場合があります。");
  return rw;
}

export async function serveMozkeyPage(request, env) {
  // Static asset validators do not describe the transformed HTML. Avoid a static 304.
  const requestHeaders = new Headers(request.headers);
  for (const name of ["if-none-match", "if-modified-since", "range", "if-range"]) requestHeaders.delete(name);
  const original = await env.ASSETS.fetch(new Request(request, { headers: requestHeaders }));
  if (original.status !== 200 || !original.headers.get("content-type")?.toLowerCase().startsWith("text/html")) return original;
  const headers = new Headers(original.headers);
  for (const name of ["etag", "last-modified", "content-length", "accept-ranges"]) headers.delete(name);
  headers.set("cache-control", "no-store");
  const html = new Response(original.body, { status: original.status, statusText: original.statusText, headers });
  const release = await readMozkeyReleaseSnapshot(env);
  if (!release) return html; // Dated build snapshot + permanent GitHub latest link.
  return buildReleaseRewriter(release).transform(html);
}
