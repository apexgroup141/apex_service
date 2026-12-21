const header = document.querySelector("[data-header]");
const nav = document.querySelector("[data-nav]");
const toggle = document.querySelector("[data-nav-toggle]");
// Header dropdowns (Ventilation, About). Each button opens its own menu; only one is open at a time.
const submenuToggles = [...document.querySelectorAll("[data-submenu-toggle]")];
// Set while Escape returns focus to a menu button, so that focus does not reopen the menu.
let returningFocusToSubmenu = false;
const areaField = document.querySelector('[data-area-field], input[name="city"]');
const serviceField = document.querySelector('select[name="service"]');
const serviceRadios = document.querySelectorAll('input[type="radio"][name="service"]');
const backdrop = document.createElement("button");

backdrop.className = "nav-backdrop";
backdrop.type = "button";
backdrop.setAttribute("aria-label", "Close navigation");
document.body.append(backdrop);

const syncHeader = () => {
  const shouldBeScrolled = window.scrollY > 18;
  if (header.classList.contains("is-scrolled") === shouldBeScrolled) return;
  header.classList.toggle("is-scrolled", shouldBeScrolled);
};

syncHeader();
window.addEventListener("scroll", syncHeader, { passive: true });

const mobileCtaBar = document.querySelector("[data-mobile-cta-bar]");

if (mobileCtaBar) {
  const firstHero = document.querySelector(".hero, .page-hero, .mini-split-conversion-hero");
  let heroVisible = Boolean(firstHero);
  let fieldFocused = false;
  const syncMobileCtaBar = () => {
    mobileCtaBar.classList.toggle("is-visible", !heroVisible && !fieldFocused);
  };
  const isTextField = (target) => target instanceof Element && target.matches("input, textarea, select");

  if (firstHero && "IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      heroVisible = entry.isIntersecting;
      syncMobileCtaBar();
    }, { rootMargin: "-70px 0px 0px 0px" }).observe(firstHero);
  } else {
    heroVisible = false;
  }

  document.addEventListener("focusin", (event) => {
    if (!isTextField(event.target)) return;
    fieldFocused = true;
    syncMobileCtaBar();
  });
  document.addEventListener("focusout", (event) => {
    if (!isTextField(event.target)) return;
    fieldFocused = false;
    syncMobileCtaBar();
  });
  syncMobileCtaBar();
}

const setNavOpen = (isOpen) => {
  toggle.setAttribute("aria-expanded", String(isOpen));
  toggle.setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
  toggle.classList.toggle("is-active", isOpen);
  nav.classList.toggle("is-open", isOpen);
  header.classList.toggle("is-open", isOpen);
  backdrop.classList.toggle("is-open", isOpen);
  document.body.classList.toggle("nav-lock", isOpen && window.matchMedia("(max-width: 1320px)").matches);
  if (!isOpen) {
    closeSubmenus();
  }
};

toggle.addEventListener("click", () => {
  setNavOpen(toggle.getAttribute("aria-expanded") !== "true");
});

document.querySelectorAll(".has-menu").forEach((item) => {
  let closeTimer;

  item.addEventListener("pointerenter", () => {
    if (window.matchMedia("(max-width: 1320px)").matches) return;
    window.clearTimeout(closeTimer);
    item.classList.add("is-submenu-open");
  });

  item.addEventListener("pointerleave", () => {
    if (window.matchMedia("(max-width: 1320px)").matches) return;
    closeTimer = window.setTimeout(() => {
      item.classList.remove("is-submenu-open");
    }, 320);
  });
});

function setSubmenuOpen(toggleButton, isOpen) {
  toggleButton.closest(".has-menu")?.classList.toggle("is-submenu-open", isOpen);
  toggleButton.setAttribute("aria-expanded", String(isOpen));
}

function closeSubmenus(except) {
  submenuToggles.forEach((toggleButton) => {
    if (toggleButton !== except) setSubmenuOpen(toggleButton, false);
  });
}

submenuToggles.forEach((toggleButton) => {
  toggleButton.addEventListener("click", () => {
    const isOpen = toggleButton.getAttribute("aria-expanded") !== "true";
    closeSubmenus(toggleButton);
    setSubmenuOpen(toggleButton, isOpen);
  });
  toggleButton.addEventListener("focus", () => {
    // Keyboard focus opens the menu on desktop; a mouse click toggles it instead.
    if (returningFocusToSubmenu || window.matchMedia("(max-width: 1320px)").matches || !toggleButton.matches(":focus-visible")) return;
    closeSubmenus(toggleButton);
    setSubmenuOpen(toggleButton, true);
  });
  // Leaving the menu with Tab closes it on desktop.
  toggleButton.closest(".has-menu")?.addEventListener("focusout", (event) => {
    if (window.matchMedia("(max-width: 1320px)").matches) return;
    if (!event.currentTarget.contains(event.relatedTarget)) setSubmenuOpen(toggleButton, false);
  });
});

nav.addEventListener("click", (event) => {
  if (!event.target.closest("a")) return;
  setNavOpen(false);
});

backdrop.addEventListener("click", () => {
  setNavOpen(false);
});

document.addEventListener("click", (event) => {
  submenuToggles.forEach((toggleButton) => {
    if (!toggleButton.closest(".has-menu")?.contains(event.target)) setSubmenuOpen(toggleButton, false);
  });
  if (nav.classList.contains("is-open") && !header.contains(event.target)) setNavOpen(false);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    const openToggle = submenuToggles.find((toggleButton) => toggleButton.getAttribute("aria-expanded") === "true");
    if (openToggle) {
      // Escape closes the open dropdown first and returns focus to its button.
      setSubmenuOpen(openToggle, false);
      returningFocusToSubmenu = true;
      openToggle.focus({ preventScroll: true });
      returningFocusToSubmenu = false;
      return;
    }
    setNavOpen(false);
  }
});

window.addEventListener("resize", () => {
  if (!window.matchMedia("(max-width: 1320px)").matches) document.body.classList.remove("nav-lock");
});

document.querySelectorAll(".area-list li, .area-group li").forEach((item) => {
  if (item.querySelector("a")) return;
  const areaName = item.textContent.trim();
  if (!areaName) return;

  const link = document.createElement("a");
  link.href = `/get-estimate?area=${encodeURIComponent(areaName)}`;
  link.textContent = areaName;
  link.className = "area-picker-link";
  item.textContent = "";
  item.append(link);
});

