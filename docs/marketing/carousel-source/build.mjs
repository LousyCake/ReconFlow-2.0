// Render slides.html to per-slide PNG previews and a 7-page PDF (1080 x 1350).
// Usage: node build.mjs           (needs playwright-core and an installed Chrome)
//        PLAYWRIGHT_CORE=/path/to/playwright-core/index.mjs node build.mjs
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "..");
const previews = join(out, "carousel-previews");
mkdirSync(previews, { recursive: true });

const pw = process.env.PLAYWRIGHT_CORE ? await import(pathToFileURL(process.env.PLAYWRIGHT_CORE).href) : await import("playwright-core");
const { chromium } = pw.default ?? pw;

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(join(here, "slides.html")).href, { waitUntil: "networkidle" });
await page.evaluate(() => document.fonts.ready);

// Pre-flight: fonts, images, and anything that crosses the slide's safe area.
const report = await page.evaluate(() => {
  const fonts = ["600 20px 'IBM Plex Sans'", "400 20px 'IBM Plex Sans'", "500 20px 'IBM Plex Mono'"].map((f) => [f, document.fonts.check(f)]);
  const brokenImages = [...document.images].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute("src"));
  const issues = [];
  for (const s of document.querySelectorAll(".slide")) {
    const box = s.getBoundingClientRect();
    const foot = s.querySelector(".foot").getBoundingClientRect();
    for (const el of s.querySelectorAll(".top, h1, .lede, .visual > *, .node, .chip, .stat, .limits, .url")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.right > box.right - 71 || r.left < box.left + 71) issues.push(`${s.id}: ${el.className || el.tagName} outside side margin`);
      if (!el.closest(".foot") && r.bottom > foot.top - 24) issues.push(`${s.id}: ${el.className || el.tagName} reaches footer (bottom ${Math.round(r.bottom - box.top)})`);
    }
    for (const el of s.querySelectorAll(".lede, .node .t, .node .d, .chip, .stat .k")) {
      if (el.scrollWidth > el.clientWidth + 1) issues.push(`${s.id}: text overflow in ${el.className}`);
    }
  }
  return { fonts, brokenImages, issues, slides: document.querySelectorAll(".slide").length };
});
console.log(JSON.stringify(report, null, 2));

const slides = await page.$$(".slide");
for (const [i, s] of slides.entries()) {
  await s.screenshot({ path: join(previews, `slide-${String(i + 1).padStart(2, "0")}.png`) });
}
await page.emulateMedia({ media: "print" });
await page.pdf({ path: join(out, "linkedin-carousel.pdf"), width: "1080px", height: "1350px", printBackground: true, margin: { top: "0", right: "0", bottom: "0", left: "0" } });
await browser.close();

const pdf = readFileSync(join(out, "linkedin-carousel.pdf"), "latin1");
const pages = (pdf.match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
console.log(`PNG previews: ${slides.length}  PDF pages: ${pages}`);
if (pages !== slides.length || report.brokenImages.length || report.issues.length || report.fonts.some(([, ok]) => !ok)) process.exit(1);
