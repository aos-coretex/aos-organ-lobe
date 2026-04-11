// ---------------------------------------------------------------------------
// Lobe Routing Table
// ---------------------------------------------------------------------------
// Static routing rules extracted from the capture processor monolith.
// Maps event_type → default targets. Events with explicit `targets` arrays
// in their payload bypass this table — the table is a fallback only.
// ---------------------------------------------------------------------------

/** Event subtypes that require AI classification. Value = classifier name. */
export const AI_EVENTS = {
  gov_file_created: 'governance-event',
  gov_file_modified: 'governance-event',
  session_end: 'session',
};

/** AI classification result → target routing. */
export const CLASSIFICATION_ROUTES = {
  POLICY_CHANGE: {
    targets: ['radiant:memory', 'graph:binding'],
    config: {
      radiant: { lifecycle: 'memory', metadata_type: 'policy_change' },
      graph: { predicate: 'policy_defined_in' },
    },
  },
  STRUCTURAL_CHANGE: {
    targets: ['radiant:memory', 'graph:binding'],
    // minder:ingest added dynamically when persona_name is present
    config: {
      radiant: { lifecycle: 'memory', metadata_type: 'structural_change' },
      graph: { predicate: 'structure_changed_in' },
    },
  },
  GOVERNANCE_EVENT: {
    targets: ['radiant:memory'],
    config: {
      radiant: { lifecycle: 'memory', metadata_type: 'governance_event' },
    },
  },
  COSMETIC: {
    targets: ['radiant:context'],
    config: {
      radiant: { lifecycle: 'context', ttl_days: 1, metadata_type: 'cosmetic_change' },
    },
  },
};

/** Default routes for events that arrive without explicit targets. */
export const DEFAULT_ROUTES = {
  session_start:       [{ target: 'radiant:context', config: { lifecycle: 'context', ttl_days: 1 } }],
  session_end:         [{ target: 'radiant:context', config: { lifecycle: 'context', ttl_days: 7 } }],
  entity_created:      [{ target: 'radiant:memory',  config: { lifecycle: 'memory' } },
                        { target: 'graph:binding',    config: { predicate: 'entity_created_in' } }],
  entity_modified:     [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 7 } },
                        { target: 'graph:binding',    config: { predicate: 'entity_modified_in' } }],
  entity_deleted:      [{ target: 'radiant:memory',   config: { lifecycle: 'memory' } },
                        { target: 'graph:binding',     config: { predicate: 'entity_deleted_in' } }],
  dream_completed:     [{ target: 'radiant:memory',   config: { lifecycle: 'memory' } }],
  dream_triggered:     [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 1 } }],
  skill_invoked:       [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 1 } }],
  command_invoked:     [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 1 } }],
  backup_completed:    [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 7 } }],
  backup_failed:       [{ target: 'radiant:memory',   config: { lifecycle: 'memory' } }],
  test_passed:         [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 1 } }],
  test_failed:         [{ target: 'radiant:memory',   config: { lifecycle: 'memory' } }],
  auth_success:        [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 7 } }],
  auth_failure:        [{ target: 'radiant:memory',   config: { lifecycle: 'memory' } },
                        { target: 'minder:ingest' }],
  person_identified:   [{ target: 'minder:ingest' }],
  observation_created: [{ target: 'minder:ingest' }],
  memory_stored:       [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 1 } }],
  context_stored:      [{ target: 'radiant:context',  config: { lifecycle: 'context', ttl_days: 1 } }],
};

/**
 * Resolve target list for an event.
 * Explicit targets in the event payload take precedence over the default table.
 */
export function resolveTargets(eventData) {
  if (eventData.targets && eventData.targets.length > 0) {
    return eventData.targets.map((t) => ({
      target: t,
      config: eventData.target_config?.[t.split(':')[0]] || {},
    }));
  }
  const eventType = eventData.event_type || eventData.subtype;
  return (DEFAULT_ROUTES[eventType] || []).map((r) => ({ ...r }));
}
