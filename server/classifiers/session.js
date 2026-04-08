// ---------------------------------------------------------------------------
// Session Synthesizer
// ---------------------------------------------------------------------------
// Analyzes agent session-end events and classifies significant entries:
//   OPERATIONAL_CONTEXT | ARCHITECTURAL_DECISION | KNOWLEDGE_DISCOVERY | PERSON_RELEVANT
// Trivial sessions (< 3 entries or purely routine) are skipped.
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a session analysis agent for the LLM-Ops platform.

Analyze the following agent session summary and classify each significant entry into one category:

- OPERATIONAL_CONTEXT: Routine operational information (config changes, status checks, skill invocations)
- ARCHITECTURAL_DECISION: Architecture or design decisions made during the session
- KNOWLEDGE_DISCOVERY: New understanding, insight, or learned information worth persisting
- PERSON_RELEVANT: Information about or relevant to a specific person (extract peer_id)

Skip trivial entries (routine greetings, status checks with no findings, empty operations).

Respond with JSON only:
{"entries": [{"classification": "...", "content": "...", "entity": "...", "peer_id": null}], "skip": false}

If the entire session is trivial, respond: {"entries": [], "skip": true}`;

const MIN_CONTENT_LENGTH = 50;

/**
 * Create a session synthesizer.
 * @param {object} llm - LLM client from createLLMClient
 */
export function createSessionSynthesizer(llm) {
  return async function synthesize(eventData) {
    const content = eventData.content?.summary || eventData.content?.description || '';

    // Skip trivially short sessions
    if (content.length < MIN_CONTENT_LENGTH) {
      return { entries: [], skip: true };
    }

    if (!llm.isAvailable()) {
      return { entries: [], skip: true };
    }

    const result = await llm.chat(
      [{ role: 'user', content: `Session data:\n${content}` }],
      { system: SYSTEM_PROMPT, maxTokens: 1024 },
    );

    try {
      return JSON.parse(result);
    } catch {
      return { entries: [], skip: true };
    }
  };
}
