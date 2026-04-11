import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { requiresAI, routeDeterministic } from '../server/pipeline/deterministic.js';
import { resolveTargets } from '../server/rules/routing-table.js';

describe('Deterministic Router', () => {
  it('identifies governance events as requiring AI', () => {
    assert.equal(requiresAI({ subtype: 'gov_file_created' }), 'governance-event');
    assert.equal(requiresAI({ subtype: 'gov_file_modified' }), 'governance-event');
  });

  it('identifies session_end as requiring AI', () => {
    assert.equal(requiresAI({ subtype: 'session_end' }), 'session');
  });

  it('returns null for non-AI events', () => {
    assert.equal(requiresAI({ subtype: 'entity_created' }), null);
    assert.equal(requiresAI({ subtype: 'backup_completed' }), null);
    assert.equal(requiresAI({ event_type: 'test_passed' }), null);
  });

  it('routes events with explicit targets from payload', () => {
    const event = {
      targets: ['radiant:memory', 'graph:binding'],
      target_config: {
        radiant: { lifecycle: 'memory', entity: 'graphheight' },
        graph: { predicate: 'part_of' },
      },
    };
    const targets = routeDeterministic(event);
    assert.equal(targets.length, 2);
    assert.equal(targets[0].target, 'radiant:memory');
    assert.equal(targets[0].config.lifecycle, 'memory');
    assert.equal(targets[1].target, 'graph:binding');
  });

  it('falls back to default routes when no explicit targets', () => {
    const event = { event_type: 'entity_created' };
    const targets = routeDeterministic(event);
    assert.equal(targets.length, 2);
    assert.equal(targets[0].target, 'radiant:memory');
    assert.equal(targets[1].target, 'graph:binding');
  });

  it('returns empty array for unknown event types', () => {
    const targets = routeDeterministic({ event_type: 'unknown_event_xyz' });
    assert.equal(targets.length, 0);
  });

  it('resolveTargets prefers explicit targets over defaults', () => {
    const event = {
      event_type: 'entity_created',
      targets: ['minder:ingest'],
      target_config: { minder: { peer_id: 'urn:minder:peer:leon' } },
    };
    const targets = resolveTargets(event);
    assert.equal(targets.length, 1);
    assert.equal(targets[0].target, 'minder:ingest');
  });
});
