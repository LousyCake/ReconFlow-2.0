# LinkedIn carousel source

Editable HTML/CSS source for `../linkedin-carousel.pdf` (7 pages, 1080 × 1350) and the PNG
previews in `../carousel-previews/`.

| File | Purpose |
|---|---|
| `slides.html` | All 7 slides, one `<section class="slide">` each. Copy, diagrams and screenshot crops live here. |
| `styles.css` | Tokens (`#0d0f13` background, `#35d0b0` accent), IBM Plex Sans / Mono, layout. |
| `build.mjs` | Renders PNGs and the PDF with headless Chrome, and checks fonts, images, margins and the page count. |

## Assets

- Screenshots come from `docs/screenshots/*.png`. These are real UI captures of a lab where
  `*.localtest.me` resolves to 127.0.0.1. A `.shot` element crops one with CSS variables:
  - `--x`, `--y`: crop origin in source pixels
  - `--w`, `--h`: crop size in source pixels
  - `--s`: scale
- The header is `docs/assets/header.svg`.
- The architecture diagram (slide 3) and the network-guard diagram (slide 6) are condensed
  HTML/CSS versions of `docs/diagrams/system-architecture.mmd` and
  `docs/diagrams/network-security-flow.mmd`. If the code changes, update them together.
- Fonts load from the repo's `node_modules/@fontsource/ibm-plex-*`, so run `npm install` first.

## Build

Requires Node 22+, `playwright-core` and an installed Google Chrome:

```bash
npm install
npm install --no-save playwright-core
node docs/marketing/carousel-source/build.mjs
# or use an existing playwright-core install elsewhere:
PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core/index.mjs node docs/marketing/carousel-source/build.mjs
```

The script exits non-zero if any of these fail:

- a font did not load
- an image is broken
- content crosses the side margins or the footer
- the PDF does not have exactly one page per slide

Keep the numbers on slide 7 in sync with the current test results and CI status before posting.
