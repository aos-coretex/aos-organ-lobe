// ---------------------------------------------------------------------------
// Lobe — Event Interpretation Organ
// ---------------------------------------------------------------------------
// Subscribes to ALL Spine broadcasts, interprets raw platform events,
// and dispatches to Radiant, Minder, Graph, and CV via Spine OTM.
// ---------------------------------------------------------------------------

import { createOrgan } from '@coretex/organ-boot';
import { createLoader } from '@coretex/organ-boot/llm-settings-loader';
import { initializeUsageAttribution } from '@coretex/organ-boot/usage-attribution';
import { config } from './config.js';
import { createPipeline } from './pipeline/router.js';
import { createGovernanceEventClassifier } from './classifiers/governance-event.js';
import { createSessionSynthesizer } from './classifiers/session.js';
import { createCrossPollinator } from './classifiers/cross-pollinate.js';
import { createBroadcastHandler, createMessageHandler } from './handlers/messages.js';
import { createProcessRouter } from './routes/process.js';
import { createResyncRouter } from './routes/resync.js';
import { createStatsRouter } from './routes/stats.js';

// --- LLM settings loader (MP-CONFIG-1 R7 migration — l9m-7) ---

const llmLoader = createLoader({
  organNumber: 100,
  organName: 'lobe',
  settingsRoot: config.settingsRoot,
});

// MP-CONFIG-1 R9 — register the process-default usage writer.
initializeUsageAttribution({ organName: 'Lobe' });

function buildLlmClient(agentName) {
  const { config: resolved, chat } = llmLoader.resolveWithCascade(agentName);
  const apiKeyEnv = resolved.apiKeyEnvVar || 'ANTHROPIC_API_KEY';
  return {
    chat,
    isAvailable: () => Boolean(process.env[apiKeyEnv]),
    getUsage: () => ({ agent: resolved.agentName, model: resolved.defaultModel, provider: resolved.defaultProvider }),
  };
}

// Loader-derived cascade-wrapped clients for the 3 Haiku classifiers.
const governanceEventLLM = buildLlmClient('governance-event-classifier');
const sessionLLM = buildLlmClient('session-synthesizer');
const crossPollinateLLM = buildLlmClient('cross-pollinator');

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
    // MP-CONFIG-1 R7 — flat per bug #9; consumed by Axon aggregator R8.
    llm: llmLoader.introspect(),
  }),

  onStartup: async ({ spine }) => {
    spineRef = spine;
    const entry = { timestamp: new Date().toISOString(), event: 'lobe_ready', ai_mode: config.aiMode };
    process.stdout.write(JSON.stringify(entry) + '\n');
  },
});
