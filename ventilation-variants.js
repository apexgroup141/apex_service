// Pre-approved first-screen variants for the four ventilation pages (owner spec 18.12.2026,
// Apex_H1.json + Apex_Intro.json). A keyword Final URL adds ?va=<code>; the worker swaps the
// H1 and the intro paragraph on the server, so there is no flicker and it works without JS.
// Only these two texts change. Title, description, canonical (clean URL), schema, links,
// photos, buttons and forms stay as they are. No ?va, or any unknown, repeated, empty or
// foreign code, returns the regular page. Text from the URL is never shown.

export const VENTILATION_H1 = {
  "/services/commercial-ventilation": {
    commercial: "Commercial Ventilation Installation",
    exhaust: "Commercial Exhaust Fan Installation",
    tenant: "Ventilation for Tenant Improvements",
    office: "Office Ventilation Installation",
    gym: "Gym Ventilation Installation",
    warehouse: "Warehouse Ventilation Installation",
    studio: "Fitness Studio Ventilation Installation",
    cafe: "Café Ventilation Installation",
    restaurant: "Restaurant Ventilation Installation",
    salon: "Nail Salon Ventilation Installation",
    daycare: "Daycare Ventilation Installation",
    retail: "Retail Store Ventilation Installation"
  },
  "/services/residential-ventilation": {
    home: "Home Ventilation Installation",
    whole: "Whole-House Ventilation Installation",
    fresh: "Fresh Air Ventilation for Your Home",
    install: "Ventilation System Installation"
  },
  "/services/erv-hrv-installation": {
    erv: "ERV Installation in Puget Sound",
    hrv: "HRV Installation in Puget Sound",
    retrofit: "ERV & HRV Retrofits in Puget Sound",
    exchange: "Air Exchanger Installation",
    berv: "Commercial ERV Installation",
    bhrv: "Commercial HRV Installation"
  },
  "/services/commercial-ductwork": {
    duct: "Commercial Ductwork Installation",
    spiral: "Spiral Ductwork Installation",
    exposed: "Exposed Ductwork Installation",
    metal: "Sheet Metal Ductwork Installation"
  }
};

export const VENTILATION_INTRO = {
  "/services/commercial-ventilation": {
    commercial: "Opening a business or reworking an existing space? Apex reviews occupancy, outdoor air and exhaust routes. Send your plans for a preliminary installation estimate.",
    exhaust: "Need a new commercial exhaust fan or a replacement? We check the existing duct route, fan location and access during a free site visit.",
    tenant: "Moving walls for a new tenant? Share your floor plan and bid date so we can review the ventilation changes and price the installation.",
    office: "Adding a conference room or dividing an open office? We check fresh air supply and exhaust paths against your new layout and occupancy.",
    gym: "A busy workout floor needs a clear path for fresh air and exhaust. See how we installed and balanced an ERV for a gym in North Bend.",
    warehouse: "Tell us your ceiling height, dock layout and occupied work areas. We’ll review outdoor air and exhaust options for your warehouse.",
    studio: "Share your class size, peak hours and studio layout. Apex can plan fresh air and exhaust around your workout areas and ceiling height.",
    cafe: "Planning a café or coffee shop? We review outdoor air and general exhaust for seating areas and restrooms. Kitchen hood work needs a separate review.",
    restaurant: "We review fresh air and general exhaust for dining rooms and restrooms. Send your plans for a preliminary estimate. Grease hood systems are outside this scope.",
    salon: "Send your workstation layout and equipment list. We’ll review room ventilation and identify any separate source capture needs before quoting our scope.",
    daycare: "Planning a daycare build-out? Share room sizes, occupancy and hours of use so we can review fresh air routes and equipment access.",
    retail: "Opening a store or changing the sales floor? We review fitting rooms, stock areas and occupied spaces to plan fresh air and exhaust routes."
  },
  "/services/residential-ventilation": {
    home: "Tell us which rooms feel stuffy and when. We’ll check how air enters and leaves your home and explain installation options during a free visit.",
    whole: "Looking for fresh air throughout your home? We compare supply, exhaust and balanced ventilation options based on your layout and available duct routes.",
    fresh: "We check where outdoor air can enter your home, how it will reach occupied rooms and where filters and controls can be serviced.",
    install: "Planning a ventilation system for your home? We’ll check duct routes, equipment access and the rooms you want to serve before preparing a written quote."
  },
  "/services/erv-hrv-installation": {
    erv: "Considering an energy recovery ventilator? We’ll review equipment placement, outdoor air connections and duct runs, then check airflow after installation.",
    hrv: "Apex installs heat recovery ventilators and verifies airflow at startup. Send your floor plan or schedule a free visit to review the duct layout.",
    retrofit: "Adding energy or heat recovery to an existing building? We’ll check available space, duct routes and exterior openings before recommending a retrofit.",
    exchange: "Need a new air exchanger or a replacement? Send a photo of your existing connections or request a free on-site installation estimate.",
    berv: "Planning an ERV for a small business? Share occupancy, operating hours and mechanical drawings. We’ll review the equipment location and duct routes.",
    bhrv: "We review heat recovery ventilation for small commercial spaces. Send your equipment schedule and floor plan for a preliminary installation estimate."
  },
  "/services/commercial-ductwork": {
    duct: "Send your mechanical drawings and bid date. We’ll review the duct layout, connection points and site access to price your commercial installation.",
    spiral: "Planning exposed spiral ducts? We coordinate routes, offsets and grille locations around beams and lighting. Share your ceiling plan for an estimate.",
    exposed: "When ductwork stays visible, alignment matters. We review your open ceiling, existing services and preferred finish before installing the runs.",
    metal: "Need sheet metal ducts installed for a commercial project? Share duct sizes, fittings and ceiling heights so we can review the installation scope."
  }
};

export const VENTILATION_VARIANT_PATHS = Object.keys(VENTILATION_H1);

const MAX_CODE_LENGTH = 16;

// "/services/x/" counts as "/services/x"; anything else must match exactly.
export const ventilationVariantPath = (pathname) => {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return Object.hasOwn(VENTILATION_H1, path) ? path : null;
};

export const resolveVentilationVariant = (url) => {
  const path = ventilationVariantPath(url.pathname);
  if (!path) return null;
  const values = url.searchParams.getAll("va");
  if (values.length !== 1) return null;
  const code = values[0];
  if (!code || code.length > MAX_CODE_LENGTH) return null;
  const h1 = VENTILATION_H1[path];
  const intro = VENTILATION_INTRO[path];
  // Both texts must exist for the same code, or the page keeps its own pair.
  if (!Object.hasOwn(h1, code) || !Object.hasOwn(intro, code)) return null;
  return { path, code, h1: h1[code], intro: intro[code] };
};

const escapeText = (value) =>
  String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const H1_RE = /(<h1\b[^>]*\bdata-va="h1"[^>]*>)[\s\S]*?(<\/h1>)/;
const INTRO_RE = /(<p\b[^>]*\bdata-va="intro"[^>]*>)[\s\S]*?(<\/p>)/;

export const applyVentilationVariant = (html, variant) => {
  if (!variant) return html;
  // Swap both or neither: a page without both markers stays untouched.
  if (!H1_RE.test(html) || !INTRO_RE.test(html)) return html;
  return html
    .replace(H1_RE, (_match, open, close) => `${open}${escapeText(variant.h1)}${close}`)
    .replace(INTRO_RE, (_match, open, close) => `${open}${escapeText(variant.intro)}${close}`);
};
