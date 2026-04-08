import { Router } from 'express';

/**
 * GET /stats — Processing statistics.
 * @param {object} stats - The mutable stats object from the pipeline
 * @param {Map} partialEvents - Partial failure tracking
 */
export function createStatsRouter(stats, partialEvents) {
  const router = Router();

  router.get('/', (req, res) => {
    res.json({
      ...stats,
      pending_resyncs: partialEvents.size,
    });
  });

  return router;
}
