import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createPipeline } from '../server/pipeline/router.js';

function mockSpine() {
  const sent = [];
  return {
    send: async (envelope) => sent.push(envelope),
    getSent: () => sent,
    isConnected: () => true,
  };
}

function noopClassifier() {
  return async () => ({ classification: 'GOVERNANCE_EVENT', entity: 'llm-ops', summary: 'test', persona_name: null });
}

function noopSynthesizer() {
  return async () => ({ entries: [], skip: true });
}

function noopCrossPollinator() {
  return async () => ({ cross_pollinations: [], skip: true });
}

function makeStats() {
  return { processed: 0, errors: 0, skipped: 0, partial: 0, byTarget: {}, byClassification: {}, lastProcessed: null };
}

describe('Interpretation Pipeline', () => {
  it('routes deterministic events without AI', async () => {
    const spine = mockSpine();
    const stats = makeStats();
    const pipeline = createPipeline({
      spine,
      aiMode: 'include',
      governanceEventClassifier: noopClassifier(),
      sessionSynthesizer: noopSynthesizer(),
      crossPollinator: noopCrossPollinator(),
      stats,
    });

    const result = await pipeline({
      urn: 'urn:llm-ops:event:test-1',
      event_type: 'entity_created',
      content: { summary: 'New entity' },
    });

    assert.equal(result.status, 'processed');
    assert.ok(result.sent.length > 0);
    assert.equal(stats.processed, 1);
  });

  it('skips AI events when ai_mode is off', async () => {
    const stats = makeStats();
    const pipeline = createPipeline({
      spine: mockSpine(),
      aiMode: 'off',
      governanceEventClassifier: noopClassifier(),
      sessionSynthesizer: noopSynthesizer(),
      crossPollinator: noopCrossPollinator(),
      stats,
    });

    const result = await pipeline({
      urn: 'urn:llm-ops:event:test-2',
      subtype: 'gov_file_created',
      content: { summary: 'New policy file' },
    });

    assert.equal(result.status, 'skipped');
    assert.equal(result.reason, 'ai_mode_off');
    assert.equal(stats.skipped, 1);
  });

  it('skips deterministic events when ai_mode is only', async () => {
    const stats = makeStats();
    const pipeline = createPipeline({
      spine: mockSpine(),
      aiMode: 'only',
      governanceEventClassifier: noopClassifier(),
      sessionSynthesizer: noopSynthesizer(),
      crossPollinator: noopCrossPollinator(),
      stats,
    });

    const result = await pipeline({
      urn: 'urn:llm-ops:event:test-3',
      event_type: 'entity_created',
      content: { summary: 'New entity' },
    });

    assert.equal(result.status, 'skipped');
    assert.equal(result.reason, 'ai_mode_only');
  });

  it('runs governance-event classifier for governance events', async () => {
    const spine = mockSpine();
    const stats = makeStats();
    let classifierCalled = false;

    const pipeline = createPipeline({
      spine,
      aiMode: 'include',
      governanceEventClassifier: async () => {
        classifierCalled = true;
        return { classification: 'POLICY_CHANGE', entity: 'llm-ops', summary: 'test', persona_name: null };
      },
      sessionSynthesizer: noopSynthesizer(),
      crossPollinator: noopCrossPollinator(),
      stats,
    });

    const result = await pipeline({
      urn: 'urn:llm-ops:event:test-4',
      subtype: 'gov_file_created',
      content: { summary: 'New constitutional policy' },
    });

    assert.ok(classifierCalled);
    assert.equal(result.status, 'processed');
    assert.equal(stats.byClassification.POLICY_CHANGE, 1);
    // POLICY_CHANGE routes to radiant:memory + graph:binding
    assert.ok(result.sent.includes('radiant:memory'));
    assert.ok(result.sent.includes('graph:binding'));
  });

  it('adds minder:ingest for STRUCTURAL_CHANGE with persona', async () => {
    const spine = mockSpine();
    const stats = makeStats();

    const pipeline = createPipeline({
      spine,
      aiMode: 'include',
      governanceEventClassifier: async () => ({
        classification: 'STRUCTURAL_CHANGE',
        entity: 'graphheight',
        summary: 'Restructured services',
        persona_name: 'Oracle',
      }),
      sessionSynthesizer: noopSynthesizer(),
      crossPollinator: noopCrossPollinator(),
      stats,
    });

    const result = await pipeline({
      urn: 'urn:llm-ops:event:test-5',
      subtype: 'gov_file_modified',
      content: { summary: 'Oracle restructured Graphheight services' },
    });

    assert.equal(result.status, 'processed');
    assert.ok(result.sent.includes('minder:ingest'));
    // Verify the Minder OTM has the right peer_id
    const minderMsg = spine.getSent().find((e) => e.target_organ === 'Minder');
    assert.ok(minderMsg);
    assert.equal(minderMsg.payload.data.peer_id, 'urn:minder:peer:oracle');
  });

  it('returns skipped for events with no matching targets', async () => {
    const stats = makeStats();
    const pipeline = createPipeline({
      spine: mockSpine(),
      aiMode: 'include',
      governanceEventClassifier: noopClassifier(),
      sessionSynthesizer: noopSynthesizer(),
      crossPollinator: noopCrossPollinator(),
      stats,
    });

    const result = await pipeline({
      urn: 'urn:llm-ops:event:test-6',
      event_type: 'completely_unknown_event_type',
      content: { summary: 'x' },
    });

    assert.equal(result.status, 'skipped');
    assert.equal(result.reason, 'no_targets');
  });

  it('Spine broadcast triggers pipeline via explicit targets', async () => {
    const spine = mockSpine();
    const stats = makeStats();

    const pipeline = createPipeline({
      spine,
      aiMode: 'include',
      governanceEventClassifier: noopClassifier(),
      sessionSynthesizer: noopSynthesizer(),
      crossPollinator: noopCrossPollinator(),
      stats,
    });

    const result = await pipeline({
      urn: 'urn:llm-ops:event:test-7',
      event_type: 'custom_event',
      targets: ['radiant:memory'],
      target_config: { radiant: { lifecycle: 'memory', entity: 'test-entity' } },
      content: { summary: 'Custom event with explicit targets' },
    });

    assert.equal(result.status, 'processed');
    assert.equal(result.sent.length, 1);
    assert.equal(result.sent[0], 'radiant:memory');
  });

  it('POST /process accepts manual event submission (simulated)', async () => {
    const spine = mockSpine();
    const stats = makeStats();

    const pipeline = createPipeline({
      spine,
      aiMode: 'include',
      governanceEventClassifier: noopClassifier(),
      sessionSynthesizer: noopSynthesizer(),
      crossPollinator: noopCrossPollinator(),
      stats,
    });

    // Simulate what the /process route does
    const eventData = {
      urn: 'urn:llm-ops:event:manual-1',
      event_type: 'backup_failed',
      content: { summary: 'Backup to NAS failed: connection timeout' },
    };

    const result = await pipeline(eventData);
    assert.equal(result.status, 'processed');
    assert.ok(result.sent.includes('radiant:memory'));
  });
});
