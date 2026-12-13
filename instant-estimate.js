import { MINI_SPLIT_PRICE_RANGES, getMiniSplitPriceRanges } from "./mini-split-pricing.js";
import { FINANCING_CONFIG, calculateMonthlyPayment, monthlyPaymentRange, parsePriceRange } from "./financing.js";

export const PRICE_RANGES = MINI_SPLIT_PRICE_RANGES;
export const getPriceRanges = getMiniSplitPriceRanges;
export const CALCULATOR_VERSION = "v2";
const GOOGLE_ADS_LEAD_PENDING_KEY = "apex_google_ads_lead_pending";
const ESTIMATE_RESULT_KEY = "apex_instant_estimate_result";
const LEAD_TRACKED_KEY = "apex_instant_estimate_lead_tracked";

// The planning range is also shown on the confirmation page after a request was sent.
const rememberEstimateResult = (title, lines) => {
  try { if (lines.length) window.sessionStorage.setItem(ESTIMATE_RESULT_KEY, JSON.stringify({ title, lines })); } catch {}
};

// generate_lead fires once per accepted submission, even if the visitor clicks again or comes back.
const leadAlreadyTracked = (submissionId) => {
  try { return Boolean(submissionId) && window.sessionStorage.getItem(LEAD_TRACKED_KEY) === submissionId; } catch { return false; }
};
const markLeadTracked = (submissionId) => {
  try { if (submissionId) window.sessionStorage.setItem(LEAD_TRACKED_KEY, submissionId); } catch {}
};

const FALLBACK_ERROR = "Could not send the request. Please call or email us directly.";

// A submission the server did not accept as a lead (see apexLeadGuard in script.js).
// error.held means it was saved for review: the visitor is told it was received, and no
// conversion fires because the thank-you page is never opened.
const refusal = (form, response, result) => {
  const outcome = window.apexLeadGuard?.outcome(form, response, result, FALLBACK_ERROR) || { kind: "error", message: FALLBACK_ERROR };
  const error = new Error("Request failed");
  error.held = outcome.kind === "held";
  error.userMessage = outcome.message;
  return error;
};

// Older instant_estimate_* events, kept so earlier GA4 reports stay comparable.
// Reports once when the contact form is on screen and when typing starts, and on each call-link tap.
const watchContactForm = (contact, leadForm, track, systemType) => {
  if (contact.dataset.watched) return;
  contact.dataset.watched = "1";
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      track("instant_estimate_contact_view", { system_type: systemType });
    }, { threshold: 0.4 });
    observer.observe(leadForm);
  }
  leadForm.addEventListener("input", () => track("instant_estimate_form_start", { system_type: systemType }), { once: true });
  contact.querySelector("[data-instant-call]")?.addEventListener("click", () => track("instant_estimate_call_click", { system_type: systemType }));
};

const root = typeof document === "undefined" ? null : document.querySelector("[data-instant-estimate]");

// Each lower bound equals that level's "From" price on /services/heat-pumps (service-pricing.js);
// upper bounds are unchanged since 12.2026.
export const HEAT_PUMP_PRICES = {
  essential: "$6,500–$13,000",
  comfort: "$8,000–$16,000",
  premium: "$10,000–$20,000"
};

// Result cards. Names and descriptions are the ones the calculators already used.
const MINI_SPLIT_TIERS = [
  { id: "good", kicker: "Good", name: "Value Option", description: "Reliable heating and cooling with a focus on keeping the initial project cost lower." },
  { id: "better", kicker: "Better", name: "Comfort & Efficiency", description: "A strong balance of efficiency, comfort, quiet operation and overall value." },
  { id: "best", kicker: "Best", name: "Premium Performance", description: "Premium equipment options for homeowners who prioritize efficiency, quiet operation and advanced comfort." }
];
const HEAT_PUMP_TIERS = [
  { id: "essential", kicker: "Essential", name: "Essential", description: "Reliable modern heating and cooling." },
  { id: "comfort", kicker: "Comfort", name: "Comfort", description: "Better efficiency, quiet operation and comfort." },
  { id: "premium", kicker: "Premium", name: "Premium", description: "Maximum efficiency and system control." }
];

// The price options one set of answers shows. Prices come only from mini-split-pricing.js and
// HEAT_PUMP_PRICES; an unknown zone count shows the single-zone starting point.
export const estimateOptions = (calculatorType, answers = {}) => {
  if (calculatorType === "heat_pump") return HEAT_PUMP_TIERS.map((tier) => ({ ...tier, range: HEAT_PUMP_PRICES[tier.id], selectable: true }));
  const ranges = getPriceRanges(answers.zones);
  if (!ranges) {
    const start = MINI_SPLIT_PRICE_RANGES["1"].good.match(/\$[\d,]+/)[0];
    return [{ id: "starting_point", kicker: "Starting point", name: "Complete Mini-Split System", description: "The right number of zones is confirmed at your free on-site assessment.", range: `From ${start}`, selectable: false }];
  }
  return MINI_SPLIT_TIERS.map((tier) => ({ ...tier, range: ranges[tier.id], selectable: true }));
};

