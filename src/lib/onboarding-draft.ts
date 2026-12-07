// Onboarding wizard drafts are kept in localStorage per account (keys fledge_onb_*).
// They are removed once the user has a card, so the next registration on this device
// starts clean instead of showing someone else's answers.
export function clearOnboardingDrafts() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("fledge_onb_")) localStorage.removeItem(k);
  } catch {
    // storage blocked: nothing to clear
  }
}
