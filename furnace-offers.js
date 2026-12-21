// Meta ad variants of the furnace page: /services/furnaces?apex_offer=<standard|efficient|urgent|compare>.
//
// One page, one canonical URL. The worker swaps only the first screen (H1, short line, note and
// the hero buttons) and points the page's generic estimate links at the form with the matching
// choice. Copy comes from this file only; nothing from the URL is ever written into the page.
// Unknown or missing values give the regular page. A variant is never stored in shared caches.
//
// Prices come from service-pricing.js, the same source as the price cards, so the hero and the
// cards change together. The winter offer ends with the furnace prices' offerEnds date (the first
// day it is gone, Pacific time); after that the variants keep working without the expired
// promises (no offer price, no free ecobee).
import { SERVICE_PRICING, startingPrice } from "./service-pricing.js";

export const FURNACE_PAGE = "/services/furnaces";
export const APEX_OFFERS = Object.freeze(["standard", "efficient", "urgent", "compare"]);
export const FURNACE_OFFER_ENDS = SERVICE_PRICING.furnace.standard.offerEnds;
// Midnight at the start of offerEnds in Pacific Standard Time (February has no daylight time).
export const FURNACE_OFFER_ENDS_AT = Date.parse(`${FURNACE_OFFER_ENDS}T00:00:00-08:00`);
export const furnaceOfferActive = (now = new Date()) => now.getTime() < FURNACE_OFFER_ENDS_AT;

const PHONE_HREF = "tel:+12532821126";
const PHONE_LABEL = "Call (253) 282-1126";

// Form links use "#" like every other estimate link on the site (scripts/build.mjs), so search
// engines see one /get-estimate URL. script.js reads the values from the fragment.
export const furnaceFormHref = (params) => `/get-estimate#${params}`;
const FORM = {
  standard: furnaceFormHref("service=Furnace%20replacement&furnace=80&apex_offer=standard"),
  efficient: furnaceFormHref("service=Furnace%20replacement&furnace=96&apex_offer=efficient"),
  urgent: furnaceFormHref("service=Furnace%20replacement&urgent=no-heat&offer=no-heat-furnace&apex_offer=urgent"),
  compare: furnaceFormHref("service=Furnace%20replacement&offer=second-opinion&apex_offer=compare")
};

const dollars = (value) => `$${Number(value).toLocaleString("en-US")}`;

export const apexOfferCopy = (id, now = new Date()) => {
  const active = furnaceOfferActive(now);
  const standardPrice = dollars(startingPrice("furnace", "standard", now));
  const premiumPrice = dollars(startingPrice("furnace", "premium", now));
  switch (id) {
    case "standard":
      return active
        ? {
            h1: `Gas Furnace Replacement From ${standardPrice} Installed`,
            sub: "80% AFUE • Up to 90,000 BTU • Permit included",
            note: "Like-for-like replacement using your existing ductwork, venting and gas line.",
            cta: "Get My Free Estimate",
            href: FORM.standard,
            secondary: { label: PHONE_LABEL, href: PHONE_HREF }
          }
        : {
            h1: "Gas Furnace Replacement in Puget Sound",
            sub: "Free in-home estimate • Written quote • 10-year labor warranty",
            note: "",
            cta: "Get My Free Estimate",
            href: FORM.standard,
            secondary: { label: PHONE_LABEL, href: PHONE_HREF }
          };
    case "efficient":
      return active
        ? {
            h1: `96% Gas Furnace From ${premiumPrice} Installed`,
            sub: "Free ecobee smart thermostat • Permit included",
            note: "Any venting or condensate drain changes your home needs are listed in your written estimate.",
            cta: "Get My 96% Furnace Estimate",
            href: FORM.efficient,
            secondary: { label: PHONE_LABEL, href: PHONE_HREF }
          }
        : {
            h1: "96% High-Efficiency Gas Furnace Replacement",
            sub: "Free in-home estimate • Written quote • 10-year labor warranty",
            note: "",
            cta: "Get My 96% Furnace Estimate",
            href: FORM.efficient,
            secondary: { label: PHONE_LABEL, href: PHONE_HREF }
          };
    case "urgent":
      return {
        h1: "No Heat? Get Your Furnace Replaced Within 24 Hours",
        sub: "Fast gas furnace replacement within 24 hours of your request for standard like-for-like installations.",
        note: "",
        cta: PHONE_LABEL,
        href: PHONE_HREF,
        urgentPrimary: true,
        secondary: { label: "Get a Free Estimate", href: FORM.urgent }
      };
    case "compare":
      return {
        h1: "Already Have a Furnace Quote?",
        sub: "Send us your estimate and get a written comparison from Apex.",
        note: "We reply with our written comparison. Installation timing is set after you approve an estimate.",
        cta: "Compare My Quote",
        href: FORM.compare,
        secondary: { label: PHONE_LABEL, href: PHONE_HREF }
      };
    default:
      return null;
  }
};

