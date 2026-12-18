import { readFileSync } from 'node:fs';
import { vkMusicPage, vkSiteUrl } from '../src/shared/vk-site.js';
// The extension and Luma share only this audited stylesheet. No manifest or
// browser-extension script is packaged. Luma gates the sheet by route and sign-in state
// rather than adding the extension's opt-in attribute to VK's DOM.
function readMusicOnlyStyle() {
  try {
    return readFileSync(new URL('../vk-extension/styles.css', import.meta.url), 'utf8')
      .replace('html[data-vk-music-only]', 'html');
  } catch {
    return ''; // A missing build asset must not prevent opening the official site.
  }
}

const minimal = readMusicOnlyStyle();

/**
 * Luma's own additions to the shared sheet. They live outside its `@scope` block, which
 * only reaches descendants of the VK body, so the header shell itself stays reachable.
 */
const lumaShell = `
/* Luma draws its own transport: VK's header — including the compact player inside it —
   is never painted. It keeps its layout so its controls stay readable and clickable for
   delegated commands, but it neither covers the catalogue nor moves while scrolling. */
:is(#page_header_cont, #page_header, #top_nav,
  [class*="SpaLayout__header"], [class*="TopNavigation__root"], [class*="StickyHeader"]) {
  position: sticky !important; top: 0 !important; inset-inline: 0 auto !important; margin: 0 !important;
  background: none !important; border: 0 !important; box-shadow: none !important;
  opacity: 0 !important; pointer-events: none !important;
}
/* Only the controls themselves stay hittable, so VK's delegated presses still land. */
:is(#page_header_cont, #page_header, #top_nav) :is(button, a, input, [role="button"], [role="switch"], [tabindex]) {
  pointer-events: auto !important;
}
/* VK's «Наверх» bubble points at its own scroll container, which Luma replaced. */
:is([aria-label="Наверх"], [title="Наверх"], [aria-label="Back to top"], [title="Back to top"],
  #stl_left, #stl_bg, #stl_btn, .stl_btn, [class*="ScrollToTop"]) { display: none !important; }
`;

// Runs in Luma's isolated world. Only replace our own sheet, without editing VK's
// stylesheets, relocating its controls or reading any data from the profile link.
function setAppearance(css: string, page: string) {
  if (window.top !== window || location.origin + location.pathname !== page) return;
  const world = globalThis as typeof globalThis & { vkAppearanceSheet?: CSSStyleSheet; vkRadioWatcher?: ReturnType<typeof setInterval> };
  if (css) {
    if (!world.vkAppearanceSheet) {
      world.vkAppearanceSheet = new CSSStyleSheet();
      document.adoptedStyleSheets.push(world.vkAppearanceSheet);
    }
    world.vkAppearanceSheet.replaceSync(css);
  } else if (world.vkAppearanceSheet) {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== world.vkAppearanceSheet);
    delete world.vkAppearanceSheet;
  }
  if (world.vkRadioWatcher !== undefined) clearInterval(world.vkRadioWatcher);
  delete world.vkRadioWatcher;
  if (!css) return;
  // «Радио» is gone from the product for good, so the site's own entry point is
  // marked where it appears and hidden by the sheet. Only an accessible name that
  // is exactly the word is touched: a station card named «Радио Record» stays.
  const radio = /^(?:радио|radio)$/i;
  const mark = () => {
    for (const node of document.querySelectorAll<HTMLElement>('a[href], button, [role="tab"], [role="link"]')) {
      if (node.dataset.lumaRadio !== undefined) continue;
      const label = node.getAttribute('aria-label') ?? node.textContent ?? '';
      if (radio.test(label.replace(/\s+/gu, ' ').trim())) node.dataset.lumaRadio = '';
    }
  };
  mark();
  // VK renders its sections lazily, so watch for a bounded while and then stop.
  let runs = 0;
  world.vkRadioWatcher = setInterval(() => { mark(); if (++runs >= 40) { clearInterval(world.vkRadioWatcher); delete world.vkRadioWatcher; } }, 1_500);
}

export function vkAppearanceScript(href: string, signIn: boolean) {
  const page = vkSiteUrl(href);
  if (!page) return;
  const vk = page.hostname === 'vk.ru' || page.hostname === 'vk.com';
  const music = vk && vkMusicPage(href);
  // VK owns authentication layout. Never restyle its QR, fallback sign-in, or
  // dialog layers. On a same-document sign-out, remove our music sheet outright.
  const css = music && !signIn ? `${minimal}${lumaShell}\n[data-luma-radio] { display: none !important; }`
    : '';
  return `(${setAppearance.toString()})(...${JSON.stringify([css, page.origin + page.pathname])})`;
}
