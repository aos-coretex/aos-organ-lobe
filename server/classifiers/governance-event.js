// ---------------------------------------------------------------------------
// Governance-Event Classifier
// ---------------------------------------------------------------------------
// Classifies governance events (gov_file_created, gov_file_modified) into:
//   POLICY_CHANGE | STRUCTURAL_CHANGE | GOVERNANCE_EVENT | COSMETIC
// Uses LLM when available, falls back to keyword heuristics.
//
// Renamed from "Constitutional Classifier" per Cortex role audit Finding 3
// Open Question #3 — cosmetic rename to reduce audit semantic drag (2026-04-11).
// The Haiku system prompt, the keyword regex, and the output taxonomy are
// unchanged; the word "constitutional" inside the prompt and regex is
// load-bearing (it describes the kind of content classified as POLICY_CHANGE)
// and is preserved intentionally.
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a governance event classifier for the LLM-Ops platform.

Classify the following governance event into exactly one category:

- POLICY_CHANGE: Changes to platform policies, rules, constitutional constraints, or behavioral boundaries
- STRUCTURAL_CHANGE: Changes to platform structure, architecture, directory organization, or entity definitions
- GOVERNANCE_EVENT: General governance activity — reviews, audits, assessments, version control operations
- COSMETIC: Minor formatting, naming, presentation, or documentation-only changes with no behavioral impact

Extract the affected entity (e.g. "llm-ops", "graphheight", "coretex") and a one-sentence summary.
If the change mentions or affects a specific persona, extract the persona name.

Respond with JSON only:
{"classification": "...", "entity": "...", "summary": "...", "persona_name": null}`;

const KEYWORD_PATTERNS = {
  POLICY_CHANGE: /\b(policy|rule|constitutional|constraint|boundary|permission|restrict|forbid|allow)\b/i,
  STRUCTURAL_CHANGE: /\b(restructur|reorganiz|migrat|directory|architect|sector|vault|scaffold)\b/i,
  GOVERNANCE_EVENT: /\b(review|audit|assess|archive|version|governance|checklist)\b/i,
};

/**
 * Create a governance-event classifier.
 * @param {object} llm - LLM client from createLLMClient
 */
export function createGovernanceEventClassifier(llm) {
  return async function classify(eventData) {
    const content = eventData.content?.summary || eventData.content?.description || JSON.stringify(eventData.content || {});
    const subtype = eventData.subtype || 'unknown';

    // Try LLM classification
    if (llm.isAvailable()) {
      const result = await llm.chat(
        [{ role: 'user', content: `Event subtype: ${subtype}\n\nContent:\n${content}` }],
        { system: SYSTEM_PROMPT, maxTokens: 256 },
      );
      try {
        const parsed = JSON.parse(result);
        if (parsed.classification) return parsed;
      } catch {
        // LLM returned non-JSON — fall through to heuristic
      }
    }

    // Heuristic fallback
    for (const [classification, pattern] of Object.entries(KEYWORD_PATTERNS)) {
      if (pattern.test(content)) {
        return {
          classification,
          entity: eventData.entity || 'llm-ops',
          summary: `Governance event classified by keyword heuristic: ${classification}`,
          persona_name: null,
        };
      }
    }

    return {
      classification: 'GOVERNANCE_EVENT',
      entity: eventData.entity || 'llm-ops',
      summary: 'Governance event — no specific classification matched',
      persona_name: null,
    };
  };
}
