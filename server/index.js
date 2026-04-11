// ---------------------------------------------------------------------------
// Lobe — Event Interpretation Organ
// ---------------------------------------------------------------------------
// Subscribes to ALL Spine broadcasts, interprets raw platform events,
// and dispatches to Radiant, Minder, Graph, and CV via Spine OTM.
// ---------------------------------------------------------------------------

import { createOrgan } from '@coretex/organ-boot';
import { createLLMClient } from '@coretex/organ-boot/llm-client';
import { config } from './config.js';
import { createPipeline } from './pipeline/router.js';
import { createGovernanceEventClassifier } from './classifiers/governance-event.js';
import { createSessionSynthesizer } from './classifiers/session.js';
import { createCrossPollinator } from './classifiers/cross-pollinate.js';
import { createBroadcastHandler, createMessageHandler } from './handlers/messages.js';
import { createProcessRouter } from './routes/process.js';
import { createResyncRouter } from './routes/resync.js';
import { createStatsRouter } from './routes/stats.js';

// LLM clients for AI classifiers (3 agents, all Haiku)
const governanceEventLLM = createLLMClient({
  agentName: 'governance-event-classifier',
  defaultModel: 'claude-haiku-4-5-20251001',
  defaultProvider: 'anthropic',
  maxTokens: 256,
});

const sessionLLM = createLLMClient({
  agentName: 'session-synthesizer',
  defaultModel: 'claude-haiku-4-5-20251001',
  defaultProvider: 'anthropic',
  maxTokens: 1024,
});

const crossPollinateLLM = createLLMClient({
  agentName: 'cross-pollinator',
  defaultModel: 'claude-haiku-4-5-20251001',
  defaultProvider: 'anthropic',
  maxTokens: 512,
});

// AI classifiers
const governanceEventClassifier = createGovernanceEventClassifier(governanceEventLLM);
const sessionSynthesizer = createSessionSynthesizer(sessionLLM);
const crossPollinator = createCrossPollinator(crossPollinateLLM);

// Processing stats (mutable, shared across pipeline and routes)
const stats = {
  processed: 0,
  errors: 0,
  skipped: 0,
  partial: 0,
  byTarget: {},
  byClassification: {},
  lastProcessed: null,
  startedAt: new Date().toISOString(),
};

// Partial failure tracking for /resync
const partialEvents = new Map();

// Spine client reference — set during createOrgan boot
let spineRef = null;

// Deferred pipeline creation — spine not available until boot
function getProcessEvent() {
  if (!spineRef) throw new Error('Spine not initialized');
  return createPipeline({
    spine: spineRef,
    aiMode: config.aiMode,
    governanceEventClassifier,
    sessionSynthesizer,
    crossPollinator,
    stats,
  });
}

const organ = await createOrgan({
  name: 'Lobe',
  port: config.port,
  binding: config.binding,
  spineUrl: config.spineUrl,

  routes: (app) => {
    // Routes use lazy processEvent — spine available after boot
    app.use('/process', createProcessRouter(
      (eventData) => getProcessEvent()(eventData),
      partialEvents,
    ));
    app.use('/resync', createResyncRouter(
      (eventData) => getProcessEvent()(eventData),
      partialEvents,
    ));
    app.use('/stats', createStatsRouter(stats, partialEvents));
  },

  onMessage: async (envelope) => {
    const handler = createMessageHandler(getProcessEvent(), partialEvents);
    return handler(envelope);
  },

  onBroadcast: async (envelope) => {
    const handler = createBroadcastHandler(getProcessEvent());
    return handler(envelope);
  },

  subscriptions: [], // Empty = match all broadcasts

  dependencies: ['Spine'],

  healthCheck: async () => ({
    ai_mode: config.aiMode,
    governance_event_llm: governanceEventLLM.isAvailable() ? 'available' : 'unavailable',
    session_llm: sessionLLM.isAvailable() ? 'available' : 'unavailable',
    cross_pollinate_llm: crossPollinateLLM.isAvailable() ? 'available' : 'unavailable',
  }),

  introspectCheck: async () => ({
    stats,
    pending_resyncs: partialEvents.size,
    llm_usage: {
      governance_event: governanceEventLLM.getUsage(),
      session: sessionLLM.getUsage(),
      cross_pollinate: crossPollinateLLM.getUsage(),
    },
  }),

  onStartup: async ({ spine }) => {
    spineRef = spine;
    const entry = { timestamp: new Date().toISOString(), event: 'lobe_ready', ai_mode: config.aiMode };
    process.stdout.write(JSON.stringify(entry) + '\n');
  },
});
