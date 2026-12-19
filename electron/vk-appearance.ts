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
// VK's embedded music route is already vetted by the desktop adapter. The
// standalone extension's profile-link gate is useful in a normal browser, but
// in the guest the profile menu can disappear while VK remounts its SPA chrome.
// Keep only geometry independent of that marker. Leave registration/password
// layouts, and all non-music routes, to VK.
const lumaViewport = `
@scope (body:has(#page_layout #page_body :is(#spa_layout_content, #content)):not(:has(
  input[type="password"],
  :is(#page_header_cont, #page_header, #top_nav) a:is([href="/join"], [href^="/join?"], [href="https://vk.ru/join"], [href="https://vk.com/join"])
))) {
  :scope, #layout_wrapper_root {
    --spa-layout-with-scrollbar-width: 100% !important;
    --spa-layout-with-scrollbar-width-by-js: 100% !important;
    --spa-layout-width: 100% !important;
    --spa-layout-sidebar-width: 0px !important;
    --spa-layout-contnet-width: 100% !important;
    --spa-layout-content-width: 100% !important;
    --spa-layout-header-height: 0px !important;
  }
  :scope, :is(#page_wrap, #wrap, #spa_root, #layout_wrapper_root):has(#page_layout),
  #page_layout, #page_layout :has(#page_body), #page_layout #page_body,
  #page_body :is(#spa_layout_content,#content) {
    width: 100% !important; min-width: 0 !important; max-width: 100% !important;
    margin-inline: 0 !important; box-sizing: border-box !important;
  }
  /* VK can retain the previous JS width on a collapsed fixed header. Keep the
     shell and its wrapper within the viewport, including when a compact player
     is attached or a signed-in menu briefly remounts. */
  :is(#page_header_cont, #page_header, #top_nav, #page_header_wrap):not(#page_body *) {
    width: 100% !important; min-width: 0 !important; max-width: 100% !important;
    margin-inline: 0 !important; box-sizing: border-box !important;
  }
  #page_layout { padding-inline: clamp(6px, 1vw, 16px) !important; }
  #page_layout, #page_layout :has(#page_body) { display: block !important; padding-top: 0 !important; }
  #page_layout #page_body { float: none !important; }
  :is(#layout_sidebar, #side_bar):not(#page_body *) { display: none !important; }

  /* Keep the native inline controls reachable instead of hiding the horizontal
     scrollbar over an over-wide toolbar. Limit the adaptation to the player
     itself; artwork cards and VK's internal carousels keep their own layout. */
  :is(#page_header_cont, #page_header, #top_nav) :is(#top_audio_player, #top_audio_layer_place),
  #page_body :is(.audio_page_player_wrap, .audio_page_player2_wrap, .audio_page_player2,
    .audio_page_player, #audio_page_player, [data-testid="audio-player"], [data-testid="music-player"],
    [data-testid="MusicPlayer"], [class*="AudioPagePlayer__root"], [class*="AudioPlayer__root"],
    [class*="MusicPlayer__root"]) {
    width: 100% !important; min-width: 0 !important; max-width: 100% !important;
    box-sizing: border-box !important; flex-wrap: wrap !important; height: auto !important;
    & > :not(button, a, input, svg), & :is([class*="__controls"], [class*="__actions"], [class*="__toolbar"],
      .top_audio_player_controls, .top_audio_player_controls_wrap, .audio_page_player2_controls, .audio_page_player2_controls_wrap) {
      min-width: 0 !important; max-width: 100% !important; flex-wrap: wrap !important;
      box-sizing: border-box !important;
    }
    & :is(.top_audio_player_title, .audio_page_player2_title, [class*="AudioInfo__title"]) {
      min-width: 0 !important; overflow: hidden !important; white-space: nowrap; text-overflow: ellipsis;
    }
  }
}
`;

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
/* Wrapped controls can span multiple rows. Only the outer shell leaves the
    document flow. Layered important rules outrank the shared extension's
    sticky positioning without changing the extension itself. */
@layer lumaVkShell {
  :is(#page_header_cont, #page_header, #top_nav):not(:is(#page_header_cont, #page_header, #top_nav) *, #page_body *) {
    position: fixed !important; top: 0 !important; margin: 0 !important;
  }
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
  const css = music && !signIn ? `${minimal}${lumaShell}${lumaViewport}\n[data-luma-radio] { display: none !important; }`
    : '';
  return `(${setAppearance.toString()})(...${JSON.stringify([css, page.origin + page.pathname])})`;
}
