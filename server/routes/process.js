import { Router } from 'express';

/**
 * POST /process — Manual event submission.
 * Accepts a raw event payload and runs it through the interpretation pipeline.
 * @param {Function} processEvent - The pipeline function
 * @param {Map} partialEvents - Partial failure tracking
 */
export function createProcessRouter(processEvent, partialEvents) {
  const router = Router();

  router.post('/', async (req, res) => {
    const eventData = req.body;
    if (!eventData || !eventData.urn) {
      return res.status(400).json({ error: 'Missing event data or urn' });
    }
    const result = await processEvent(eventData);
    if (result.status === 'partial') {
      partialEvents.set(eventData.urn, { event: eventData, failedTargets: result.failed });
    }
    res.json(result);
  });

  return router;
}
