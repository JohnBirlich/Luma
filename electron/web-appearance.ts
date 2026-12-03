import { WEB_SITE_CONFIG } from '../src/shared/web-site.js';
import type { WebSiteId } from '../src/shared/web-site.js';

/**
 * Cosmetic rules per service: Luma only hides what is not music — advertising banners,
 * subscription offers and install prompts. Nothing is read, clicked or sent anywhere.
 */
const sheets: Record<WebSiteId, string> = {
  yandex: `
    /* Advertising and marketing banners of the site: only ad slots, never music UI. */
    [class*="Advert"], [class*="advert"], [id*="advert"], [data-testid*="advert"],
    [class*="Billboard"], [class*="billboard"], [class*="Branding"], [class*="branding"],
    [class*="PromoBanner"], [class*="promoBanner"], [class*="MarketingBanner"],
    [class*="AdvBanner"], [class*="adBanner"], [class*="Banner_ad"],
    /* The Plus / paywall offers the site shows to signed-out listeners. */
    [class*="PlusBanner"], [class*="plusBanner"], [class*="PlusOffer"], [class*="plus-offer"],
    [class*="SubscriptionBanner"], [class*="Paywall"], [class*="paywall"],
    /* A strip that only repeats what Luma already offers. */
    [class*="SmartAppBanner"], [class*="AppPromo"], [class*="app-banner"] { display: none !important; }
  `,
  spotify: `
    /* The Premium upsell, the install prompt and the consent walls. */
    [data-testid="premium-banner"], [data-testid="upgrade-button"], [data-testid="banner"],
    [data-testid="install-app-banner"], [data-testid="download-app-banner"],
    [aria-label*="Premium"], [class*="premium-banner"], [class*="PremiumBanner"],
    [class*="upgrade-banner"], [class*="UpgradeBanner"], [class*="install-banner"] { display: none !important; }
    /* Spotlight cards are promotional shelves, not the listener's own music. */
    [data-testid="home-page"] [data-testid="component-shelf"]:has(a[href*="/premium"]) { display: none !important; }
  `,
};

/** Applied on every music document of the guest, and again after SPA navigation. */
export function webCosmeticScript(site: WebSiteId) {
  const css = sheets[site];
  const marker = `luma-web-chrome-${site}`;
  return `(() => {
  const hosts = ${JSON.stringify(WEB_SITE_CONFIG[site].hosts)};
  if (!hosts.includes(location.host)) return false;
  let style = document.getElementById(${JSON.stringify(marker)});
  if (!style) {
    style = document.createElement('style');
    style.id = ${JSON.stringify(marker)};
    style.textContent = ${JSON.stringify(css)};
    (document.head || document.documentElement).appendChild(style);
  }
  return true;
})()`;
}
