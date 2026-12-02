// Cookie banner (vanilla-cookieconsent v3) + Google Consent Mode v2 updates.
// Loaded on demand by Base.astro: on a first visit (no valid choice yet) or
// when "Cookie settings" is clicked, so returning visitors don't download it.
import * as CookieConsent from "vanilla-cookieconsent";
// CSS as a string, injected only when the banner starts (a plain CSS import
// would be linked on every page by Astro, even for returning visitors). The
// site's overrides in global.css (#cc-main vars) win regardless of order.
import ccCss from "vanilla-cookieconsent/dist/cookieconsent.css?inline";
import { CONSENT_COOKIE, CONSENT_REVISION, CONSENT_DAYS, DISMISS_KEY, bannerDismissed, clearCookies } from "./consent-config";
import { startPostHog, stopPostHog } from "./posthog";

type Gtag = (...args: unknown[]) => void;
declare global {
  interface Window { dataLayer: unknown[]; gtag?: Gtag }
}

/** Remove Google Analytics cookies (_ga, _ga_<ID>) on every domain variant GA may use. */
const clearGaCookies = () => clearCookies(/^_ga(_|$)/);

/** sessionStorage keys written by the GTM session-recording tag. */
const REC_KEYS = ["uo_rec_sid", "uo_rec_src"];

/** Push the choice to Consent Mode (and GTM). The site has no ads: ad_* stay denied.
 *  "recording" has no Consent Mode signal: GTM reads consent_recording from the event. */
function applyConsent() {
  const analytics = CookieConsent.acceptedCategory("analytics");
  const recording = CookieConsent.acceptedCategory("recording");
  window.dataLayer = window.dataLayer || [];
  const gtag: Gtag = window.gtag ?? function () { window.dataLayer.push(arguments); };
  gtag("consent", "update", {
    analytics_storage: analytics ? "granted" : "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
  });
  window.dataLayer.push({
    event: "consent_update",
    consent_analytics: analytics ? "granted" : "denied",
    consent_recording: recording ? "granted" : "denied",
  });
  if (!analytics) clearGaCookies();
  // PostHog needs analytics: start now (no reload), or stop + delete its storage.
  // Its session replay additionally needs the recording category.
  if (analytics) startPostHog(recording);
  else stopPostHog();
  if (!recording) {
    try { REC_KEYS.forEach((k) => sessionStorage.removeItem(k)); } catch { /* storage off: nothing stored */ }
  }
}

// the attached X icon (viewBox + path copied exactly), recoloured via currentColor
const X_ICON = '<svg viewBox="0 0 1080 1080" aria-hidden="true" focusable="false"><path fill="currentColor" d="M306.71,268.79h-154.98V113.81h154.98v154.98ZM151.73,811.21h154.98v154.98h-154.98v-154.98ZM461.69,268.79v154.98h-154.98v-154.98h154.98ZM461.69,656.23v154.98h-154.98v-154.98h154.98ZM618.31,656.23h-156.62v-232.47h156.62v232.47ZM773.29,268.79v154.98h-154.98v-154.98h154.98ZM773.29,656.23v154.98h-154.98v-154.98h154.98ZM773.29,113.81h154.98v154.98h-154.98V113.81ZM928.27,966.19h-154.98v-154.98h154.98v154.98Z"/></svg>';

/** X on the banner: closes it WITHOUT a choice. Nothing is stored in the
 *  consent cookie and Consent Mode stays at its defaults (denied); only a
 *  session flag keeps it from popping up again until the next visit. */