const params = new URLSearchParams(window.location.search);
// Site links put area/service/offer after "#" (one crawlable URL); old ?query links still work.
// The form writes the visitor's later changes (furnace, urgent) into the "#" part, so the "#"
// value wins: a reload or a step back keeps what the visitor chose, not what the link said.
new URLSearchParams((window.location.hash || "").slice(1)).forEach((value, key) => {
  params.set(key, value);
});
const selectedArea = params.get("area");
const selectedService = params.get("service");
const estimateServiceAliases = {
  "Furnace repair or replacement": "Furnace service",
  "Furnace replacement": "Furnace service",
  "Furnace installation": "Furnace service",
  "AC installation": "AC service",
  "AC replacement": "AC service",
  "Air conditioning": "AC service",
  "Mini split installation": "Mini-split installation",
  "Mini-Split Installation": "Mini-split installation",
  "AC repair or installation": "AC service",
  Maintenance: "Repair and maintenance"
};
const normalizedSelectedService = estimateServiceAliases[selectedService] || selectedService;

// Time-limited offers carry data-offer-ends (the first day they are gone, Pacific time).
// The page hides them on its own once that day comes, so an old date never stays up.
document.querySelectorAll("[data-offer-ends]").forEach((offer) => {
  const ends = Date.parse(`${offer.dataset.offerEnds}T00:00:00-08:00`);
  if (Number.isFinite(ends) && Date.now() >= ends) offer.remove();
});

// The winter offers end with January 31, 2027 (Pacific). After that an old link adds no offer note.
const winterOffersActive = Date.now() < Date.parse("2027-02-01T00:00:00-08:00");
// "Send us your quote" links open the estimate form with a note the owner sees in Telegram.
const offerNotes = {
  "second-opinion": "Second opinion: I already have a quote from another company.",
  "winter-furnace": "Winter offer: gas furnace replacement from $2,500 (96% high-efficiency from $3,500).",
  "winter-heat-pump": "Winter offer: $500 off a new heat pump installation.",
  "winter-mini-split": "Winter offer: $500 off a new mini-split installation.",
  "winter-500": "Winter offer: $500 off a new heat pump or mini-split installation.",
  "no-heat-furnace": "No heat: I need a furnace replacement as soon as possible."
};
// The quote upload is open from the start on second-opinion links; elsewhere one tap opens it.
const quoteUpload = document.querySelector("[data-quote-upload]");
const quoteToggle = document.querySelector("[data-quote-toggle]");
const openQuoteUpload = () => {
  if (!quoteUpload) return;
  quoteUpload.hidden = false;
  if (quoteToggle) quoteToggle.hidden = true;
};
if (params.get("offer") === "second-opinion") openQuoteUpload();
quoteToggle?.addEventListener("click", () => {
  openQuoteUpload();
  quoteUpload?.querySelector("input")?.focus();
});
const furnaceNotes = {
  works: "Furnace: it still works. I'd like a price for a replacement."
};
// ?urgent=no-heat links (the furnace page's "No heat?" block) tick the urgent box.
const urgentField = document.querySelector("[data-urgent-field]");
if (urgentField && params.get("urgent") === "no-heat") urgentField.checked = true;
const offerNoteField = document.querySelector('textarea[name="notes"]');
const linkedOffer = params.get("offer") || "";
const pageNote = (winterOffersActive || !linkedOffer.startsWith("winter-") ? offerNotes[linkedOffer] : "") || furnaceNotes[params.get("furnace")];
if (offerNoteField && pageNote && !offerNoteField.value) {
  offerNoteField.value = pageNote;
}
const googleAdsLeadDestination = "AW-18358155203/eht5CKv_lvgcEMPv7LFE";
// Same rule as the tag snippet in scripts/build.mjs: previews and local servers send no conversions.
const isLiveSite = /(^|\.)apexgroupwa\.com$/i.test(window.location.hostname);
// Real-visitor page speed to GA4 (assets/web-vitals-report.js). import() is asynchronous and does not
// block rendering; it starts now rather than on "load" so visitors who leave a slow page early still count.
if (isLiveSite) import("/assets/web-vitals-report.js").catch(() => {});
const googleAdsLeadPendingKey = "apex_google_ads_lead_pending";
const googleAdsUserDataKey = "apex_google_ads_user_data";
const openAiLeadSentKey = "apex_openai_lead_sent";

// Ad-click attribution for lead records. The latest tagged visit wins and lasts 30 days;
// arriving from another site without tags (organic search, a referral) ends it, so a new
// lead is never credited to an old ad click.
const attributionKey = "apex_lead_attribution";
const attributionMaxAgeMs = 30 * 24 * 60 * 60 * 1000;
const attributionParams = { gclid: "gclid", gbraid: "gbraid", wbraid: "wbraid", utm_source: "utm_source", utm_medium: "utm_medium", utm_campaign: "utm_campaign", utm_content: "utm_content", utm_term: "utm_term", oppref: "oppref", oa_oppref: "oa_oppref", lpv: "lp_variant" };
// The Meta ad's furnace-page variant. Kept with the ad's tags only: on its own (an internal link to
// the form) it never replaces or starts an attribution.
const apexOfferValues = ["standard", "efficient", "urgent", "compare"];

const pageAttribution = (() => {
  const params = new URLSearchParams(window.location.search);
  const found = {};
  Object.entries(attributionParams).forEach(([param, field]) => {
    const value = params.get(param);
    // An unexpanded placeholder such as {oppref} (or %7Boppref%7D) is not a click.
    if (value && !/[{}]|%7[BD]/i.test(value)) found[field] = value.slice(0, field.startsWith("utm_") ? 150 : 512);
  });
  if (!Object.keys(found).length) return null;
  const apexOffer = String(params.get("apex_offer") || "").trim().toLowerCase();
  if (apexOfferValues.includes(apexOffer)) found.apex_offer = apexOffer;
  return { ...found, attributed_at: new Date().toISOString() };
})();

try {
  if (pageAttribution) {
    window.localStorage.setItem(attributionKey, JSON.stringify(pageAttribution));
  } else if (document.referrer) {
    const referrerHost = new URL(document.referrer).hostname.replace(/^www\./, "");
    if (referrerHost !== window.location.hostname.replace(/^www\./, "")) {
      window.localStorage.removeItem(attributionKey);
    }
  }
} catch {
  // Attribution is optional; forms keep working without storage.
}

const currentAttribution = () => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(attributionKey) || "null");
    if (stored && Date.now() - Date.parse(stored.attributed_at) <= attributionMaxAgeMs) return stored;
  } catch {
    // Fall back to the tags on this page.
  }
  return pageAttribution;
};

