import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dispatch } from '../server/pipeline/dispatch.js';

function mockSpine(shouldFail = false) {
  const sent = [];
  return {
    send: async (envelope) => {
      if (shouldFail) throw new Error('Spine unavailable');
      sent.push(envelope);
    },
    getSent: () => sent,
  };
}

const baseEvent = {
  urn: 'urn:llm-ops:event:2026-04-08T10:00:00.000Z-a1b2',
  subtype: 'entity_created',
  domain: 'operational',
  entity: 'llm-ops',
  content: { summary: 'Test entity created' },
};

describe('Target Dispatch', () => {
  it('sends OTM to Radiant for radiant:memory target', async () => {
    const spine = mockSpine();
    const targets = [{ target: 'radiant:memory', config: { lifecycle: 'memory', entity: 'llm-ops' } }];
    const result = await dispatch(spine, baseEvent, targets);

    assert.equal(result.sent.length, 1);
    assert.equal(result.failed.length, 0);

    const envelope = spine.getSent()[0];
    assert.equal(envelope.type, 'OTM');
    assert.equal(envelope.source_organ, 'Lobe');
    assert.equal(envelope.target_organ, 'Radiant');
    assert.equal(envelope.payload.event_type, 'store_memory');
    assert.equal(envelope.payload.data.lifecycle, 'memory');
  });

  it('sends OTM to Radiant for radiant:context target', async () => {
    const spine = mockSpine();
    const targets = [{ target: 'radiant:context', config: { lifecycle: 'context', ttl_days: 7 } }];
    const result = await dispatch(spine, baseEvent, targets);

    const envelope = spine.getSent()[0];
    assert.equal(envelope.target_organ, 'Radiant');
    assert.equal(envelope.payload.event_type, 'store_context');
    assert.equal(envelope.payload.data.ttl_days, 7);
    assert.equal(result.sent[0], 'radiant:context');
  });

  it('sends OTM to Minder for minder:ingest target', async () => {
    const spine = mockSpine();
    const targets = [{ target: 'minder:ingest', config: { peer_id: 'urn:minder:peer:leon' } }];
    const result = await dispatch(spine, baseEvent, targets);

    const envelope = spine.getSent()[0];
    assert.equal(envelope.target_organ, 'Minder');
    assert.equal(envelope.payload.event_type, 'ingest');
    assert.equal(envelope.payload.data.peer_id, 'urn:minder:peer:leon');
    assert.equal(result.sent[0], 'minder:ingest');
  });

  it('sends OTM to Graph for graph:binding target', async () => {
    const spine = mockSpine();
    const targets = [{ target: 'graph:binding', config: { predicate: 'policy_defined_in', entity: 'llm-ops' } }];
    const result = await dispatch(spine, baseEvent, targets);

    const envelope = spine.getSent()[0];
    assert.equal(envelope.target_organ, 'Graph');
    assert.equal(envelope.payload.event_type, 'create_binding');
    assert.ok(envelope.payload.data.ubn.startsWith('ubn:llm-ops:event-binding:'));
    assert.equal(result.sent[0], 'graph:binding');
  });

  it('sends OTM to Vigil for cv: targets', async () => {
    const spine = mockSpine();
    const targets = [{ target: 'cv:test-123', config: {} }];
    const result = await dispatch(spine, baseEvent, targets);

    const envelope = spine.getSent()[0];
    assert.equal(envelope.target_organ, 'Vigil');
    assert.equal(envelope.payload.event_type, 'run_test');
    assert.equal(envelope.payload.data.test_id, 'test-123');
  });

  it('dispatches to multiple targets in one call', async () => {
    const spine = mockSpine();
    const targets = [
      { target: 'radiant:memory', config: { lifecycle: 'memory' } },
      { target: 'graph:binding', config: { predicate: 'part_of' } },
      { target: 'minder:ingest', config: { peer_id: 'urn:minder:peer:leon' } },
    ];
    const result = await dispatch(spine, baseEvent, targets);

    assert.equal(result.sent.length, 3);
    assert.equal(result.failed.length, 0);
    assert.equal(spine.getSent().length, 3);
  });

  it('reports failed targets when Spine is down', async () => {
    const spine = mockSpine(true);
    const targets = [
      { target: 'radiant:memory', config: { lifecycle: 'memory' } },
      { target: 'minder:ingest', config: {} },
    ];
    const result = await dispatch(spine, baseEvent, targets);

    assert.equal(result.sent.length, 0);
    assert.equal(result.failed.length, 2);
  });

  it('reports partial when some targets fail', async () => {
    let callCount = 0;
    const spine = {
      send: async () => {
        callCount++;
        if (callCount === 2) throw new Error('Second target failed');
      },
    };
    const targets = [
      { target: 'radiant:memory', config: { lifecycle: 'memory' } },
      { target: 'minder:ingest', config: {} },
    ];
    const result = await dispatch(spine, baseEvent, targets);

    assert.equal(result.sent.length, 1);
    assert.equal(result.failed.length, 1);
    assert.equal(result.sent[0], 'radiant:memory');
    assert.equal(result.failed[0], 'minder:ingest');
  });
});
