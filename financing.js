// Monthly payment examples shown in both instant estimates (/instant-estimate/mini-split and
// /instant-estimate/heat-pump). Change the rate, terms or link here only.
// The rate is an illustration, not an offer: Acorn Finance's own published example is $10,000 at
// 8.94% for 84 months with $0 fees = about $161/mo. Re-check Acorn's terms before changing dates.
export const FINANCING_CONFIG = Object.freeze({
  // false hides every monthly payment example (term switch, card payments, payment notes) and
  // keeps the prices and the Check Financing Offers button. Use it if Acorn asks to change the text.
  showMonthlyPayments: true,
  // Payment examples on the service pages (service-pricing.js). Off until the owner confirms the
  // wording meets Acorn's requirements; they also need showMonthlyPayments on.
  showServicePagePayments: false,
  provider: "Acorn Finance",
  providerId: "acorn_finance",
  illustrativeAPR: 8.94,
  defaultTermMonths: 84,
  availableTermsMonths: Object.freeze([36, 60, 84]),
  downPayment: 0,
  originationFee: 0,
  // Apex's existing Acorn partner link (dealer code UK5SN). Acorn documents no loan-amount
  // parameter for this link, so the amount is not passed.
  financingUrl: "https://www.acornfinance.com/pre-qualify/?d=UK5SN&utm_medium=web_pre_qual_banner",
  // The date the example and the partner link were checked against Apex's Acorn partner page.
  // Lender-wide APR ranges and maximum terms are deliberately not shown on the site.
  termsVerifiedDate: "2026-12-12"
});

// Standard amortized payment, rounded up to the next whole dollar.
// Throws on anything that is not a usable amount, rate or whole number of months.
export const calculateMonthlyPayment = (principal, apr, months) => {
  if (typeof principal !== "number" || !Number.isFinite(principal) || principal < 0) throw new RangeError("principal must be a non-negative number");
  if (typeof apr !== "number" || !Number.isFinite(apr) || apr < 0) throw new RangeError("apr must be a non-negative number");
  if (!Number.isInteger(months) || months <= 0) throw new RangeError("months must be a positive whole number");
  const monthlyRate = apr / 100 / 12;
  const payment = monthlyRate === 0
    ? principal / months
    : principal * monthlyRate / (1 - Math.pow(1 + monthlyRate, -months));
  // Avoid 161.0000000001 becoming 162.
  return Math.ceil(Math.round(payment * 100) / 100);
};

// "$5,000–$6,000" → {min: 5000, max: 6000}; "$7,000+" and "From $11,000" → {min, max: null}.
export const parsePriceRange = (range) => {
  const numbers = String(range || "").match(/\$[\d,]+/g)?.map((value) => Number(value.replace(/[$,]/g, ""))) || [];
  if (!numbers.length) return null;
  return { min: numbers[0], max: numbers.length > 1 ? numbers[1] : null };
};

const dollars = (value) => `$${value.toLocaleString("en-US")}`;

// Payment for both ends of a price range. Open-ended ranges get a "From" payment.
export const monthlyPaymentRange = (range, months, apr = FINANCING_CONFIG.illustrativeAPR) => {
  const parsed = typeof range === "string" ? parsePriceRange(range) : range;
  if (!parsed) return null;
  const financed = (amount) => Math.max(0, amount - FINANCING_CONFIG.downPayment) + FINANCING_CONFIG.originationFee;
  const min = calculateMonthlyPayment(financed(parsed.min), apr, months);
  const max = parsed.max === null ? null : calculateMonthlyPayment(financed(parsed.max), apr, months);
  return { min, max, months, apr, label: max === null ? `From ${dollars(min)}/mo` : `${dollars(min)}–${dollars(max)}/mo` };
};
