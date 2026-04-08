// ---------------------------------------------------------------------------
// Deterministic Router
// ---------------------------------------------------------------------------
// Routes events that do NOT require AI classification.
// Reads explicit targets from event payload or falls back to the routing table.
// ---------------------------------------------------------------------------

import { resolveTargets, AI_EVENTS } from '../rules/routing-table.js';

/**
 * Determine whether an event requires AI classification.
 */
export function requiresAI(eventData) {
  const subtype = eventData.subtype || eventData.event_type;
  return AI_EVENTS[subtype] || null;
}

/**
 * Route an event deterministically (no AI).
 * Returns an array of { target, config } entries ready for dispatch.
 */
export function routeDeterministic(eventData) {
  return resolveTargets(eventData);
}
