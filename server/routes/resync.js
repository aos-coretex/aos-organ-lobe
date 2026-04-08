import { Router } from 'express';

/**
 * POST /resync — Retry partially-failed events.
 * Optionally accepts { urn } to retry a specific event.
 * Without a body, retries all partial events.
 * @param {Function} processEvent - The pipeline function
 * @param {Map} partialEvents - Partial failure tracking
 */
export function createResyncRouter(processEvent, partialEvents) {
  const router = Router();

  router.post('/', async (req, res) => {
    const { urn } = req.body || {};

    if (urn) {
      const partial = partialEvents.get(urn);
      if (!partial) return res.status(404).json({ error: 'No partial event found', urn });
      const result = await processEvent(partial.event);
      if (result.status === 'processed') partialEvents.delete(urn);
      return res.json({ urn, result });
    }

    // Retry all partial events
    const results = [];
    for (const [eventUrn, partial] of partialEvents) {
      const result = await processEvent(partial.event);
      if (result.status === 'processed') partialEvents.delete(eventUrn);
      results.push({ urn: eventUrn, result });
    }
    res.json({ retried: results.length, results });
  });

  return router;
}