// GA4 gets only the city or the ZIP, never the street address the lead itself keeps.
// Free-text values with digits (a house number) are left out.
const analyticsLeadArea = (payload) => {
  const city = String(payload.city || "").trim();
  if (city && !/\d/.test(city)) return city.slice(0, 60);
  const zip = String(payload.zip || "").trim().match(/^\d{5}/)?.[0];
  if (zip) return `WA ${zip}`;
  const area = String(payload.area || "").trim();
  return area && !/\d/.test(area) ? area.slice(0, 60) : "";
};

const newSubmissionId = () => {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`;
};

// Enhanced conversions: Google matches a lead to its ad click by the SHA-256 of the
// normalized email and phone. Only these hashes reach the confirmation page.
const sha256Hex = async (value) => {
  const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

// Waits for the hashes at most 300 ms after a confirmed lead, so enhanced conversions can
// never hold up the redirect; without them the conversion still counts by click id.
const rememberUserData = async (pendingUserData) => {
  try {
    const timeout = new Promise((resolve) => window.setTimeout(() => resolve(null), 300));
    const userData = await Promise.race([pendingUserData, timeout]);
    if (userData) window.sessionStorage.setItem(googleAdsUserDataKey, JSON.stringify(userData));
  } catch {
    // Storage blocked or hashing failed: skip enhanced data only.
  }
};

const normalizeEmail = (email) => {
  const value = String(email || "").trim().toLowerCase();
  const parts = value.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return "";
  const [local, domain] = parts;
  return domain === "gmail.com" || domain === "googlemail.com" ? `${local.replace(/\./g, "")}@${domain}` : value;
};

const normalizePhone = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return "";
};

const hashUserData = async (payload) => {
  try {
    if (!window.crypto?.subtle || typeof TextEncoder !== "function") return null;
    const email = normalizeEmail(payload.email);
    const phone = normalizePhone(payload.phone);
    const userData = {};
    if (email) userData.sha256_email_address = await sha256Hex(email);
    if (phone) userData.sha256_phone_number = await sha256Hex(phone);
    return Object.keys(userData).length ? userData : null;
  } catch {
    return null;
  }
};

// Shared by every lead form: one submission id per filled form (so a resubmit is not a
// second lead) and the current attribution.
window.apexLeadContext = {
  decorate(payload, form) {
    if (form && !form.dataset.submissionId) form.dataset.submissionId = newSubmissionId();
    payload.submission_id = form?.dataset.submissionId || newSubmissionId();
    const attribution = currentAttribution();
    if (attribution) payload.attribution = attribution;
    return payload;
  },
  // Hashing starts with the request and is stored only after a confirmed lead.
  hashUserData,
  rememberUserData,
  // The stored campaign tags (no personal data), for pages that report where a visit came from.
  attribution: () => currentAttribution()
};

const trackEvent = (eventName, eventData = {}, callback = null, callbackTimeout = 1300) => {
  let callbackCalled = false;
  const runCallback = () => {
    if (callbackCalled || typeof callback !== "function") return;
    callbackCalled = true;
    callback();
  };

  const eventPayload = { ...eventData };
  if (typeof callback === "function") {
    eventPayload.event_callback = runCallback;
    eventPayload.event_timeout = Math.max(0, callbackTimeout - 100);
  }

  if (typeof window.gtag === "function") {
    window.gtag("event", eventName, eventPayload);
  } else {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: eventName,
      ...eventPayload
    });
  }

  if (typeof callback === "function") {
    window.setTimeout(runCallback, callbackTimeout);
  }
};

// Meta Pixel + Conversions API (meta-events.js). The pixel (loaded in <head> on the live site
// only) and the worker get the same event_name and event_id, so Meta counts each event once.
// Nothing is sent after Global Privacy Control or the "do not share" choice on /privacy.
// Lead is never sent from here: the worker reports it after the server accepted the lead, and
// the thank-you page gives the pixel the same event_id.
const metaLeadSentKey = "apex_meta_lead_sent";
window.apexMeta = {
  track(eventName, customData = {}) {
    if (window.apexAdsOptOut) return;
    const eventId = `${eventName.toLowerCase()}_${newSubmissionId()}`.replace(/[^A-Za-z0-9_-]/g, "");
    try {
      if (typeof window.fbq === "function") window.fbq("track", eventName, customData, { eventID: eventId });
    } catch {
      // The pixel is optional.
    }
    // The worker drops this outside the live site unless META_TEST_EVENT_CODE is set.
    window.fetch("/api/meta-event", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_name: eventName,
        event_id: eventId,
        event_source_url: `${window.location.origin}${window.location.pathname}`,
        ...(customData.contact_method ? { contact_method: customData.contact_method } : {})
      }),
      keepalive: true
    }).catch(() => {});
  },
  // Browser copy of the server's Lead, after the server accepted the lead: same event_id (the
  // submission id), once per tab.
  leadConfirmed(submissionId) {
    try {
      if (!submissionId || submissionId === "1" || window.apexAdsOptOut || typeof window.fbq !== "function") return;
      if (window.sessionStorage.getItem(metaLeadSentKey) === submissionId) return;
      window.fbq("track", "Lead", {}, { eventID: submissionId });
      window.sessionStorage.setItem(metaLeadSentKey, submissionId);
    } catch {
      // Measurement is optional.
    }
  }
};

// ViewContent: service pages, their ad landing pages and the price calculators, once per page view.
if (window.apexMetaViewContent) window.apexMeta.track("ViewContent", window.apexMetaViewContent);

// Contact: a tap on a phone, email or text link. Not a lead. One listener for the whole page
// (links added later count too); a double tap within 3 seconds counts once.
let lastMetaContact = { href: "", at: 0 };
document.addEventListener("click", (event) => {
  const link = event.target instanceof Element ? event.target.closest('a[href^="tel:"], a[href^="mailto:"], a[href^="sms:"]') : null;
  if (!link) return;
  const href = link.getAttribute("href") || "";
  const now = Date.now();
  if (lastMetaContact.href === href && now - lastMetaContact.at < 3000) return;
  lastMetaContact = { href, at: now };
  const method = href.startsWith("tel:") ? "phone" : href.startsWith("mailto:") ? "email" : "sms";
  window.apexMeta.track("Contact", { contact_method: method });
}, true);

// /privacy: "Do not share my activity with Meta for advertising" (and undo).
document.querySelectorAll("[data-ads-choice]").forEach((button) => {
  const status = document.querySelector("[data-ads-choice-status]");
  const show = () => {
    if (!status) return;
    const gpc = navigator.globalPrivacyControl === true;
    const optedOut = /(?:^|;\s*)apex_ads_optout=1(?:;|$)/.test(document.cookie);
    status.textContent = gpc
      ? "Your browser sends Global Privacy Control, so this site does not share your activity with Meta."
      : optedOut
        ? "Done: this site does not share your activity on this browser with Meta."
        : "This site currently shares page views, phone/email taps and form confirmations with Meta, as described above.";
  };
  show();
  button.addEventListener("click", () => {
    const optOut = button.dataset.adsChoice === "opt-out";
    document.cookie = optOut
      ? "apex_ads_optout=1; Max-Age=31536000; Path=/; SameSite=Lax; Secure"
      : "apex_ads_optout=; Max-Age=0; Path=/; SameSite=Lax; Secure";
    window.apexAdsOptOut = optOut || navigator.globalPrivacyControl === true;
    show();
  });
});

// Spam protection shared by every lead form: Cloudflare Turnstile in its invisible mode
// (it shows a checkbox only when Cloudflare needs one), the hidden honeypot field and the
// time the form took. The script loads on the first touch of a form, never on page load.
// outcome() turns a refused submission into what the visitor sees; only { ok: true } from the
// server is a lead, so a held or refused submission never fires a conversion.
window.apexLeadGuard = (() => {
  const formSelector = "[data-lead-form], [data-instant-lead], [data-yard-form]";
  const forms = new WeakMap();
  const RETRY_MESSAGE = "The quick security check did not finish. Your details are still in the form: please press the button again. If it keeps failing, call (253) 282-1126.";
  let configPromise = null;
  let scriptPromise = null;

  const loadConfig = () => {
    configPromise ||= fetch("/api/lead-guard/config")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("config"))))
      .catch(() => {
        configPromise = null;
        return { failed: true };
      });
    return configPromise;
  };

  const loadTurnstile = () => {
    scriptPromise ||= new Promise((resolve, reject) => {
      if (window.turnstile) { resolve(window.turnstile); return; }
      window.apexTurnstileLoaded = () => resolve(window.turnstile);
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=apexTurnstileLoaded";
      script.async = true;
      script.defer = true;
      script.onerror = () => {
        // A network hiccup: forget this attempt so the next press loads the script again.
        script.remove();
        scriptPromise = null;
        reject(new Error("Turnstile did not load"));
      };
      document.head.append(script);
    });
    return scriptPromise;
  };

  const stateFor = (form) => {
    let state = forms.get(form);
    if (!state) {
      state = { startedAt: Date.now(), attempt: 1, token: "", widgetId: null, needsInteraction: false, waiters: [], rendering: null };
      forms.set(form, state);
    }
    return state;
  };

  const settle = (state, token) => {
    state.token = token;
    state.waiters.splice(0).forEach((resolve) => resolve(token));
  };

  const ensureHoneypot = (form) => {
    if (form.querySelector('input[name="company"]')) return;
    const label = document.createElement("label");
    label.className = "form-honeypot";
    label.setAttribute("aria-hidden", "true");
    label.textContent = "Company";
    const input = document.createElement("input");
    input.name = "company";
    input.tabIndex = -1;
    input.autocomplete = "off";
    label.append(input);
    form.append(label);
  };

  const render = (form) => {
    const state = stateFor(form);
    state.rendering ||= loadConfig().then(async (config) => {
      if (config?.failed) throw new Error("Lead guard config unavailable");
      if (!config?.turnstileSiteKey) return false;
      const turnstile = await loadTurnstile();
      let box = form.querySelector("[data-lead-guard-widget]");
      if (!box) {
        box = document.createElement("div");
        box.className = "lead-guard-widget";
        box.dataset.leadGuardWidget = "";
        const anchor = form.querySelector(".form-status") || form.querySelector('button[type="submit"]');
        if (anchor) anchor.before(box);
        else form.append(box);
      }
      state.widgetId = turnstile.render(box, {
        sitekey: config.turnstileSiteKey,
        appearance: "interaction-only",
        size: "flexible",
        "refresh-expired": "auto",
        callback: (token) => { state.needsInteraction = false; settle(state, token); },
        "expired-callback": () => { state.token = ""; },
        "error-callback": () => { settle(state, ""); return true; },
        "before-interactive-callback": () => { state.needsInteraction = true; },
        "after-interactive-callback": () => { state.needsInteraction = false; }
      });
      return true;
    }).catch(() => {
      state.rendering = null;
      return false;
    });
    return state.rendering;
  };

  const prepare = (form) => {
    if (!form) return;
    stateFor(form);
    ensureHoneypot(form);
    render(form);
  };

  // The token, waiting at most waitMs in all for Turnstile to finish in the background.
  // Without a token the server answers with a retry, so a slow check never loses the lead.
  const token = async (form, waitMs = 6000) => {
    const state = stateFor(form);
    const deadline = new Promise((resolve) => window.setTimeout(() => resolve(null), waitMs));
    const enabled = await Promise.race([render(form), deadline]);
    if (enabled === false) return "";
    if (state.token) return state.token;
    if (state.needsInteraction) return "";
    const waited = await Promise.race([new Promise((resolve) => state.waiters.push(resolve)), deadline]);
    return waited || state.token || "";
  };

  // Adds the token, the honeypot value, the elapsed time and the attempt number. Throws
  // (with userMessage) while Cloudflare is waiting for the visitor to tick its checkbox.
  const protect = async (payload, form) => {
    if (!form) return payload;
    prepare(form);
    const state = stateFor(form);
    payload.turnstile_token = await token(form);
    if (!payload.turnstile_token && state.needsInteraction) {
      const error = new Error("Security check pending");
      error.userMessage = "Please complete the quick security check above, then press the button again.";
      throw error;
    }
    payload.company = form.querySelector('input[name="company"]')?.value || payload.company || "";
    payload.form_elapsed_ms = Date.now() - state.startedAt;
    payload.verification_attempt = state.attempt;
    return payload;
  };

  // A Turnstile token works once: after any answer that was not a lead, get a fresh one.
  const reset = (form) => {
    const state = forms.get(form);
    if (!state) return;
    state.token = "";
    if (state.widgetId !== null && window.turnstile) {
      try { window.turnstile.reset(state.widgetId); } catch {}
    }
  };

  // { kind: "held" | "retry" | "error", message } for a response that was not { ok: true }.
  const outcome = (form, response, result, fallback) => {
    reset(form);
    if (result?.held) return { kind: "held", message: String(result.message || "Thanks, we received your request. If it is urgent, call (253) 282-1126.") };
    if (result?.retry === "verification") {
      const state = forms.get(form);
      if (state) state.attempt += 1;
      return { kind: "retry", message: state?.needsInteraction ? "Please complete the quick security check above, then press the button again." : RETRY_MESSAGE };
    }
    if (response?.status === 400 && result?.error) return { kind: "error", message: String(result.error) };
    if (response?.status === 429 && result?.error) return { kind: "error", message: String(result.error) };
    return { kind: "error", message: fallback };
  };

  ["focusin", "pointerdown"].forEach((type) => {
    document.addEventListener(type, (event) => {
      const form = event.target instanceof Element ? event.target.closest(formSelector) : null;
      if (form) prepare(form);
    }, { passive: true });
  });

  return { prepare, protect, outcome, reset };
})();

if (window.location.pathname === "/thank-you" || window.location.pathname === "/thank-you.html") {
  // Meta Lead (browser copy): the worker already sent it to the Conversions API when it accepted
  // the lead, with the submission id as event_id. Same id here, once per tab, so a reload or a
  // second copy never counts twice. A held (possible spam) lead never reaches this page.
  try {
    window.apexMeta.leadConfirmed(window.sessionStorage.getItem(googleAdsLeadPendingKey));
  } catch {
    // Measurement is optional; the confirmation page works without it.
  }

  // OpenAI Ads: one lead_created per lead the server accepted, read from the same marker as the
  // Google conversion below. The submission id is the event_id, so OpenAI drops repeats, and the
  // per-tab note stops a reload from sending it again. No contact details are sent.
  try {
    const pendingLead = window.sessionStorage.getItem(googleAdsLeadPendingKey);
    if (pendingLead && typeof window.oaiq === "function" && window.sessionStorage.getItem(openAiLeadSentKey) !== pendingLead) {
      const measureArgs = ["measure", "lead_created", { type: "customer_action" }];
      if (pendingLead !== "1") measureArgs.push({ event_id: pendingLead });
      window.oaiq(...measureArgs);
      window.sessionStorage.setItem(openAiLeadSentKey, pendingLead);
    }
  } catch {
    // Measurement is optional; the confirmation page works without it.
  }

  try {
    // The marker holds the submission id, sent as transaction_id so Google Ads
    // counts one conversion per lead even if the tag fires twice.
    const pendingLead = window.sessionStorage.getItem(googleAdsLeadPendingKey);
    if (pendingLead && isLiveSite && typeof window.gtag === "function") {
      try {
        const userData = JSON.parse(window.sessionStorage.getItem(googleAdsUserDataKey) || "null");
        if (userData) window.gtag("set", "user_data", userData);
      } catch {
        // A bad entry only drops enhanced data; the conversion below still fires.
      }
      const conversion = { send_to: googleAdsLeadDestination };
      if (pendingLead !== "1") conversion.transaction_id = pendingLead;
      window.gtag("event", "conversion", conversion);
      window.sessionStorage.removeItem(googleAdsLeadPendingKey);
    }
    window.sessionStorage.removeItem(googleAdsUserDataKey);
  } catch {
    // Keep the confirmation page usable if session storage is unavailable.
  }

  // Instant estimates reveal the planning range here, after the contact details were sent.
  const estimateResult = document.querySelector("[data-estimate-result]");
  try {
    const result = JSON.parse(window.sessionStorage.getItem("apex_instant_estimate_result") || "null");
    if (estimateResult && result?.lines?.length) {
      estimateResult.querySelector("[data-estimate-title]").textContent = String(result.title || "Your planning range");
      estimateResult.querySelector("[data-estimate-lines]").replaceChildren(...result.lines.slice(0, 4).map((line) => {
        const item = document.createElement("li");
        item.textContent = String(line);
        return item;
      }));
      estimateResult.hidden = false;
    }
  } catch {
    // Without a stored range the page shows the plain confirmation.
  }
}

// Service-page pricing blocks (data-service-pricing). Prices and payments are read from the HTML
// the worker rendered (service-pricing.js); no personal data is sent.
const servicePricingParams = (element) => {
  const block = element.closest("[data-service-pricing]");
  if (!block) return {};
  const card = element.closest("[data-price-tier]");
  const priceText = (card || block).querySelector("[data-price-key]")?.textContent || "";
  const startingPrice = Number(priceText.replace(/[^\d]/g, "")) || undefined;
  const payment = Number((card || block).querySelector("[data-monthly-payment]")?.dataset.monthlyPayment) || undefined;
  const params = {
    service_type: block.dataset.servicePricing,
    placement: "service_pricing",
    equipment_tier: card?.dataset.priceTier,
    starting_price: startingPrice,
    currency: startingPrice ? "USD" : undefined,
    monthly_payment: payment,
    financing_term_months: payment ? 84 : undefined,
    financing_provider: payment ? "acorn_finance" : undefined
  };
  return Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined));
};

document.querySelectorAll("[data-service-pricing]").forEach((block) => {
  // Lowest price in the block, and its payment when payments are shown.
  const blockParams = () => {
    const cards = [...block.querySelectorAll("[data-price-tier]")].map((card) => servicePricingParams(card.querySelector("[data-price-key]") || card));
    const cheapest = cards.filter((card) => card.starting_price).sort((a, b) => a.starting_price - b.starting_price)[0] || servicePricingParams(block);
    const { equipment_tier: _tier, ...params } = cheapest;
    return params;
  };
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      trackEvent("service_pricing_view", blockParams());
    }, { threshold: 0.35 });
    observer.observe(block);
  }
  block.addEventListener("click", (event) => {
    const link = event.target.closest("a[href]");
    if (!link) return;
    if (link.matches("[data-financing-link]")) trackEvent("financing_click", { ...servicePricingParams(link), financing_provider: "acorn_finance" });
    else if (link.matches("[data-service-calculator]")) trackEvent("service_calculator_click", { ...blockParams(), destination_url: link.href });
  });
});

document.querySelectorAll('a[href]').forEach((link) => {
  let destination;
  try {
    destination = new URL(link.href, window.location.href);
  } catch {
    return;
  }

  if (destination.origin !== window.location.origin || destination.pathname !== "/get-estimate") return;

  link.addEventListener("click", (event) => {
    const eventData = {
      button_text: link.textContent.trim(),
      cta_location:
        link.dataset.ctaLocation ||
        (link.closest("header") ? "header" : link.closest("footer") ? "footer" : "page"),
      destination_url: destination.href,
      page_location: window.location.href,
      // Get Free Estimate in a pricing block: the same event, with the card's price (no new event).
      ...servicePricingParams(link)
    };
    const opensSeparately =
      event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target === "_blank";

    if (opensSeparately) {
      trackEvent("estimate_button_click", eventData);
      return;
    }

    event.preventDefault();
    trackEvent("estimate_button_click", eventData, () => {
      window.location.href = destination.href;
    });
  });
});

if (selectedArea && areaField) {
  areaField.value = selectedArea;
  areaField.closest("label")?.classList.add("is-prefilled");
}

if (normalizedSelectedService && serviceField) {
  serviceField.value = normalizedSelectedService;
}

if (normalizedSelectedService && serviceRadios.length) {
  const matchingService = [...serviceRadios].find((radio) => radio.value === normalizedSelectedService);
  if (matchingService) matchingService.checked = true;
}

// Furnace page: the 80% / 96% / not-sure link a visitor taps is remembered for this tab, so the
// header or mobile-bar estimate button opens the form with the same choice.
const furnaceChoiceKey = "apex_furnace_choice";
const furnaceChoices = ["80", "96", "unsure"];
const rememberFurnaceChoice = (value) => {
  if (!furnaceChoices.includes(value)) return;
  try {
    window.sessionStorage.setItem(furnaceChoiceKey, value);
  } catch {
    // The form still opens with the link's own choice.
  }
};
const rememberedFurnaceChoice = () => {
  try {
    const value = window.sessionStorage.getItem(furnaceChoiceKey);
    return furnaceChoices.includes(value) ? value : "";
  } catch {
    return "";
  }
};
document.addEventListener("click", (event) => {
  const link = event.target instanceof Element ? event.target.closest("[data-furnace-choice-link]") : null;
  if (link) rememberFurnaceChoice(link.dataset.furnaceChoiceLink);
}, true);

// Estimate form modes, by service and the urgent box (the ventilation modes below set their own
// titles): furnace replacement (free estimate, 80% / 96% choice), urgent no heat (call button
// above the form), and repair ($50 diagnostic, credited toward the repair). All fields always show.
let renderEstimateMode = () => {};
const furnaceChoiceGroup = document.querySelector("[data-furnace-choice]");
if (furnaceChoiceGroup) {
  const estimateTitle = document.querySelector("[data-estimate-title]");
  const estimateEyebrow = document.querySelector("[data-estimate-eyebrow]");
  const serviceNote = document.querySelector("[data-service-mode-note]");
  const urgentCall = document.querySelector("[data-urgent-call]");
  const freeVisit = document.querySelector("[data-free-visit]");
  const submitButton = document.querySelector("[data-estimate-submit]");
  const notesField = document.querySelector("[data-notes-field]");
  const furnaceRadios = [...furnaceChoiceGroup.querySelectorAll('input[name="furnace_type"]')];
  const modeDefaults = {
    title: estimateTitle?.textContent || "",
    eyebrow: estimateEyebrow?.textContent || "",
    submit: submitButton?.textContent || ""
  };
  const installServices = ["Heat pump installation", "Mini-split installation", "Furnace service", "Ventilation"];
  const repairServices = ["Repair and maintenance", "Heat pump repair"];
  const linkedApexOffer = apexOfferValues.includes(params.get("apex_offer")) ? params.get("apex_offer") : "";
  const linkedFurnace = params.get("furnace") || "";

  // Keeps the visitor's changes in the address, so a reload or a step back shows the same form.
  const saveFormState = (key, value) => {
    try {
      const state = new URLSearchParams((window.location.hash || "").slice(1));
      state.set(key, value);
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#${state.toString()}`);
    } catch {
      // The form works without it.
    }
  };

  const initialChoice = furnaceChoices.includes(linkedFurnace)
    ? linkedFurnace
    : rememberedFurnaceChoice() || (linkedApexOffer === "efficient" ? "96" : linkedApexOffer === "standard" ? "80" : "");
  const initialRadio = furnaceRadios.find((radio) => radio.value === initialChoice);
  if (initialRadio) initialRadio.checked = true;
  if (linkedApexOffer === "compare") openQuoteUpload();

  renderEstimateMode = () => {
    const service = [...serviceRadios].find((radio) => radio.checked)?.value || "";
    const isVentilation = service === "Ventilation";
    const isFurnace = service === "Furnace service";
    const isRepair = repairServices.includes(service);
    const urgent = Boolean(urgentField?.checked) && !isVentilation;

    furnaceChoiceGroup.hidden = !isFurnace;
    if (freeVisit) freeVisit.hidden = !installServices.includes(service);
    if (urgentCall) urgentCall.hidden = !urgent;
    if (isVentilation) {
      if (serviceNote) serviceNote.hidden = true;
      if (submitButton) submitButton.textContent = modeDefaults.submit;
      return;
    }

    let title = modeDefaults.title;
    let eyebrow = modeDefaults.eyebrow;
    let note = "";
    let submit = modeDefaults.submit;
    if (isFurnace) {
      eyebrow = "Furnace replacement estimate";
      title = "Get Your Free Furnace Replacement Estimate";
    } else if (isRepair) {
      eyebrow = "HVAC service request";
      title = "Request HVAC Service";
      note = "$50 diagnostic visit. We credit it toward your repair when Apex does the work.";
      submit = "Request Service";
    }
    if (urgent) {
      eyebrow = "Urgent request";
      if (isFurnace) title = "No Heat? Get Your Furnace Replaced Within 24 Hours";
    }
    if (estimateTitle) estimateTitle.textContent = title;
    if (estimateEyebrow) estimateEyebrow.textContent = eyebrow;
    if (serviceNote) {
      serviceNote.textContent = note;
      serviceNote.hidden = !note;
    }
    if (submitButton) submitButton.textContent = submit;
  };

  furnaceRadios.forEach((radio) => radio.addEventListener("change", () => {
    rememberFurnaceChoice(radio.value);
    saveFormState("furnace", radio.value);
  }));
  // Unticking "urgent" also takes out the urgent text the link put in the notes; anything the
  // visitor typed stays.
  const urgentNote = offerNotes["no-heat-furnace"];
  urgentField?.addEventListener("change", () => {
    if (!urgentField.checked && notesField?.value.includes(urgentNote)) {
      notesField.value = notesField.value.replace(urgentNote, "").replace(/^\s+/, "");
    }
    saveFormState("urgent", urgentField.checked ? "no-heat" : "");
    if (!urgentField.checked && params.get("offer") === "no-heat-furnace") saveFormState("offer", "");
    renderEstimateMode();
  });
  furnaceChoiceGroup.querySelector("[data-repair-switch]")?.addEventListener("click", () => {
    const repair = [...serviceRadios].find((radio) => radio.value === "Repair and maintenance");
    if (!repair) return;
    repair.checked = true;
    repair.dispatchEvent(new Event("change", { bubbles: true }));
    repair.focus();
  });
}

