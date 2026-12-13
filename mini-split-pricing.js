// Good = the simplest installation for that zone count; its lower bound equals the "From" price on
// /services/mini-splits (service-pricing.js). Upper bounds and Better/Best are unchanged since 12.2026.
export const MINI_SPLIT_PRICE_RANGES = {
  "1": { good: "$4,000–$6,000", better: "$6,000–$7,000", best: "$7,000+" },
  "2": { good: "$6,000–$8,000", better: "$8,000–$9,500", best: "$9,500–$11,000" },
  "3": { good: "$7,500–$9,500", better: "$9,500–$11,000", best: "$11,000–$13,000" },
  "4_plus": { good: "From $10,000", better: "From $13,000", best: "From $15,000" }
};

export const getMiniSplitPriceRanges = (zones) => MINI_SPLIT_PRICE_RANGES[zones] || null;
