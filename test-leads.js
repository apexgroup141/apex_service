// The owner's own test requests, recognized by the name typed in the form:
//   "TEST NOADS ..."  goes through the site, Telegram and the CRM; nothing is sent to any ad system.
//   "TEST APEX ..."   the same, plus a Lead to a separate Meta test dataset when one is configured
//                     (see sendTestLeadEvent in meta-events.js). Never to the real dataset.
// Both start with the word "test", so the CRM app files them as «Тест» by itself.
//
// Why nothing goes to the real accounts even in a "test mode" (checked 21.12.2026): Meta uses events
// with a test_event_code for targeting and measurement, OpenAI counts its test-session events in normal
// analytics, and the Google tag has no test mode.

export const testLeadKind = (name) => {
  const text = String(name ?? "");
  if (/^\s*test[\s-]+no[\s-]*ads\b/i.test(text)) return "noads";
  if (/^\s*test[\s-]+apex\b/i.test(text)) return "apex";
  return "";
};