// Ventilation pages link here with #service=<slug>; any of them may add intent=plans to open the
// plans upload. Only these known slugs change the form. Any other value leaves the ordinary form.
// Slugs match ventilationServices in scripts/site-navigation.mjs.
const ventilationModes = {
  "Residential Ventilation": {
    slug: "residential-ventilation",
    notes: "Which rooms are affected, and when do you notice it?",
    uploadHint: "Attach plans, equipment specifications or photos of the rooms and existing equipment."
  },
  "ERV & HRV Installation": {
    slug: "erv-hrv-installation",
    eyebrow: "Ventilation estimate",
    title: "Request a Ventilation Estimate",
    // Homes and businesses both ask for ERV/HRV, so the sidebar does not speak to homeowners only.
    bothAudiences: true,
    notes: "Home or business, existing equipment and any model you are considering.",
    uploadHint: "Attach plans, equipment specifications or photos of the space and existing equipment."
  },
  "Commercial Ventilation": {
    slug: "commercial-ventilation",
    commercial: true,
    notes: "Space type, approximate area, peak occupancy and opening date.",
    uploadHint: "Attach mechanical plans, a floor plan or site photos."
  },
  "Commercial Ductwork": {
    slug: "commercial-ductwork",
    commercial: true,
    notes: "Ceiling height, scope, plan revision and bid date.",
    uploadHint: "Attach mechanical drawings, a reflected ceiling plan or site photos."
  }
};
const ventilationTypeBySlug = Object.fromEntries(Object.entries(ventilationModes).map(([type, mode]) => [mode.slug, type]));
// Older ductwork-page link for HRV questions.
ventilationTypeBySlug["HRV ventilation"] = "ERV & HRV Installation";
const ventilationRadio = document.querySelector("[data-ventilation-choice]");
const ventilationSelect = document.querySelector("[data-ventilation-select]");

