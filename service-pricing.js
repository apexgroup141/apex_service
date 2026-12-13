// Starting prices on the service pages (/services/mini-splits, /services/heat-pumps,
// /services/furnaces) and the home page. Change a price here only: the worker writes it into
// every element marked data-price-key, the schema lowPrice and the monthly payment examples.
// The instant estimates start at these prices (mini-split-pricing.js, HEAT_PUMP_PRICES; a test keeps them equal).
import { FINANCING_CONFIG, calculateMonthlyPayment } from "./financing.js";

export const SERVICE_PRICING = Object.freeze({
  mini_split: Object.freeze({
    single_zone: Object.freeze({ name: "Single-Zone Mini Split", price: 4000 }),
    two_zone: Object.freeze({ name: "Two-Zone Mini Split", price: 6000 }),
    three_zone: Object.freeze({ name: "Three-Zone Mini Split", price: 7500 }),
    four_zone_plus: Object.freeze({ name: "Four-Zone & Larger Systems", price: 10000 })
  }),
  heat_pump: Object.freeze({
    essential: Object.freeze({ name: "Essential", price: 6500 }),
    comfort: Object.freeze({ name: "Comfort", price: 8000 }),
    premium: Object.freeze({ name: "Premium", price: 10000 })
  }),
  // Winter offer prices apply until offerEnds (the first day the offer is gone, Pacific time),
  // then the regular price comes back on its own, with its monthly payment.
  furnace: Object.freeze({
    standard: Object.freeze({ name: "Standard Furnace Replacement", price: 3500, offerPrice: 2500, offerEnds: "2027-02-01" }),
    premium: Object.freeze({ name: "Premium / High-Efficiency Furnace", price: 4500, offerPrice: 3500, offerEnds: "2027-02-01" })
  })
});

// One illustrative term on service pages; the instant estimates let visitors switch 36/60/84.
export const SERVICE_PAYMENT_TERM_MONTHS = FINANCING_CONFIG.defaultTermMonths;

// Payments show on service pages only when both switches in financing.js are on.
export const servicePaymentsEnabled = (config = FINANCING_CONFIG) => config.showMonthlyPayments !== false && config.showServicePagePayments === true;

const offerActive = (tier, now) => {
  if (!tier.offerPrice || !tier.offerEnds) return false;
  const ends = Date.parse(`${tier.offerEnds}T00:00:00-08:00`);
  return Number.isFinite(ends) && now.getTime() < ends;
};

export const startingPrice = (service, tierId, now = new Date()) => {
  const tier = SERVICE_PRICING[service]?.[tierId];
  if (!tier) return null;
  return offerActive(tier, now) ? tier.offerPrice : tier.price;
};

export const serviceMinPrice = (service, now = new Date()) => {
  const tiers = Object.keys(SERVICE_PRICING[service] || {});
  return tiers.length ? Math.min(...tiers.map((tierId) => startingPrice(service, tierId, now))) : null;
};

export const startingMonthlyPayment = (price) => calculateMonthlyPayment(price, FINANCING_CONFIG.illustrativeAPR, SERVICE_PAYMENT_TERM_MONTHS);

const dollars = (value) => `$${value.toLocaleString("en-US")}`;
const escapeAttr = (value) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

// "mini_split.min" is the lowest starting price of the service.
const priceForKey = (key, now) => {
  const [service, tierId] = key.split(".");
  return tierId === "min" ? serviceMinPrice(service, now) : startingPrice(service, tierId, now);
};

export const serviceFinancingNote = (service, withId = true) =>
  `<p class="service-financing-note"${withId ? ` id="${escapeAttr(service.replace(/_/g, "-"))}-financing-terms"` : ""}>*Estimated monthly payments are for illustrative purposes only and are based on the displayed starting price, ${SERVICE_PAYMENT_TERM_MONTHS} monthly payments, an assumed ${FINANCING_CONFIG.illustrativeAPR}% APR, $0 down, and no origination fees. Actual rates, terms, fees, loan amounts, and monthly payments may vary and are subject to credit approval. Acorn Finance is not a lender. <a href="/rebates-financing">Financing details</a></p>`;

// Server-side rendering of the pricing markers, so prices and payments are in the HTML that
// search engines and visitors get (no JavaScript, no layout shift).
//   <strong data-price-key="heat_pump.comfort">From $8,000</strong>  → "From $X" (data-price-format="amount" → "$X")
//   <!-- SERVICE_PAYMENT:heat_pump.comfort -->                      → "Est. $129/mo with financing*"
//   <!-- SERVICE_FINANCING_NOTE:heat_pump -->                       → the conditions under the cards
//   data-payment-headline / data-payment-stat                        → payment text, or the generic text kept in the HTML
//   schema "lowPrice" on a page with data-service-pricing             → the current lowest starting price
export const renderServicePricing = (html, now = new Date(), config = FINANCING_CONFIG) => {
  if (!html.includes("data-price-key") && !html.includes("SERVICE_PAYMENT") && !html.includes("data-service-pricing")) return html;
  const payments = servicePaymentsEnabled(config);
  let output = html.replace(/(<(strong|span)\b[^>]*\bdata-price-key="([a-z_]+\.[a-z_]+)"[^>]*>)[^<]*(<\/\2>)/g, (match, open, _tag, key, close) => {
    const price = priceForKey(key, now);
    if (!price) return match;
    return `${open}${/data-price-format="amount"/.test(open) ? dollars(price) : `From ${dollars(price)}`}${close}`;
  });
  output = output.replace(/<!-- SERVICE_PAYMENT:([a-z_]+)\.([a-z_]+) -->/g, (match, service, tierId) => {
    const price = startingPrice(service, tierId, now);
    if (!payments || !price) return "";
    const payment = startingMonthlyPayment(price);
    return `<p class="service-price-monthly" data-monthly-payment="${payment}">Est. <strong>${dollars(payment)}/mo</strong> with financing<a href="#${service.replace(/_/g, "-")}-financing-terms" aria-label="See financing conditions">*</a></p>`;
  });
  // The first note on a page carries the id the asterisks link to.
  const noted = new Set();
  output = output.replace(/<!-- SERVICE_FINANCING_NOTE:([a-z_]+) -->/g, (match, service) => {
    if (!payments || !SERVICE_PRICING[service]) return "";
    const first = !noted.has(service);
    noted.add(service);
    return serviceFinancingNote(service, first);
  });
  // Headings and stat-band items keep their generic HTML text unless payments are on.
  output = output.replace(/(<(h2|strong)\b[^>]*\bdata-payment-(headline|stat)="([a-z_]+)\.([a-z_]+)"[^>]*>)[^<]*(<\/\2>)/g, (match, open, _tag, kind, service, tierId, close) => {
    const price = startingPrice(service, tierId, now);
    if (!payments || !price) return match;
    const payment = dollars(startingMonthlyPayment(price));
    return `${open}${kind === "headline" ? `Est. ${payment}/mo with Financing*` : `Est. ${payment}/mo*`}${close}`;
  });
  const service = output.match(/data-service-pricing="([a-z_]+)"/)?.[1];
  const low = service ? serviceMinPrice(service, now) : null;
  if (low) output = output.replace(/("offers":\{"@type":"AggregateOffer","priceCurrency":"USD","lowPrice":)\d+/, `$1${low}`);
  return output;
};
