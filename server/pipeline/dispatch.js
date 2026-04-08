// ---------------------------------------------------------------------------
// Target Dispatch
// ---------------------------------------------------------------------------
// Sends OTM messages to target organs via Spine.
// Each target type maps to a specific organ and payload format.
// ---------------------------------------------------------------------------

import { generateUrn } from '@coretex/organ-boot/urn';

const TARGET_ORGAN_MAP = {
  'radiant:context': 'Radiant',
  'radiant:memory':  'Radiant',
  'minder:ingest':   'Minder',
  'graph:binding':   'Graph',
};

function buildRadiantPayload(eventData, targetConfig) {
  const lifecycle = targetConfig.lifecycle || 'context';
  const ttlDays = targetConfig.ttl_days || (lifecycle === 'context' ? 7 : null);
  return {
    event_type: lifecycle === 'memory' ? 'store_memory' : 'store_context',
    data: {
      lifecycle,
      content: eventData.content?.summary || eventData.content?.description || '',
      entity: targetConfig.entity || eventData.entity || 'llm-ops',
      metadata: {
        metadata_type: targetConfig.metadata_type || 'capture_event',
        subtype: eventData.subtype,
        domain: eventData.domain,
        source: 'lobe',
        source_event: eventData.urn,
      },
      ...(ttlDays ? { ttl_days: ttlDays } : {}),
    },
  };
}

function buildMinderPayload(eventData, targetConfig) {
  return {
    event_type: 'ingest',
    data: {
      peer_id: targetConfig.peer_id || 'urn:minder:peer:leon',
      content: eventData.content?.summary || eventData.content?.description || '',
      metadata: {
        source: 'lobe',
        source_event: eventData.urn,
        subtype: eventData.subtype,
      },
    },
  };
}

function buildGraphPayload(eventData, targetConfig) {
  const urnSuffix = (eventData.urn || '').replace('urn:llm-ops:event:', '');
  const entity = targetConfig.entity || eventData.entity || 'llm-ops';
  const predicate = targetConfig.predicate || 'related_to';
  return {
    event_type: 'create_binding',
    data: {
      ubn: `ubn:llm-ops:event-binding:${urnSuffix}-0`,
      predicate,
      source_urn: eventData.urn,
      target_urn: `urn:llm-ops:entity:${entity}`,
      metadata: { source: 'lobe', source_event: eventData.urn },
    },
  };
}

function buildCvPayload(eventData, target) {
  const testId = target.replace('cv:', '');
  return {
    event_type: 'run_test',
    data: {
      test_id: testId,
      triggered_by: 'deterministic',
      trigger_event: eventData.urn,
    },
  };
}

/**
 * Build an OTM envelope for a single target.
 */
function buildEnvelope(eventData, target, targetConfig) {
  const targetOrgan = TARGET_ORGAN_MAP[target];
  let payload;

  if (target.startsWith('radiant:')) {
    payload = buildRadiantPayload(eventData, targetConfig);
  } else if (target === 'minder:ingest') {
    payload = buildMinderPayload(eventData, targetConfig);
  } else if (target === 'graph:binding') {
    payload = buildGraphPayload(eventData, targetConfig);
  } else if (target.startsWith('cv:')) {
    payload = buildCvPayload(eventData, target);
    return {
      type: 'OTM',
      source_organ: 'Lobe',
      target_organ: 'Vigil',
      message_id: generateUrn('otm'),
      payload,
    };
  } else {
    return null;
  }

  if (!targetOrgan) return null;

  return {
    type: 'OTM',
    source_organ: 'Lobe',
    target_organ: targetOrgan,
    message_id: generateUrn('otm'),
    payload,
  };
}

/**
 * Dispatch an event to a list of resolved targets via Spine.
 * @param {object} spine - Spine client
 * @param {object} eventData - The source event
 * @param {Array<{target, config}>} resolvedTargets - Targets with config
 * @returns {{ sent: string[], failed: string[] }}
 */
export async function dispatch(spine, eventData, resolvedTargets) {
  const sent = [];
  const failed = [];

  for (const { target, config: targetConfig } of resolvedTargets) {
    const envelope = buildEnvelope(eventData, target, targetConfig || {});
    if (!envelope) {
      failed.push(target);
      continue;
    }
    try {
      await spine.send(envelope);
      sent.push(target);
    } catch (err) {
      const entry = { timestamp: new Date().toISOString(), event: 'dispatch_error', target, error: err.message };
      process.stdout.write(JSON.stringify(entry) + '\n');
      failed.push(target);
    }
  }

  return { sent, failed };
}