if (ventilationRadio && ventilationSelect && typeof ventilationSelect.value === "string") {
  const ventilationTypeField = document.querySelector("[data-ventilation-type]");
  const estimateTitle = document.querySelector("[data-estimate-title]");
  const estimateEyebrow = document.querySelector("[data-estimate-eyebrow]");
  const estimateModeIntro = document.querySelector("[data-estimate-mode-intro]");
  const urgentChoice = document.querySelector("[data-urgent-choice]");
  const notesField = document.querySelector("[data-notes-field]");
  const uploadLabel = document.querySelector("[data-upload-label]");
  const uploadHint = document.querySelector("[data-upload-hint]");
  const homeOnly = document.querySelectorAll("[data-home-only]");
  const commercialOnly = document.querySelectorAll("[data-commercial-only]");
  const freeVisit = document.querySelector("[data-free-visit]");
  const standardWarranty = document.querySelectorAll("[data-standard-warranty]");
  const ventilationWarranty = document.querySelectorAll("[data-ventilation-warranty]");
  const whyEyebrow = document.querySelector("[data-why-eyebrow]");
  const financingEyebrow = document.querySelector("[data-financing-eyebrow]");
  const areaText = document.querySelector("[data-area-text]");
  // Same limits as quote-files.js on the server. No CAD formats.
  const planFileLimits = "Please remove unrelated personal information. PDF, Word, JPG, PNG, WebP, GIF or HEIC files. Up to 5 files, 10 MB each.";
  const defaults = {
    whyEyebrow: whyEyebrow?.textContent || "",
    financingEyebrow: financingEyebrow?.textContent || "",
    areaText: areaText?.textContent || "",
    title: estimateTitle?.textContent || "",
    eyebrow: estimateEyebrow?.textContent || "",
    notes: notesField?.getAttribute("placeholder") || "",
    uploadLabel: uploadLabel?.textContent || "",
    uploadHint: uploadHint?.textContent || "",
    toggle: quoteToggle?.textContent || ""
  };
  const plansIntent = params.get("intent") === "plans";

  const renderVentilationMode = () => {
    const isVentilation = ventilationRadio.checked;
    const mode = isVentilation ? ventilationModes[ventilationSelect.value] : null;
    const commercial = Boolean(mode?.commercial);
    if (ventilationTypeField) ventilationTypeField.hidden = !isVentilation;
    ventilationSelect.required = isVentilation;
    if (estimateTitle) estimateTitle.textContent = commercial ? "Request a Project Estimate" : mode?.title || defaults.title;
    if (estimateEyebrow) estimateEyebrow.textContent = commercial ? "Commercial project estimate" : mode?.eyebrow || defaults.eyebrow;
    if (estimateModeIntro) {
      estimateModeIntro.textContent = commercial ? "Tell us about the space, location and timing." : "";
      estimateModeIntro.hidden = !commercial;
    }
    // "No heat right now" belongs to heating requests only.
    if (urgentChoice) urgentChoice.hidden = isVentilation;
    if (isVentilation && urgentField) urgentField.checked = false;
    // Only the placeholder changes: anything already typed in the notes stays.
    if (notesField) notesField.setAttribute("placeholder", mode?.notes || defaults.notes);
    homeOnly.forEach((section) => { section.hidden = commercial; });
    commercialOnly.forEach((section) => { section.hidden = !commercial; });
    // The free site visit is for installation estimates; it is shown for ventilation requests only.
    if (freeVisit) freeVisit.hidden = !isVentilation;
    // The 10-year labor warranty is not promised for ventilation work until terms are confirmed.
    standardWarranty.forEach((item) => { item.hidden = isVentilation; });
    ventilationWarranty.forEach((item) => { item.hidden = !isVentilation; });
    const both = Boolean(mode?.bothAudiences);
    if (whyEyebrow) whyEyebrow.textContent = both ? "Why customers choose Apex" : defaults.whyEyebrow;
    if (financingEyebrow) financingEyebrow.textContent = both ? "Financing for homeowners" : defaults.financingEyebrow;
    if (areaText) areaText.textContent = both ? "Homes and businesses across Pierce, King and Thurston Counties." : defaults.areaText;
    // Ventilation requests attach plans and photos (the label the owner sees in Telegram too).
    if (uploadLabel) uploadLabel.textContent = isVentilation ? "Project plans & photos" : defaults.uploadLabel;
    if (uploadHint) {
      uploadHint.textContent = isVentilation
        ? `${mode?.uploadHint || "Attach plans, equipment specifications or site photos."} ${planFileLimits}`
        : defaults.uploadHint;
    }
    if (quoteToggle) quoteToggle.textContent = isVentilation ? "Have plans or site photos? Attach them" : defaults.toggle;
    if (isVentilation && plansIntent) openQuoteUpload();
    renderEstimateMode();
  };

  const linkedType = ventilationTypeBySlug[selectedService];
  if (linkedType) {
    ventilationRadio.checked = true;
    ventilationSelect.value = linkedType;
  }
  serviceRadios.forEach((radio) => radio.addEventListener("change", renderVentilationMode));
  ventilationSelect.addEventListener("change", renderVentilationMode);
  renderVentilationMode();
}

