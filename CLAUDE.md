# Lobe — Event Interpretation Organ

ESB organ that subscribes to Spine broadcasts and interprets raw platform events for four target systems: Radiant (memory), Minder (person), Graph (structure), Vigil (verification).

## Architecture

- **Profile:** Probabilistic (AI classifiers) + deterministic (routing table)
- **Port:** 4010 (AOS) / 3910 (SAAS)
- **Dependencies:** Spine, Radiant, Minder, Graph
- **Database:** None (stateless — dispatches to other organs)

## Pipeline (11 steps)

1. Event arrives (broadcast, directed OTM, or POST /process)
2. AI mode check (off/include/only)
3. Governance-event classification (governance events)
4. Session synthesis (agent session events)
5. Cross-pollination (dream coherence)
6. Deterministic routing (pre-classified events)
7-10. Target dispatch (Radiant, Minder, Graph, Vigil) via Spine OTM
11. Status tracking (processed/partial)

## AI Mode

`LOBE_AI_MODE` env var: `off` (deterministic only), `include` (both), `only` (AI only).

## Conventions

- ES modules, Express 5.x, Node.js built-in test runner
- LLM calls via `createLLMClient` from `@coretex/organ-boot/llm-client`
- All inter-organ communication via Spine OTM messages
- Structured JSON logging to stdout