export const resolveApexOffer = (url, now = new Date()) => {
  if (url.pathname.replace(/\/+$/, "") !== FURNACE_PAGE) return null;
  const id = String(url.searchParams.get("apex_offer") || "").trim().toLowerCase();
  if (!APEX_OFFERS.includes(id)) return null;
  return { id, ...apexOfferCopy(id, now) };
};

const escapeText = (value) =>
  String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const replaceMarked = (html, tag, slot, value) =>
  html.replace(
    new RegExp(`(<${tag}\\b[^>]*\\bdata-lpv="${slot}"[^>]*>)[\\s\\S]*?(</${tag}>)`),
    (_match, open, close) => `${open}${escapeText(value)}${close}`
  );

const replaceRegion = (html, name, value) =>
  html.replace(new RegExp(`<!-- ${name} -->[\\s\\S]*?<!-- /${name} -->`), () => `<!-- ${name} -->${value}<!-- /${name} -->`);

export const renderHeroActions = (variant) => {
  const primaryClass = variant.urgentPrimary ? "button primary furnace-hero-urgent" : "button primary";
  const secondaryClass = "button secondary furnace-hero-secondary";
  return `<div class="page-actions furnace-hero-actions"><a class="${primaryClass}" href="${escapeText(variant.href)}" data-lpv="cta" data-cta-location="hero_${variant.id}">${escapeText(variant.cta)}</a><a class="${secondaryClass}" href="${escapeText(variant.secondary.href)}" data-cta-location="hero_${variant.id}_secondary">${escapeText(variant.secondary.label)}</a></div>`;
};

// Estimate links that carry no furnace choice of their own (header, mobile bar, text links at the
// bottom). In a variant they open the form with the variant's choice, so nothing is lost.
const GENERIC_FURNACE_FORM_LINK = /href="\/get-estimate(?:[#?]service=Furnace%20(?:replacement|service))?"/g;

export const applyApexOffer = (html, variant) => {
  if (!variant) return html;
  let result = replaceMarked(html, "h1", "h1", variant.h1);
  result = replaceMarked(result, "p", "sub", variant.sub);
  result = replaceRegion(result, "FURNACE_HERO_ACTIONS", renderHeroActions(variant));
  result = replaceRegion(result, "FURNACE_HERO_NOTE", variant.note ? `<p class="furnace-hero-note">${escapeText(variant.note)}</p>` : "");
  if (!variant.urgentPrimary) {
    result = result.replace(GENERIC_FURNACE_FORM_LINK, `href="${escapeText(variant.href)}"`);
  } else {
    result = result.replace(GENERIC_FURNACE_FORM_LINK, `href="${escapeText(variant.secondary.href)}"`);
  }
  return result.replace(/<html\b([^>]*)>/, (_match, attrs) => `<html${attrs} data-apex-offer="${escapeText(variant.id)}">`);
};

// Time-limited blocks carry data-offer-ends="YYYY-MM-DD" (the first day they are gone, Pacific).
// The server hides expired ones in the HTML it sends, so they never flash; script.js removes
// them too for pages served without the worker.
export const hideExpiredOffers = (html, now = new Date()) =>
  html.replace(/<([a-z][a-z0-9]*)\b([^>]*\bdata-offer-ends="(\d{4}-\d{2}-\d{2})"[^>]*)>/gi, (match, tag, attrs, date) => {
    const ends = Date.parse(`${date}T00:00:00-08:00`);
    if (!Number.isFinite(ends) || now.getTime() < ends || /\shidden(\s|=|$)/.test(attrs)) return match;
    return `<${tag}${attrs} hidden>`;
  });
