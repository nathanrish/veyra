import type { Scene, Section } from '@veyra/core';

/** The HTML around a published scene. The editor's preview uses the same parts. */

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Nothing may load from another site, so a scene cannot be made to call one.
const CONTENT_RULES = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'unsafe-inline'", 'img-src blob: data:',
  "connect-src 'self' blob: data:", 'worker-src blob:', "base-uri 'none'", "form-action 'none'",
].join('; ');

/**
 * The scene stays in place while the sections scroll over it. --veyra-screen is the height of one
 * screen, which the editor's preview replaces with the height of its window.
 */
export const PAGE_CSS = `
.veyra-page { position: relative; font: 400 18px/1.55 system-ui, sans-serif; color: #15172b }
.veyra-title { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap }
.veyra-scene { position: sticky; top: 0; height: var(--veyra-screen, 100svh) }
.veyra-scene canvas:focus-visible { outline: 3px solid #2447e8; outline-offset: -6px }
.veyra-sections { position: relative; margin-top: calc(-1 * var(--veyra-screen, 100svh)); pointer-events: none }
.veyra-sections section { box-sizing: border-box; min-height: var(--veyra-screen, 100svh); display: flex; align-items: center; padding: 6vmin }
.veyra-sections .center { justify-content: center; text-align: center }
.veyra-sections .right { justify-content: flex-end }
.veyra-card { box-sizing: border-box; max-width: min(420px, 100%); padding: 24px 28px; border-radius: 18px; background: rgb(255 255 255 / .94); pointer-events: auto; overflow-wrap: anywhere }
.veyra-card h2 { margin: 0 0 8px; font-size: 30px; line-height: 1.15; text-wrap: balance }
.veyra-card p { margin: 0; white-space: pre-line }
.veyra-card h2:last-child { margin: 0 }
@media (max-width: 640px) {
  .veyra-page { font-size: 17px }
  .veyra-sections section { align-items: flex-end; padding: 16px 16px 28px }
  .veyra-card { padding: 18px 20px; width: 100%; max-width: none }
  .veyra-card h2 { font-size: 25px }
}`;

function sectionHtml({ heading, text, side }: Section): string {
  const inside = (heading && `<h2>${escape(heading)}</h2>`) + (text && `<p>${escape(text)}</p>`);
  return `<section class="${side}">${inside && `<div class="veyra-card">${inside}</div>`}</section>`;
}

/** Safe to insert as markup: everything an author typed is escaped. */
export function pageHtml({ name, page }: Scene): string {
  const sections = page.sections.map(sectionHtml).join('\n');
  return `<h1 class="veyra-title">${escape(name || 'Untitled scene')}</h1>
<div class="veyra-scene"></div>${sections && `\n<div class="veyra-sections">\n${sections}\n</div>`}`;
}

export function siteHtml(scene: Scene): string {
  const title = escape(scene.name || 'Untitled scene');
  const description = escape(scene.page.description);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_RULES}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta property="og:title" content="${title}">${description && `
<meta name="description" content="${description}">
<meta property="og:description" content="${description}">`}
<style>
html, body { margin: 0; background: ${scene.background} }${PAGE_CSS}
.veyra-message { position: fixed; inset: auto 16px 16px; margin: auto; width: fit-content; max-width: 480px; padding: 10px 16px; border-radius: 12px; background: #fff; color: #15172b; font: 16px/1.45 system-ui, sans-serif; opacity: 0; animation: veyra-late 0s 5s forwards }
.veyra-failed { animation-delay: 0s }
@keyframes veyra-late { to { opacity: 1 } }
</style>
</head>
<body>
<main class="veyra-page">
${pageHtml(scene)}
</main>
<p class="veyra-message" role="status">Still loading. If you opened this file straight from your computer, browsers block 3D pages there. Put the folder on a web host to see it.</p>
<script type="module" src="./veyra/veyra.js"></script>
</body>
</html>
`;
}