const leadForm = document.querySelector("[data-lead-form]");

if (leadForm) {
  const status = leadForm.querySelector("[data-form-status]");
  const submitButton = leadForm.querySelector('button[type="submit"]');
  const phoneField = leadForm.querySelector("[data-phone-field]");
  const endpoint = leadForm.dataset.endpoint || "/api/lead";
  let submissionInProgress = false;
  let leadEventSent = false;

  const getPhoneDigits = () => {
    let digits = (phoneField?.value || "").replace(/\D/g, "");
    if (digits.length > 10 && digits.startsWith("1")) {
      digits = digits.slice(1);
    }
    return digits.slice(0, 10);
  };

  const formatPhone = (digits) => {
    if (digits.length <= 3) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  };

  const setFormStatus = (message, type = "") => {
    status.textContent = message;
    status.classList.toggle("is-success", type === "success");
    status.classList.toggle("is-error", type === "error");
  };

  phoneField?.addEventListener("input", () => {
    const digits = getPhoneDigits();
    phoneField.value = formatPhone(digits);
    phoneField.setCustomValidity(digits.length === 10 ? "" : "Enter a 10-digit US phone number.");
  });

  leadForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (submissionInProgress || leadEventSent) return;

    const phoneDigits = getPhoneDigits();
    if (phoneField) {
      phoneField.setCustomValidity(phoneDigits.length === 10 ? "" : "Enter a 10-digit US phone number.");
    }

    if (!leadForm.reportValidity()) {
      setFormStatus("Please complete all required fields with a valid email and phone number.", "error");
      return;
    }

    const quoteFiles = [...(leadForm.querySelector("[data-quote-files]")?.files || [])];
    if (quoteFiles.length > 5 || quoteFiles.some((file) => file.size > 10 * 1024 * 1024)) {
      setFormStatus("Please attach up to 5 files, 10 MB each. A phone photo is enough.", "error");
      return;
    }
    // Same file types as the server accepts (quote-files.js), so a wrong file is caught before sending.
    if (quoteFiles.some((file) => !/\.(pdf|docx?|jpe?g|png|webp|gif|heic|heif)$/i.test(file.name) && !/^image\//i.test(file.type))) {
      setFormStatus("Please attach PDF, Word or image files (JPG, PNG, HEIC).", "error");
      return;
    }

    setFormStatus("Sending request...");
    submissionInProgress = true;
    submitButton.disabled = true;

    const payload = Object.fromEntries(new FormData(leadForm).entries());
    // "Ventilation" is a group: the lead records the exact project type picked under it.
    if (payload.service === "Ventilation" && ventilationModes[payload.ventilation_type]) {
      payload.service = payload.ventilation_type;
    }
    delete payload.ventilation_type;
    // The furnace choice belongs to furnace requests only; the ad variant travels in attribution.
    if (payload.service !== "Furnace service" || !furnaceChoices.includes(payload.furnace_type)) delete payload.furnace_type;
    if (quoteUpload && !quoteUpload.hidden) payload.quote_compare = "yes";
    const firstName = String(payload.first_name || "").trim();
    const lastName = String(payload.last_name || "").trim();
    if (firstName || lastName) {
      payload.name = `${firstName} ${lastName}`.trim();
    }
    if (payload.zip) {
      payload.area = [payload.address, payload.city, `WA ${payload.zip}`].filter(Boolean).join(", ");
    }
    if (Object.hasOwn(payload, "notes")) {
      payload.message = payload.notes;
    }
    payload.phone = `+1${phoneDigits}`;
    delete payload.quote_files;
    if (quoteFiles.length) payload.quote_files_count = quoteFiles.length;
    window.apexLeadContext.decorate(payload, leadForm);
    const pendingUserData = window.apexLeadContext.hashUserData(payload);

    try {
      await window.apexLeadGuard.protect(payload, leadForm);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const result = await response.json().catch(() => null);

      if (!response.ok || result?.ok !== true) {
        const outcome = window.apexLeadGuard.outcome(leadForm, response, result, "Could not send the request. Please call or email us directly.");
        if (outcome.kind === "held") {
          // Saved for review only, not a confirmed lead: the visitor stays on this page.
          leadEventSent = true;
          setFormStatus(outcome.message, "success");
          return;
        }
        const error = new Error("Request failed");
        error.userMessage = outcome.message;
        throw error;
      }

      leadEventSent = true;
      // No personal data: the service, the area (city or ZIP), and the furnace, urgency and ad
      // variant the owner also sees in Telegram.
      trackEvent(
        "generate_lead",
        Object.fromEntries(Object.entries({
          lead_service: payload.service || "",
          lead_area: analyticsLeadArea(payload),
          furnace_type: payload.furnace_type,
          lead_urgent: payload.urgent === "yes" ? "yes" : undefined,
          apex_offer: payload.attribution?.apex_offer,
          page_location: window.location.href
        }).filter(([, value]) => value !== undefined))
      );
      try {
        window.sessionStorage.setItem(googleAdsLeadPendingKey, payload.submission_id || "1");
      } catch {
        // Continue to the confirmation page if session storage is unavailable.
      }
      // The lead is already saved; the quote follows it to Telegram. A failed upload
      // still opens the thank-you page, and the owner's message says a quote was attached.
      if (quoteFiles.length && payload.submission_id) {
        setFormStatus("Uploading your files...");
        const upload = new FormData();
        upload.append("ref", payload.submission_id);
        quoteFiles.forEach((file) => upload.append("files", file, file.name));
        await window.fetch("/api/lead-files", { method: "POST", body: upload }).catch(() => null);
      }
      await window.apexLeadContext.rememberUserData(pendingUserData);
      window.location.href = "/thank-you";
    } catch (error) {
      submissionInProgress = false;
      submitButton.disabled = false;
      setFormStatus(error?.userMessage || "Could not send the request. Please call or email us directly.", "error");
    }
  });
}

document.querySelectorAll('a[href^="tel:"]').forEach((link) => {
  link.addEventListener("click", (event) => {
    const phone = link.getAttribute("href")?.replace("tel:", "") || "";
    const href = link.href;

    event.preventDefault();
    trackEvent(
      "phone_click",
      {
        phone_number: phone,
        phone_label: link.textContent.trim(),
        page_location: window.location.href
      },
      () => {
        window.location.href = href;
      }
    );

    const payload = JSON.stringify({
      phone,
      label: link.textContent.trim(),
      page: window.location.href
    });

    if (navigator.sendBeacon) {
      navigator.sendBeacon("/api/call-click", new Blob([payload], { type: "application/json" }));
      return;
    }

    fetch("/api/call-click", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true
    }).catch(() => {});
  });
});
