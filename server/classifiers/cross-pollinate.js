// ---------------------------------------------------------------------------
// Cross-Pollination Classifier
// ---------------------------------------------------------------------------
// Detects when Radiant memory/context might be relevant to a Minder peer,
// or when Minder observations contain platform-relevant context for Radiant.
// Bidirectional coherence: Radiant ↔ Minder.
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a memory coherence agent for the LLM-Ops platform.

Two memory systems exist:
- Radiant: platform memory (context, architectural decisions, operational state)
- Minder: person memory (observations, cards, relationships about people)

Given the following event content, determine if any information should cross-pollinate:
- Radiant → Minder: platform events that mention or affect a specific person
- Minder → Radiant: person observations that contain platform-relevant architectural or operational context

For each cross-pollination, identify:
- direction: "radiant_to_minder" or "minder_to_radiant"
- content: the relevant text
- peer_id: the Minder peer identifier (e.g. "urn:minder:peer:leon") — required for radiant_to_minder
- entity: the Radiant entity — required for minder_to_radiant
- relevance: brief explanation

Respond with JSON only:
{"cross_pollinations": [...], "skip": false}

If nothing warrants cross-pollination, respond: {"cross_pollinations": [], "skip": true}`;

/**
 * Create a cross-pollination classifier.
 * @param {object} llm - LLM client from createLLMClient
 */
export function createCrossPollinator(llm) {
  return async function crossPollinate(eventData) {
    const content = eventData.content?.summary || eventData.content?.description || '';

    if (!llm.isAvailable() || content.length < 30) {
      return { cross_pollinations: [], skip: true };
    }

    const result = await llm.chat(
      [{ role: 'user', content: `Event:\n${JSON.stringify({ subtype: eventData.subtype, domain: eventData.domain, content: eventData.content }, null, 2)}` }],
      { system: SYSTEM_PROMPT, maxTokens: 512 },
    );

    try {
      return JSON.parse(result);
    } catch {
      return { cross_pollinations: [], skip: true };
    }
  };
}
