import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createCrossPollinator } from '../server/classifiers/cross-pollinate.js';

function mockLLM(response) {
  return {
    isAvailable: () => true,
    chat: async () => JSON.stringify(response),
    getUsage: () => ({}),
  };
}

describe('Cross-Pollination Classifier', () => {
  it('detects person-relevant memories (radiant_to_minder)', async () => {
    const llm = mockLLM({
      cross_pollinations: [
        { direction: 'radiant_to_minder', content: 'Leon approved the new auth flow', peer_id: 'urn:minder:peer:leon', relevance: 'Decision attribution' },
      ],
      skip: false,
    });
    const crossPollinate = createCrossPollinator(llm);
    const result = await crossPollinate({
      subtype: 'memory_stored',
      domain: 'operational',
      content: { summary: 'Leon approved the new authentication flow for Coretex' },
    });
    assert.equal(result.skip, false);
    assert.equal(result.cross_pollinations.length, 1);
    assert.equal(result.cross_pollinations[0].direction, 'radiant_to_minder');
    assert.equal(result.cross_pollinations[0].peer_id, 'urn:minder:peer:leon');
  });

  it('skips when content is too short', async () => {
    const llm = mockLLM({ cross_pollinations: [], skip: true });
    const crossPollinate = createCrossPollinator(llm);
    const result = await crossPollinate({
      subtype: 'test_passed',
      content: { summary: 'ok' },
    });
    assert.equal(result.skip, true);
  });

  it('skips when LLM is unavailable', async () => {
    const llm = { isAvailable: () => false, chat: async () => '', getUsage: () => ({}) };
    const crossPollinate = createCrossPollinator(llm);
    const result = await crossPollinate({
      subtype: 'memory_stored',
      content: { summary: 'Some content about a person and their contributions' },
    });
    assert.equal(result.skip, true);
  });
});