// Lowest and highest installed price across the chosen option, or across every option shown.
// max is null when the top of the range is open ("$7,000+", "From $11,000").
export const priceBounds = (options, selectedId) => {
  const chosen = options.filter((option) => option.id === selectedId);
  const parsed = (chosen.length ? chosen : options).map((option) => parsePriceRange(option.range)).filter(Boolean);
  if (!parsed.length) return null;
  return {
    min: Math.min(...parsed.map((range) => range.min)),
    max: parsed.some((range) => range.max === null) ? null : Math.max(...parsed.map((range) => range.max))
  };
};

// One line for Telegram and D1: every range shown, with its monthly example at the chosen term.
export const estimateSummary = (options, termMonths, apr = FINANCING_CONFIG.illustrativeAPR) => {
  const ranges = options.map((option) => {
    const payment = monthlyPaymentRange(option.range, termMonths, apr);
    return `${option.kicker} ${option.range}${payment ? ` (~${payment.label})` : ""}`;
  }).join("; ");
  return `${ranges}. Payment example: ${termMonths} mo at ${apr}% APR, $0 down`;
};

// GA4 events for the calculator funnel. One "attempt" runs from the first answer to the result;
// changing an answer after a result starts a new attempt. Only answer codes and prices are sent,
// never contact details.
export const createCalculatorTracker = ({ calculatorType, totalSteps, send }) => {
  const base = { calculator_type: calculatorType, calculator_version: CALCULATOR_VERSION };
  const freshAttempt = () => ({ started: false, steps: new Set(), completed: false, estimateViewed: false, leadFormStarted: false });
  let attempt = freshAttempt();
  const emit = (name, params = {}) => send(name, Object.fromEntries(Object.entries({ ...base, ...params }).filter(([, value]) => value !== undefined && value !== null && value !== "")));
  const tracker = {
    view: () => emit("calculator_view", { total_steps: totalSteps }),
    newAttemptIfDone: () => { if (attempt.completed) attempt = freshAttempt(); },
    start: () => {
      if (attempt.started) return;
      attempt.started = true;
      emit("calculator_start", { total_steps: totalSteps });
    },
    stepComplete: (stepNumber, stepName) => {
      tracker.start();
      if (attempt.steps.has(stepNumber)) return;
      attempt.steps.add(stepNumber);
      emit("calculator_step_complete", { step_number: stepNumber, step_name: stepName, total_steps: totalSteps });
    },
    complete: (params) => {
      if (attempt.completed) return;
      attempt.completed = true;
      emit("calculator_complete", params);
    },
    estimateView: (params) => {
      if (attempt.estimateViewed) return;
      attempt.estimateViewed = true;
      emit("estimate_view", params);
    },
    optionSelect: (params) => emit("estimate_option_select", params),
    financingCalculate: (params) => emit("financing_calculate", params),
    financingClick: (params) => emit("financing_click", params),
    leadFormStart: () => {
      if (attempt.leadFormStarted) return;
      attempt.leadFormStarted = true;
      emit("lead_form_start");
    }
  };
  return tracker;
};

const sendToAnalytics = (name, payload = {}) => {
  if (typeof window.gtag === "function") window.gtag("event", name, payload);
  else { window.dataLayer = window.dataLayer || []; window.dataLayer.push({ event: name, ...payload }); }
};

const dollars = (value) => `$${value.toLocaleString("en-US")}`;
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

