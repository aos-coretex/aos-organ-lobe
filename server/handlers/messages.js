// ---------------------------------------------------------------------------
// Spine Message Dispatcher
// ---------------------------------------------------------------------------
// Handles directed OTM messages and Spine broadcasts.
// Broadcasts are the primary pipeline entry — Lobe subscribes to everything.
// Directed messages support /resync and manual re-processing requests.
// ---------------------------------------------------------------------------

/**
 * Create broadcast handler — main pipeline entry for Spine broadcasts.
 * @param {Function} processEvent - The interpretation pipeline function
 */
export function createBroadcastHandler(processEvent) {
  return async function onBroadcast(envelope) {
    const eventData = envelope.payload || envelope;
    await processEvent(eventData);
  };
}

/**
 * Create directed message handler.
 * @param {Function} processEvent - The interpretation pipeline function
 * @param {Map} partialEvents - Partial failure tracking map
 */
export function createMessageHandler(processEvent, partialEvents) {
  return async function onMessage(envelope) {
    const payload = envelope.payload || {};

    if (payload.event_type === 'process_event') {
      const result = await processEvent(payload.data);
      if (result.status === 'partial') {
        partialEvents.set(payload.data.urn, { event: payload.data, failedTargets: result.failed });
      }
      return result;
    }

    if (payload.event_type === 'resync_event') {
      const urn = payload.data?.urn;
      const partial = partialEvents.get(urn);
      if (!partial) return { status: 'not_found', urn };
      const result = await processEvent(partial.event);
      if (result.status === 'processed') partialEvents.delete(urn);
      return result;
    }

    return null;
  };
}