function addCloseButton(modal: HTMLElement) {
  if (modal.querySelector(".uo-cc-close")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "uo-cc-close";
  btn.setAttribute("aria-label", "Close");
  btn.innerHTML = X_ICON;
  btn.addEventListener("click", () => {
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch { /* storage off: just hide */ }
    CookieConsent.hide();
  });
  modal.appendChild(btn);
}

let started: Promise<void> | null = null;

/** Start the banner once (it shows itself only when there's no valid choice). */
export function startConsent(): Promise<void> {
  if (started) return started;
  const style = document.createElement("style");
  style.textContent = ccCss;
  document.head.appendChild(style);
  started = CookieConsent.run({
    revision: CONSENT_REVISION,
    cookie: { name: CONSENT_COOKIE, expiresAfterDays: CONSENT_DAYS },
    disablePageInteraction: false, // a small panel, not a wall
    // closed with the X earlier this session → don't pop up on its own (the
    // footer "Cookie settings" still opens the preferences)
    autoShow: !bannerDismissed(),
    onModalReady: ({ modalName, modal }) => { if (modalName === "consentModal") addCloseButton(modal); },
    guiOptions: {
      // small floating panel, bottom right (restyled in global.css)
      consentModal: { layout: "box", position: "bottom right", equalWeightButtons: true, flipButtons: false },
      preferencesModal: { layout: "box", equalWeightButtons: true, flipButtons: false },
    },
    categories: {
      necessary: { enabled: true, readOnly: true },
      analytics: {
        enabled: false,
        // PostHog's localStorage/sessionStorage keys are cleared by stopPostHog()
        autoClear: { cookies: [{ name: /^_ga/ }, { name: /^(ph_|__ph_)/ }] },
      },
      // separate from analytics, off by default (its sessionStorage keys are
      // cleared in applyConsent: autoClear only handles cookies)
      recording: { enabled: false },
    },
    // first choice + later changes (not on every page load: the <head> script
    // already restores a stored choice before GTM loads)
    onFirstConsent: applyConsent,
    onChange: applyConsent,
    language: {
      default: "en",
      translations: {
        en: {
          consentModal: {
            title: "Cookies",
            description:
              'We’d like to use analytics cookies and, as a separate choice, record your visit (never what you type) to understand how the site is used. Both stay off unless you allow them; choose each one under Preferences. <a href="/privacy">Privacy &amp; cookie policy</a>',
            acceptAllBtn: "Accept all",
            acceptNecessaryBtn: "Reject all",
            showPreferencesBtn: "Preferences",
          },
          preferencesModal: {
            title: "Cookie preferences",
            acceptAllBtn: "Accept all",
            acceptNecessaryBtn: "Reject all",
            savePreferencesBtn: "Save preferences",
            closeIconLabel: "Close",
            sections: [
              {
                title: "Necessary",
                description: "Needed for the site to work and to remember your cookie choice. Always on.",
                linkedCategory: "necessary",
              },
              {
                title: "Analytics",
                description:
                  "Google Analytics 4 tells us which pages are visited and how, on what kind of device, and from roughly where. We also count interactions per page (counts only, never which keys) to tell people from bots. PostHog (hosted in the EU) records the pages you view and what you click, never what you type. Neither records your visit: that’s the separate Session recording choice below. We may also use PostHog’s AI assistant to summarise this data; PostHog shares it with AI providers (Google, Anthropic, Microsoft and OpenAI) for this, and it’s never used to make decisions about you. We don’t use either for ads.",
                linkedCategory: "analytics",
                cookieTable: {
                  headers: { name: "Cookie", purpose: "Purpose", duration: "Duration" },
                  body: [
                    { name: "_ga", purpose: "Tells visits apart (Google Analytics)", duration: "2 years" },
                    { name: "_ga_<ID>", purpose: "Keeps session state (Google Analytics)", duration: "2 years" },
                    { name: "ph_<ID>_posthog", purpose: "Anonymous visitor ID and current session (PostHog)", duration: "1 year" },
                    { name: "ph_<ID>_posthog", purpose: "PostHog settings and anonymous ID (local storage)", duration: "Until you withdraw consent" },
                    { name: "__ph_opt_in_out_<ID>", purpose: "Remembers that PostHog may run (local storage)", duration: "Until you withdraw consent" },
                    { name: "ph_<ID>_*", purpose: "Current tab and session state (PostHog, session storage)", duration: "Until you close the tab" },
                  ],
                },
              },
              {
                title: "Session recording",
                description:
                  "A separate choice, off unless you allow it; allowing analytics alone does not turn on recording. We record your visit (clicks, scrolling, pages and what’s on screen, never what you type) and analyse it with Google’s Gemini AI and Anthropic’s Claude AI; these recordings are deleted after 12 months. If you’ve also allowed analytics, PostHog (hosted in the EU) records replays of your visit too, with the contact form fields and this panel never recorded. Recordings are never used for ads.",
                linkedCategory: "recording",
                cookieTable: {
                  headers: { name: "Storage key", purpose: "Purpose", duration: "Duration" },
                  body: [
                    { name: "uo_rec_sid", purpose: "Recording session ID (session storage)", duration: "Until you close the tab" },
                    { name: "uo_rec_src", purpose: "Traffic source of the visit: referrer and UTM tags (session storage)", duration: "Until you close the tab" },
                    { name: "ph_<ID>_replay_pending_buffer", purpose: "Replay data waiting to be sent to PostHog (session storage)", duration: "Until sent, or you close the tab" },
                  ],
                },
              },
              {
                title: "More information",
                description: 'Read our <a href="/privacy">privacy &amp; cookie policy</a>, or email <a href="mailto:info@untitledoffice.gr" data-umami-event="contact_click" data-umami-event-type="email">info@untitledoffice.gr</a>.',
              },
            ],
          },
        },
      },
    },
  });
  return started;
}

export const showPreferences = () => CookieConsent.showPreferences();
