// ---------------------------------------------------------------------------
// Main Interpretation Pipeline
// ---------------------------------------------------------------------------
// Orchestrates the 11-step event interpretation pipeline.
// Steps: arrive → ai_mode_check → governance-event → session → cross_pollinate
//        → deterministic → dispatch(Radiant,Minder,Graph,CV) → status
// ---------------------------------------------------------------------------

import { requiresAI, routeDeterministic } from './deterministic.js';
import { dispatch } from './dispatch.js';
import { CLASSIFICATION_ROUTES } from '../rules/routing-table.js';

/**
 * Create the main interpretation pipeline.
 * @param {object} deps
 * @param {object} deps.spine - Spine client
 * @param {string} deps.aiMode - off | include | only
 * @param {Function} deps.governanceEventClassifier
 * @param {Function} deps.sessionSynthesizer
 * @param {Function} deps.crossPollinator
 * @param {object} deps.stats - Mutable stats object
 */
export function createPipeline(deps) {
  const { spine, aiMode, governanceEventClassifier, sessionSynthesizer, crossPollinator, stats } = deps;

  return async function processEvent(eventData) {
    const urn = eventData.urn || 'unknown';
    const subtype = eventData.subtype || eventData.event_type || 'unknown';

    // Step 1: Event arrived — log
    const entry = { timestamp: new Date().toISOString(), event: 'pipeline_start', urn, subtype };
    process.stdout.write(JSON.stringify(entry) + '\n');

    // Step 2: AI mode check
    const classifierName = requiresAI(eventData);
    const isAiEvent = !!classifierName;

    if (aiMode === 'off' && isAiEvent) {
      stats.skipped++;
      return { status: 'skipped', reason: 'ai_mode_off' };
    }
    if (aiMode === 'only' && !isAiEvent) {
      stats.skipped++;
      return { status: 'skipped', reason: 'ai_mode_only' };
    }

    let resolvedTargets = [];

    // Steps 3-5: AI classifiers (only when event requires AI and mode allows)
    if (isAiEvent && aiMode !== 'off') {
      try {
        if (classifierName === 'governance-event') {
          // Step 3: Governance-event classification
          const result = await governanceEventClassifier(eventData);
          const route = CLASSIFICATION_ROUTES[result.classification];
          if (route) {
            resolvedTargets = route.targets.map((t) => ({
              target: t,
              config: { ...route.config[t.split(':')[0]], entity: result.entity },
            }));
            // Add minder:ingest for STRUCTURAL_CHANGE with persona
            if (result.classification === 'STRUCTURAL_CHANGE' && result.persona_name) {
              const peerId = `urn:minder:peer:${result.persona_name.toLowerCase().replace(/\s+/g, '-')}`;
              resolvedTargets.push({
                target: 'minder:ingest',
                config: { peer_id: peerId },
              });
            }
            stats.byClassification[result.classification] = (stats.byClassification[result.classification] || 0) + 1;
          }
        } else if (classifierName === 'session') {
          // Step 4: Session synthesis
          const result = await sessionSynthesizer(eventData);
          if (result.skip) {
            stats.skipped++;
            return { status: 'skipped', reason: 'trivial_session' };
          }
          for (const synthEntry of result.entries) {
            const entryEvent = { ...eventData, content: { summary: synthEntry.content }, entity: synthEntry.entity };
            if (synthEntry.classification === 'PERSON_RELEVANT' && synthEntry.peer_id) {
              resolvedTargets.push({ target: 'minder:ingest', config: { peer_id: synthEntry.peer_id } });
            }
            if (synthEntry.classification === 'ARCHITECTURAL_DECISION' || synthEntry.classification === 'KNOWLEDGE_DISCOVERY') {
              resolvedTargets.push({ target: 'radiant:memory', config: { lifecycle: 'memory', entity: synthEntry.entity || 'llm-ops' } });
            }
            if (synthEntry.classification === 'OPERATIONAL_CONTEXT') {
              resolvedTargets.push({ target: 'radiant:context', config: { lifecycle: 'context', ttl_days: 7, entity: synthEntry.entity || 'llm-ops' } });
            }
          }
        }
      } catch (err) {
        const errEntry = { timestamp: new Date().toISOString(), event: 'classifier_error', urn, classifier: classifierName, error: err.message };
        process.stdout.write(JSON.stringify(errEntry) + '\n');
        stats.errors++;
        return { status: 'error', reason: 'classifier_failed', classifier: classifierName };
      }
    }

    // Step 5: Cross-pollination (runs on all non-AI events when mode includes AI)
    if (!isAiEvent && aiMode !== 'off') {
      try {
        const xpol = await crossPollinator(eventData);
        if (!xpol.skip) {
          for (const cp of xpol.cross_pollinations) {
            if (cp.direction === 'radiant_to_minder' && cp.peer_id) {
              resolvedTargets.push({
                target: 'minder:ingest',
                config: { peer_id: cp.peer_id },
              });
            } else if (cp.direction === 'minder_to_radiant' && cp.entity) {
              resolvedTargets.push({
                target: 'radiant:memory',
                config: { lifecycle: 'memory', entity: cp.entity, metadata_type: 'cross_pollination' },
              });
            }
          }
        }
      } catch {
        // Cross-pollination failure is non-fatal — continue with deterministic routing
      }
    }

    // Step 6: Deterministic routing (adds default targets if none set)
    if (resolvedTargets.length === 0) {
      resolvedTargets = routeDeterministic(eventData);
    }

    if (resolvedTargets.length === 0) {
      stats.skipped++;
      return { status: 'skipped', reason: 'no_targets' };
    }

    // Steps 7-10: Target dispatch via Spine OTM
    const { sent, failed } = await dispatch(spine, eventData, resolvedTargets);

    // Step 11: Status tracking
    for (const t of sent) {
      const organ = t.split(':')[0];
      stats.byTarget[organ] = (stats.byTarget[organ] || 0) + 1;
    }

    if (failed.length > 0 && sent.length > 0) {
      stats.partial++;
      return { status: 'partial', sent, failed };
    }
    if (failed.length > 0 && sent.length === 0) {
      stats.errors++;
      return { status: 'error', failed };
    }

    stats.processed++;
    stats.lastProcessed = new Date().toISOString();
    return { status: 'processed', sent };
  };
}