// Result screen shared by both calculators: cards with installed price and monthly example,
// the term switch (36/60/84) and the Acorn Finance button. Nothing here sends a lead.
const createResultsView = ({ quizRoot, calculatorType, tracker, getAnswers, getSelectedTier, setSelectedTier }) => {
  const cards = quizRoot.querySelector("[data-result-cards]");
  const termInputs = [...quizRoot.querySelectorAll('input[name="financing_term"]')];
  const financingLink = quizRoot.querySelector("[data-financing-link]");
  const apr = FINANCING_CONFIG.illustrativeAPR;
  const showPayments = FINANCING_CONFIG.showMonthlyPayments !== false;
  let term = FINANCING_CONFIG.defaultTermMonths;
  let options = [];

  quizRoot.querySelectorAll("[data-financing-apr]").forEach((node) => { node.textContent = String(apr); });
  quizRoot.querySelectorAll("[data-financing-example-months]").forEach((node) => { node.textContent = String(FINANCING_CONFIG.defaultTermMonths); });
  quizRoot.querySelectorAll("[data-financing-example-payment]").forEach((node) => { node.textContent = dollars(calculateMonthlyPayment(10000, apr, FINANCING_CONFIG.defaultTermMonths)); });
  const showTerm = () => quizRoot.querySelectorAll("[data-financing-term]").forEach((node) => { node.textContent = String(term); });
  showTerm();
  // Payment examples can be switched off in financing.js; the results are still hidden here, so nothing shifts.
  quizRoot.querySelectorAll("[data-term-picker], [data-financing-basis], [data-financing-note]").forEach((node) => { node.hidden = !showPayments; });
  if (financingLink) financingLink.href = FINANCING_CONFIG.financingUrl;
  termInputs.forEach((input) => { input.checked = Number(input.value) === term; });

  // Prices and payments for analytics: the chosen option, or every option shown.
  const financingParams = () => {
    const selected = getSelectedTier();
    const bounds = priceBounds(options, selected);
    const prices = {
      equipment_tier: selected && selected !== "not_sure" ? selected : undefined,
      estimated_price_min: bounds?.min,
      estimated_price_max: bounds?.max,
      currency: bounds ? "USD" : undefined
    };
    if (!showPayments) return prices;
    const payment = bounds ? monthlyPaymentRange(bounds, term, apr) : null;
    return {
      ...prices,
      financing_provider: FINANCING_CONFIG.providerId,
      financing_term_months: term,
      financing_apr: apr,
      monthly_payment_min: payment?.min,
      monthly_payment_max: payment?.max
    };
  };

  const render = () => {
    const selected = getSelectedTier();
    cards.classList.toggle("is-single", options.length === 1);
    cards.innerHTML = options.map((option) => {
      const payment = showPayments ? monthlyPaymentRange(option.range, term, apr) : null;
      const isSelected = option.selectable && option.id === selected;
      return `<article class="instant-tier${isSelected ? " is-selected" : ""}" data-tier-card="${escapeHtml(option.id)}">
        ${option.kicker !== option.name ? `<p class="instant-tier-kicker">${escapeHtml(option.kicker.toUpperCase())}</p>` : ""}
        <h3>${escapeHtml(option.name)}</h3>
        <p class="instant-tier-price">${escapeHtml(option.range)}</p>
        ${payment ? `<p class="instant-tier-monthly"><span class="instant-tier-monthly-label">Est. monthly payment</span><strong>${escapeHtml(payment.label)}</strong><span>Based on ${term} monthly payments at ${apr}% APR, $0 down</span></p>` : ""}
        <p>${escapeHtml(option.description)}</p>
        ${option.selectable ? `<button type="button" class="button ${isSelected ? "primary" : "secondary"}" data-tier="${escapeHtml(option.id)}" aria-pressed="${isSelected}">${isSelected ? "Selected option" : "Choose this option"}<span class="visually-hidden">: ${escapeHtml(option.name)}</span></button>` : ""}
      </article>`;
    }).join("");
  };

  termInputs.forEach((input) => input.addEventListener("change", () => {
    if (!input.checked) return;
    term = Number(input.value);
    showTerm();
    render();
    tracker.financingCalculate(financingParams());
  }));
  cards.addEventListener("click", (event) => {
    const button = event.target.closest("[data-tier]");
    if (!button) return;
    setSelectedTier(button.dataset.tier);
    render();
    cards.querySelector(`[data-tier="${button.dataset.tier}"]`)?.focus();
    tracker.optionSelect(financingParams());
  });
  financingLink?.addEventListener("click", () => tracker.financingClick(financingParams()));

  return {
    show() {
      options = estimateOptions(calculatorType, getAnswers());
      render();
      return financingParams();
    },
    params: financingParams,
    summary: () => showPayments ? estimateSummary(options, term, apr) : options.map((option) => `${option.kicker} ${option.range}`).join("; "),
    options: () => options,
    term: () => term
  };
};

// Fields every calculator lead and its GA4 events share. Values are answer codes, not free text.
const resultAnalytics = (answers, extra = {}) => ({
  project_type: answers.project_type,
  installation_timeline: answers.timeline,
  ...extra
});

// Called once the server accepted the request. Reuses the site's generate_lead event (a secondary
// conversion in Google Ads; the primary one fires on /thank-you) and adds the calculator fields.
const trackAcceptedLead = (track, payload, extra) => {
  if (leadAlreadyTracked(payload.submission_id)) return;
  markLeadTracked(payload.submission_id);
  const params = { lead_service: payload.service, lead_area: payload.area, page_location: window.location.href, ...extra };
  track("generate_lead", Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== "")));
};

