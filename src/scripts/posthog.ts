// PostHog (product analytics + session replay). Analytics (pageviews, clicks)
// needs the "analytics" consent category; session replay ALSO needs the
// "recording" category. posthog-js is fetched with a dynamic import only once
// analytics is granted, so visitors who don't accept never download it.
//
// Started from Base.astro (a returning visitor's stored choice) and from the
// cookie banner (first choice + later changes, see consent.ts).
//
// Safety net: PostHog is initialised opted OUT by default, persisting
// nothing while opted out, and only opted in explicitly. Its opt-in flag
// lives in localStorage and is re-read on every check, so when the flag is
// deleted on withdrawal it falls back to "opted out", never to capturing.
import type { PostHog } from "posthog-js";
import { clearCookies } from "./consent-config";

const TOKEN = "phc_BkfRRNJtYYTH9Y8skmCSA9ADtigsuEgq4dV5JZPsfadq"; // public client-side key

/** Every key PostHog writes: ph_<key>_posthog (cookie, localStorage, sessionStorage),
 *  ph_<key>_window_id etc. (sessionStorage), __ph_opt_in_out_<key> (localStorage). */
const PH_KEY = /^(ph_|__ph_)/;
/** Replay snapshots PostHog parks in sessionStorage for the next page in the tab. */
const PH_REPLAY_KEY = /^ph_.*_replay_pending_buffer$/;

/** Never recorded in replays (rrweb blocks them: an empty box, no content or
 *  keystrokes): the cookie banner + preferences panel, and the contact form fields. */
const BLOCK_SELECTOR = "#cc-main, [data-contact-form] input, [data-contact-form] textarea, [data-contact-form] select";

let wanted = false; // the latest analytics decision
let wantRecording = false; // the latest recording decision (only used while analytics is granted)
let loading: Promise<PostHog | null> | null = null;
let active = false;

function load(): Promise<PostHog | null> {
  loading ??= import("posthog-js")
    .then(({ default: posthog }) => {
      // consent withdrawn while downloading: don't init (init talks to PostHog)
      if (!wanted) { loading = null; return null; }
      posthog.init(TOKEN, {
        api_host: "https://eu.i.posthog.com",
        ui_host: "https://eu.posthog.com",
        person_profiles: "identified_only", // we never identify visitors
        opt_out_capturing_by_default: true, // see the note at the top
        opt_out_persistence_by_default: true,
        autocapture: {
          // the cookie banner/preferences and the "Cookie settings" controls are
          // never captured (otherwise the click that opens the panel or rejects is
          // itself captured and sent just after withdrawal, with the next batch).
          // Setting a list replaces the defaults, so they're repeated here.
          css_selector_ignorelist: [".ph-no-autocapture", "[data-ph-no-autocapture]", "#cc-main", "#cc-main *", "[data-cc-settings]", "[data-cc-settings] *"],
          capture_value_css_selector_allowlist: [], // never send a field's value
        },
        capture_pageview: true, // multi-page site: one pageview per page load
        // replay stays off unless the "recording" category is granted too:
        // startPostHog() turns it on with startSessionRecording()
        disable_session_recording: true,
        session_recording: {
          maskAllInputs: true,
          blockSelector: BLOCK_SELECTOR,
          // never record request/response headers or bodies (the contact form
          // is posted with fetch); an explicit false overrides the project setting
          recordHeaders: false,
          recordBody: false,
        },
      });
      return posthog;
    })
    .catch(() => { loading = null; return null; }); // blocked/offline: analytics must never break the page
  return loading;
}

/** Analytics granted: load + start PostHog (no reload needed), recording
 *  sessions only if `recording` (the "Session recording" category) is granted
 *  too. Call again on every consent change; it applies only what changed. */
export function startPostHog(recording: boolean) {
  wanted = true;
  wantRecording = recording;
  if (!recording) clearReplayStorage(); // at once, even while posthog-js is still loading
  load().then((ph) => {
    if (!ph || !wanted) return;
    if (!active) {
      active = true;
      if (ph.config.advanced_disable_flags) ph.set_config({ advanced_disable_flags: false }); // re-accepted after a withdrawal in this page
      ph.opt_in_capturing({ captureEventName: false }); // also captures this page's pageview
    }
    // read the latest choice, not the one this call was made with
    if (wantRecording && ph.config.disable_session_recording) {
      ph.startSessionRecording(); // still obeys the project's replay settings
    } else if (!wantRecording && !ph.config.disable_session_recording) {
      ph.stopSessionRecording(); // analytics keeps running
      clearReplayStorage();
    }
  });
}

/** Analytics rejected or withdrawn: stop everything and remove what PostHog stored. */
export function stopPostHog() {
  wanted = false;
  wantRecording = false;
  if (loading) {
    loading.then((ph) => {
      if (ph && active) {
        active = false;
        ph.stopSessionRecording();
        ph.opt_out_capturing(); // stops capture + persistence
        // reset() would otherwise reload feature flags for the new anonymous ID: a
        // request after withdrawal. (Not off from the start: remote config, which
        // replay needs, rides on the same switch.)
        ph.set_config({ advanced_disable_flags: true });
        ph.reset(); // drops the anonymous ID, session and queued state
      }
      clearPostHogStorage();
    });
  }
  clearPostHogStorage();
}

/** Delete PostHog's cookies, localStorage and sessionStorage entries. */
export function clearPostHogStorage() {
  clearCookies(PH_KEY);
  removeKeys(() => localStorage, PH_KEY);
  removeKeys(() => sessionStorage, PH_KEY);
}

/** Delete only PostHog's buffered replay data (recording withdrawn, analytics kept). */
function clearReplayStorage() {
  removeKeys(() => sessionStorage, PH_REPLAY_KEY);
}

function removeKeys(getStore: () => Storage, test: RegExp) {
  try {
    const store = getStore();
    Object.keys(store).filter((k) => test.test(k)).forEach((k) => store.removeItem(k));
  } catch { /* storage off: nothing stored */ }
}
