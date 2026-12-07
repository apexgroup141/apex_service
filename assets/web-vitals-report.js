// Real-visitor page speed (Core Web Vitals) sent to GA4.
// Loaded by script.js after the page has finished loading, so it never delays rendering.
// The rating is part of the event name (cwv_lcp_good, cwv_lcp_poor, ...) so the counts can be
// read per landing page and device without registering custom dimensions in GA4.
// These events are not key events and are not imported into Google Ads.
import { onCLS, onINP, onLCP } from "/assets/web-vitals-5.3.0.js";

const send = ({ name, value, rating, id }) => {
  if (typeof window.gtag !== "function") return;
  window.gtag("event", `cwv_${name.toLowerCase()}_${rating.replace("-", "_")}`, {
    value: name === "CLS" ? Math.round(value * 1000) : Math.round(value),
    metric_id: id,
    non_interaction: true
  });
};

onLCP(send);
onINP(send);
onCLS(send);