const initHeatPumpQuiz = (quizRoot) => {
  const quiz = quizRoot.querySelector("[data-quiz]");
  const steps = [...quizRoot.querySelectorAll("[data-step]")];
  const backButton = quizRoot.querySelector("[data-back]");
  const continueButton = quizRoot.querySelector("[data-continue]");
  const progress = quizRoot.querySelector("[data-progress]");
  const progressFill = progress.querySelector("span");
  const results = quizRoot.querySelector("[data-results]");
  const leadForm = quizRoot.querySelector("[data-instant-lead]");
  const phoneField = quizRoot.querySelector("[data-instant-phone]");
  const emailField = quizRoot.querySelector("[data-instant-email]");
  const phoneError = quizRoot.querySelector("[data-phone-error]");
  const emailError = quizRoot.querySelector("[data-email-error]");
  const contactError = quizRoot.querySelector("[data-contact-method-error]");
  const status = quizRoot.querySelector("[data-instant-status]");
  const state = { currentStep: 1, answers: {} };
  const labels = ["Project plan", "Timeline", "Existing system", "Ductwork", "Home size", "System setup", "Priorities", "System level"];
  let advanceTimer = null;
  let submissionInProgress = false;
  let leadEventSent = false;

  const track = sendToAnalytics;
  const tracker = createCalculatorTracker({ calculatorType: "heat_pump", totalSteps: steps.length, send: sendToAnalytics });
  const view = createResultsView({
    quizRoot,
    calculatorType: "heat_pump",
    tracker,
    getAnswers: () => state.answers,
    getSelectedTier: () => state.answers.selected_tier || "not_sure",
    // A level picked on the result screen replaces the answer to the last question.
    setSelectedTier: (tier) => {
      state.answers.selected_tier = tier;
      const radio = quiz.querySelector(`input[name="selected_tier"][value="${tier}"]`);
      if (radio) radio.checked = true;
    }
  });

  const showStep = (number, focus = true) => {
    state.currentStep = number;
    steps.forEach((step) => { const active = Number(step.dataset.step) === number; step.hidden = !active; step.classList.toggle("is-active", active); });
    quiz.hidden = false; results.hidden = true; quizRoot.querySelector("[data-progress-wrap]").hidden = false;
    backButton.hidden = number === 1; continueButton.hidden = number !== 7;
    quizRoot.querySelector("[data-step-count]").textContent = `Step ${number} of ${steps.length}`;
    quizRoot.querySelector("[data-progress-label]").textContent = labels[number - 1];
    progress.setAttribute("aria-valuenow", String(number)); progressFill.style.width = `${number / steps.length * 100}%`;
    track("instant_estimate_step", { system_type: "heat_pump", step_number: number, step_name: steps[number - 1].dataset.name });
    if (focus) steps[number - 1].querySelector("legend")?.focus();
  };
  const selectedPriorities = () => [...quiz.querySelectorAll('input[name="priorities"]:checked')].map((item) => item.value);
  const showResults = () => {
    const priorities = selectedPriorities();
    if (!priorities.length) { quizRoot.querySelector("[data-priority-note]").textContent = "Choose one or two priorities, or select I’m not sure."; showStep(7); return; }
    state.answers.priorities = priorities;
    const tier = state.answers.selected_tier || "not_sure";
    const range = HEAT_PUMP_PRICES[tier];
    quizRoot.querySelector("[data-heat-pump-result-copy]").textContent = range
      ? `Your ${tier[0].toUpperCase() + tier.slice(1)} system planning range is ${range}. Compare all three system levels below.`
      : "Compare typical installed price ranges for each central heat pump system level.";
    const params = view.show();
    quiz.hidden = true; quizRoot.querySelector("[data-progress-wrap]").hidden = true; results.hidden = false;
    track("instant_estimate_complete", { system_type: "heat_pump", home_size: state.answers.home_size, selected_tier: tier });
    const { equipment_tier, estimated_price_min, estimated_price_max, currency } = params;
    tracker.complete(resultAnalytics(state.answers, { equipment_tier, estimated_price_min, estimated_price_max, currency }));
    tracker.estimateView(resultAnalytics(state.answers, params));
    watchContactForm(quizRoot.querySelector("[data-contact]"), leadForm, track, "heat_pump");
    results.scrollIntoView({ behavior: "smooth", block: "start" });
    quizRoot.querySelector("#instant-results-title")?.focus({ preventScroll: true });
  };

  quiz.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    tracker.newAttemptIfDone();
    tracker.start();
    if (input.name === "priorities") {
      const boxes = [...quiz.querySelectorAll('input[name="priorities"]')];
      const unsure = boxes.find((box) => box.value === "not_sure");
      if (input.value === "not_sure" && input.checked) boxes.forEach((box) => { if (box !== input) box.checked = false; });
      else if (input.checked) { unsure.checked = false; const selected = boxes.filter((box) => box.checked && box.value !== "not_sure"); if (selected.length > 2) input.checked = false; }
      const count = selectedPriorities().filter((value) => value !== "not_sure").length;
      quizRoot.querySelector("[data-priority-note]").textContent = count ? `${count} of 2 selected` : "";
      return;
    }
    state.answers[input.name] = input.value;
    const sourceStep = Number(input.closest("[data-step]")?.dataset.step || state.currentStep);
    tracker.stepComplete(sourceStep, steps[sourceStep - 1].dataset.name);
    window.clearTimeout(advanceTimer);
    advanceTimer = window.setTimeout(() => sourceStep === steps.length ? showResults() : showStep(sourceStep + 1), 160);
  });
  backButton.addEventListener("click", () => { window.clearTimeout(advanceTimer); showStep(Math.max(1, state.currentStep - 1)); });
  continueButton.addEventListener("click", () => {
    const priorities = selectedPriorities();
    if (!priorities.length) {
      quizRoot.querySelector("[data-priority-note]").textContent = "Choose one or two priorities, or select I’m not sure.";
      return;
    }
    state.answers.priorities = priorities;
    tracker.stepComplete(7, steps[6].dataset.name);
    showStep(8);
  });
  quizRoot.querySelector("[data-edit-answers]").addEventListener("click", () => showStep(8));

  const phoneDigits = () => { let digits = phoneField.value.replace(/\D/g, ""); if (digits.length > 10 && digits.startsWith("1")) digits = digits.slice(1); return digits.slice(0, 10); };
  const emailValid = () => !emailField.value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailField.value.trim());
  phoneField.addEventListener("input", () => { const d = phoneDigits(); phoneField.value = d.length <= 3 ? d : d.length <= 6 ? `(${d.slice(0,3)}) ${d.slice(3)}` : `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`; phoneError.textContent = d.length && d.length !== 10 ? "Enter a valid 10-digit US phone number." : ""; });
  emailField.addEventListener("input", () => { emailError.textContent = emailValid() ? "" : "Enter a valid email address."; });
  leadForm.addEventListener("input", () => tracker.leadFormStart());

  leadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submissionInProgress || leadEventSent) return;
    const fields = Object.fromEntries(new FormData(leadForm).entries());
    const digits = phoneDigits(); const email = String(fields.email || "").trim();
    if ((!digits && !email) || (digits && digits.length !== 10) || !emailValid() || !leadForm.reportValidity()) { contactError.textContent = "Enter a valid phone number, email address, or both."; return; }
    contactError.textContent = "";
    const tier = state.answers.selected_tier || "not_sure";
    const payload = { lead_source: "hvac_quiz", system_type: "heat_pump", project_type: state.answers.project_type, timeline: state.answers.timeline, existing_system: state.answers.existing_system, ductwork: state.answers.ductwork, home_size: state.answers.home_size, space_size: state.answers.home_size, system_preference: state.answers.system_preference, priorities: state.answers.priorities, selected_tier: tier, price_range: HEAT_PUMP_PRICES[tier] || "", estimate_summary: view.summary(), page: "instant-estimate-heat-pump", first_name: String(fields.first_name || "").trim(), name: String(fields.first_name || "").trim(), preferred_contact_methods: [digits ? "phone" : "", email ? "email" : ""].filter(Boolean), phone: digits ? `+1${digits}` : "", email, zip: String(fields.zip || "").trim(), area: `WA ${String(fields.zip || "").trim()}`, service: "Heat pump installation" };
    window.apexLeadContext?.decorate(payload, leadForm);
    const pendingUserData = window.apexLeadContext?.hashUserData(payload);
    const button = leadForm.querySelector('button[type="submit"]'); submissionInProgress = true; button.disabled = true; status.textContent = "Sending request...";
    try {
      await window.apexLeadGuard?.protect(payload, leadForm);
      const response = await fetch(leadForm.dataset.endpoint || "/api/lead", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.ok !== true) throw refusal(leadForm, response, data);
      leadEventSent = true;
      track("instant_estimate_lead", { system_type: "heat_pump", selected_tier: tier });
      const { equipment_tier, estimated_price_min, estimated_price_max, currency } = view.params();
      trackAcceptedLead(track, payload, { system_type: "heat_pump", calculator_type: "heat_pump", calculator_version: CALCULATOR_VERSION, equipment_tier, estimated_price_min, estimated_price_max, currency });
      rememberEstimateResult("Your heat pump planning range", Object.entries(HEAT_PUMP_PRICES).filter(([level]) => tier === "not_sure" || level === tier).map(([level, price]) => `${level[0].toUpperCase() + level.slice(1)}: ${price}`));
      try { window.sessionStorage.setItem(GOOGLE_ADS_LEAD_PENDING_KEY, payload.submission_id || "1"); } catch {}
      await window.apexLeadContext?.rememberUserData(pendingUserData);
      window.location.href = "/thank-you";
    } catch (error) {
      if (error?.held) { leadEventSent = true; status.textContent = error.userMessage; status.className = "form-status is-success"; return; }
      submissionInProgress = false; button.disabled = false; status.textContent = error?.userMessage || FALLBACK_ERROR; status.className = "form-status is-error";
    }
  });
  track("instant_estimate_start", { system_type: "heat_pump" });
  tracker.view();
  showStep(1, false);
};

