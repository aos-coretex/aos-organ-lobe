import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionSynthesizer } from '../server/classifiers/session.js';

function mockLLM(response) {
  return {
    isAvailable: () => true,
    chat: async () => JSON.stringify(response),
    getUsage: () => ({}),
  };
}

describe('Session Synthesizer', () => {
  it('skips trivially short sessions', async () => {
    const synthesize = createSessionSynthesizer(mockLLM({ entries: [], skip: true }));
    const result = await synthesize({
      subtype: 'session_end',
      content: { summary: 'Short session' },
    });
    assert.equal(result.skip, true);
    assert.equal(result.entries.length, 0);
  });

  it('classifies non-trivial session entries via LLM', async () => {
    const llm = mockLLM({
      entries: [
        { classification: 'ARCHITECTURAL_DECISION', content: 'Decided to use SQLite for local state', entity: 'syntra' },
        { classification: 'PERSON_RELEVANT', content: 'Leon reviewed the architecture', entity: 'llm-ops', peer_id: 'urn:minder:peer:leon' },
      ],
      skip: false,
    });
    const synthesize = createSessionSynthesizer(llm);
    const result = await synthesize({
      subtype: 'session_end',
      content: { summary: 'Extended session where architectural decisions were made about Syntra. Leon reviewed the architecture and approved the approach. SQLite was selected for local state.' },
    });
    assert.equal(result.skip, false);
    assert.equal(result.entries.length, 2);
    assert.equal(result.entries[0].classification, 'ARCHITECTURAL_DECISION');
    assert.equal(result.entries[1].classification, 'PERSON_RELEVANT');
    assert.equal(result.entries[1].peer_id, 'urn:minder:peer:leon');
  });

  it('returns skip when LLM is unavailable', async () => {
    const llm = { isAvailable: () => false, chat: async () => '', getUsage: () => ({}) };
    const synthesize = createSessionSynthesizer(llm);
    const result = await synthesize({
      subtype: 'session_end',
      content: { summary: 'A long enough session with multiple operations and decisions made throughout.' },
    });
    assert.equal(result.skip, true);
  });
});