if (root?.dataset.systemType === "heat_pump") {
  initHeatPumpQuiz(root);
} else if (root) {
  const quiz = root.querySelector("[data-quiz]");
  const steps = [...root.querySelectorAll("[data-step]")];
  const backButton = root.querySelector("[data-back]");
  const continueButton = root.querySelector("[data-continue]");
  const progress = root.querySelector("[data-progress]");
  const progressFill = progress.querySelector("span");
  const stepCount = root.querySelector("[data-step-count]");
  const progressLabel = root.querySelector("[data-progress-label]");
  const priorityNote = root.querySelector("[data-priority-note]");
  const results = root.querySelector("[data-results]");
  const contact = root.querySelector("[data-contact]");
  const readyCopy = root.querySelector("[data-ready-copy]");
  const leadForm = root.querySelector("[data-instant-lead]");
  const phoneField = root.querySelector("[data-instant-phone]");
  const emailField = root.querySelector("[data-instant-email]");
  const contactMethodError = root.querySelector("[data-contact-method-error]");
  const phoneError = root.querySelector("[data-phone-error]");
  const emailError = root.querySelector("[data-email-error]");
  const formStatus = root.querySelector("[data-instant-status]");
  const state = { currentStep: 1, answers: {}, selectedTier: "not_sure", resultsShown: false };
  const zoneLabels = { "1": "single-zone", "2": "2-zone", "3": "3-zone", "4_plus": "4+ zone" };
  const stepLabels = ["Project type", "Timeline", "Existing system", "Space size", "Zones", "Priorities"];
  let submissionInProgress = false;
  let advanceTimer = null;

  // An answer picked on the service page (e.g. ?zones=2) is pre-checked and its step skipped.
  const prefilled = new Set();
  const pageParams = new URLSearchParams(window.location.search);
  steps.forEach((step) => {
    const name = step.dataset.name;
    const value = pageParams.get(name);
    if (!value || name === "priorities") return;
    const input = [...step.querySelectorAll(`input[name="${name}"]`)].find((option) => option.value === value);
    if (!input) return;
    input.checked = true;
    state.answers[name] = value;
    prefilled.add(name);
  });
  const nextOpenStep = (number) => {
    let next = number;
    while (next < steps.length && prefilled.has(steps[next - 1].dataset.name)) next += 1;
    return next;
  };

  const track = sendToAnalytics;
  const tracker = createCalculatorTracker({ calculatorType: "mini_split", totalSteps: steps.length, send: sendToAnalytics });
  const view = createResultsView({
    quizRoot: root,
    calculatorType: "mini_split",
    tracker,
    getAnswers: () => state.answers,
    getSelectedTier: () => state.selectedTier,
    setSelectedTier: (tier) => { state.selectedTier = tier; }
  });
  // Moves past the steps answered on the service page; each counts as completed for the funnel.
  const advanceFrom = (number) => {
    let next = Math.min(number + 1, steps.length);
    while (next < steps.length && prefilled.has(steps[next - 1].dataset.name)) {
      tracker.stepComplete(next, steps[next - 1].dataset.name);
      next += 1;
    }
    showStep(next);
  };

  const showStep = (number, { focus = true } = {}) => {
    state.currentStep = number;
    steps.forEach((step) => {
      const active = Number(step.dataset.step) === number;
      step.hidden = !active;
      step.classList.toggle("is-active", active);
    });
    quiz.hidden = false;
    results.hidden = true;
    root.querySelector("[data-progress-wrap]").hidden = false;
    backButton.hidden = number === 1;
    continueButton.hidden = number !== steps.length;
    stepCount.textContent = `Step ${number} of ${steps.length}`;
    progressLabel.textContent = stepLabels[number - 1];
    progress.setAttribute("aria-valuenow", String(number));
    progressFill.style.width = `${number / steps.length * 100}%`;
    track("instant_estimate_step", { step_number: number, step_name: steps[number - 1].dataset.name });
    if (focus) steps[number - 1].querySelector("legend")?.focus?.();
  };

  const selectedPriorities = () => [...quiz.querySelectorAll('input[name="priorities"]:checked')].map((input) => input.value);

  const showResults = () => {
    const priorities = selectedPriorities();
    if (!priorities.length) {
      priorityNote.textContent = "Choose one or two priorities, or select I’m not sure.";
      return;
    }
    state.answers.priorities = priorities;
    tracker.stepComplete(steps.length, steps[steps.length - 1].dataset.name);
    state.resultsShown = true;
    // The full Good, Better and Best ranges show right away; contact details are optional.
    const ranges = getPriceRanges(state.answers.zones);
    readyCopy.textContent = ranges
      ? `Typical installed price ranges for a ${zoneLabels[state.answers.zones]} mini-split system.`
      : `Complete mini-split systems start around ${MINI_SPLIT_PRICE_RANGES["1"].good.match(/\$[\d,]+/)[0]}. We’ll help you choose the right number of zones at a free on-site assessment.`;
    const params = view.show();
    quiz.hidden = true;
    root.querySelector("[data-progress-wrap]").hidden = true;
    results.hidden = false;
    track("instant_estimate_complete", { system_type: "mini_split", zones: state.answers.zones, space_size: state.answers.space_size });
    const zoneCount = ranges ? state.answers.zones : undefined;
    const { equipment_tier, estimated_price_min, estimated_price_max, currency } = params;
    tracker.complete(resultAnalytics(state.answers, { zone_count: zoneCount, equipment_tier, estimated_price_min, estimated_price_max, currency }));
    tracker.estimateView(resultAnalytics(state.answers, { zone_count: zoneCount, ...params }));
    watchContactForm(contact, leadForm, track, "mini_split");
    results.scrollIntoView({ behavior: "smooth", block: "start" });
    root.querySelector("#instant-results-title")?.focus({ preventScroll: true });
  };

  quiz.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    tracker.newAttemptIfDone();
    tracker.start();
    if (input.name === "priorities") {
      const boxes = [...quiz.querySelectorAll('input[name="priorities"]')];
      const unsure = boxes.find((box) => box.value === "not_sure");
      if (input.value === "not_sure" && input.checked) boxes.forEach((box) => { if (box !== input) box.checked = false; });
      else if (input.checked) {
        unsure.checked = false;
        const chosen = boxes.filter((box) => box.checked && box.value !== "not_sure");
        if (chosen.length > 2) input.checked = false;
      }
      const count = selectedPriorities().filter((value) => value !== "not_sure").length;
      priorityNote.textContent = count ? `${count} of 2 selected` : "";
      return;
    }
    state.answers[input.name] = input.value;
    const sourceStep = Number(input.closest("[data-step]")?.dataset.step || state.currentStep);
    tracker.stepComplete(sourceStep, steps[sourceStep - 1].dataset.name);
    window.clearTimeout(advanceTimer);
    advanceTimer = window.setTimeout(() => {
      if (state.currentStep === sourceStep) advanceFrom(sourceStep);
    }, 160);
  });

  backButton.addEventListener("click", () => {
    window.clearTimeout(advanceTimer);
    showStep(Math.max(1, state.currentStep - 1));
  });
  continueButton.addEventListener("click", showResults);
  root.querySelector("[data-edit-answers]").addEventListener("click", () => showStep(steps.length));

  const phoneDigits = () => {
    let digits = phoneField.value.replace(/\D/g, "");
    if (digits.length > 10 && digits.startsWith("1")) digits = digits.slice(1);
    return digits.slice(0, 10);
  };

  const selectedContactMethods = () => [phoneDigits() ? "phone" : "", emailField.value.trim() ? "email" : ""].filter(Boolean);
  const emailIsValid = () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailField.value.trim());
  const setFieldError = (field, errorElement, message) => {
    errorElement.textContent = message;
    field.setAttribute("aria-invalid", message ? "true" : "false");
  };
  phoneField.addEventListener("input", () => {
    const digits = phoneDigits();
    phoneField.value = digits.length <= 3 ? digits : digits.length <= 6 ? `(${digits.slice(0, 3)}) ${digits.slice(3)}` : `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    const message = digits.length && digits.length !== 10 ? "Enter a valid 10-digit US phone number." : "";
    phoneField.setCustomValidity(message);
    setFieldError(phoneField, phoneError, message);
  });
  leadForm.addEventListener("input", () => tracker.leadFormStart());
  emailField.addEventListener("input", () => {
    const message = !emailField.value.trim() || emailIsValid() ? "" : "Enter a valid email address.";
    emailField.setCustomValidity(message);
    setFieldError(emailField, emailError, message);
  });
  phoneField.addEventListener("invalid", () => {
    const message = phoneDigits().length ? "Enter a valid 10-digit US phone number." : "Enter your phone number.";
    setFieldError(phoneField, phoneError, message);
    formStatus.textContent = "Please complete the selected contact field.";
    formStatus.className = "form-status is-error";
  });
  emailField.addEventListener("invalid", () => {
    const message = emailField.value.trim() ? "Enter a valid email address." : "Enter your email address.";
    setFieldError(emailField, emailError, message);
    formStatus.textContent = "Please complete the selected contact field.";
    formStatus.className = "form-status is-error";
  });

  leadForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submissionInProgress) return;
    const methods = selectedContactMethods();
    if (!methods.length) {
      contactMethodError.textContent = "Enter a valid phone number, email address, or both.";
      phoneField.focus();
      formStatus.textContent = "Please enter a phone number, email address, or both.";
      formStatus.className = "form-status is-error";
      return;
    }
    contactMethodError.textContent = "";
    const digits = phoneDigits();
    const wantsPhone = Boolean(digits);
    const wantsEmail = Boolean(emailField.value.trim());
    const phoneMessage = wantsPhone && digits.length !== 10 ? "Enter a valid 10-digit US phone number." : "";
    const emailMessage = wantsEmail && !emailIsValid() ? "Enter a valid email address." : "";
    phoneField.setCustomValidity(phoneMessage);
    emailField.setCustomValidity(emailMessage);
    setFieldError(phoneField, phoneError, phoneMessage);
    setFieldError(emailField, emailError, emailMessage);
    if (!leadForm.reportValidity()) {
      formStatus.textContent = "Please check your phone number, email or ZIP code.";
      formStatus.className = "form-status is-error";
      return;
    }
    const fields = Object.fromEntries(new FormData(leadForm).entries());
    const ranges = getPriceRanges(state.answers.zones);
    const payload = {
      lead_source: "mini_split_instant_estimate",
      system_type: "mini_split",
      project_type: state.answers.project_type,
      timeline: state.answers.timeline,
      existing_system: state.answers.existing_system,
      space_size: state.answers.space_size,
      zones: state.answers.zones,
      priorities: state.answers.priorities,
      selected_tier: state.selectedTier,
      price_good: ranges?.good || "Zone count to be determined",
      price_better: ranges?.better || "Zone count to be determined",
      price_best: ranges?.best || "Zone count to be determined",
      estimate_summary: view.summary(),
      page: "instant-estimate-mini-split",
      first_name: String(fields.first_name || "").trim(),
      name: String(fields.first_name || "").trim(),
      preferred_contact_methods: methods,
      phone: wantsPhone ? `+1${digits}` : "",
      email: wantsEmail ? String(fields.email || "").trim() : "",
      zip: String(fields.zip || "").trim(),
      area: `WA ${String(fields.zip || "").trim()}`,
      service: "Mini-split installation"
    };
    window.apexLeadContext?.decorate(payload, leadForm);
    const pendingUserData = window.apexLeadContext?.hashUserData(payload);
    submissionInProgress = true;
    leadForm.querySelector('button[type="submit"]').disabled = true;
    formStatus.textContent = "Sending request...";
    try {
      await window.apexLeadGuard?.protect(payload, leadForm);
      const response = await fetch(leadForm.dataset.endpoint || "/api/lead", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.ok !== true) throw refusal(leadForm, response, result);
      track("instant_estimate_lead", { system_type: "mini_split", zones: state.answers.zones, selected_tier: state.selectedTier });
      const { equipment_tier, estimated_price_min, estimated_price_max, currency } = view.params();
      trackAcceptedLead(track, payload, { calculator_type: "mini_split", calculator_version: CALCULATOR_VERSION, zone_count: ranges ? state.answers.zones : undefined, equipment_tier, estimated_price_min, estimated_price_max, currency });
      rememberEstimateResult("Your mini-split planning range", ranges ? [`Good: ${ranges.good}`, `Better: ${ranges.better}`, `Best: ${ranges.best}`] : []);
      try {
        window.sessionStorage.setItem(GOOGLE_ADS_LEAD_PENDING_KEY, payload.submission_id || "1");
      } catch {}
      await window.apexLeadContext?.rememberUserData(pendingUserData);
      window.location.href = "/thank-you";
    } catch (error) {
      if (error?.held) {
        // Saved for review only: the form stays locked and the visitor stays on this page.
        formStatus.textContent = error.userMessage;
        formStatus.className = "form-status is-success";
        return;
      }
      submissionInProgress = false;
      leadForm.querySelector('button[type="submit"]').disabled = false;
      formStatus.textContent = error?.userMessage || FALLBACK_ERROR;
      formStatus.className = "form-status is-error";
    }
  });

  track("instant_estimate_start", { system_type: "mini_split", ...(state.answers.zones && prefilled.has("zones") ? { zones_from_page: state.answers.zones } : {}) });
  tracker.view();
  showStep(nextOpenStep(1), { focus: false });
}
