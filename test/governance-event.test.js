import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createGovernanceEventClassifier } from '../server/classifiers/governance-event.js';

// Mock LLM that returns controlled responses
function mockLLM(response) {
  return {
    isAvailable: () => true,
    chat: async () => JSON.stringify(response),
    getUsage: () => ({}),
  };
}

function unavailableLLM() {
  return {
    isAvailable: () => false,
    chat: async () => '',
    getUsage: () => ({}),
  };
}

describe('Governance-Event Classifier', () => {
  it('classifies POLICY_CHANGE via LLM', async () => {
    const llm = mockLLM({
      classification: 'POLICY_CHANGE',
      entity: 'llm-ops',
      summary: 'Updated access control policy',
      persona_name: null,
    });
    const classify = createGovernanceEventClassifier(llm);
    const result = await classify({
      subtype: 'gov_file_created',
      content: { summary: 'New access control policy added' },
    });
    assert.equal(result.classification, 'POLICY_CHANGE');
    assert.equal(result.entity, 'llm-ops');
  });

  it('classifies STRUCTURAL_CHANGE with persona via LLM', async () => {
    const llm = mockLLM({
      classification: 'STRUCTURAL_CHANGE',
      entity: 'graphheight',
      summary: 'Service directory restructured',
      persona_name: 'Oracle',
    });
    const classify = createGovernanceEventClassifier(llm);
    const result = await classify({
      subtype: 'gov_file_modified',
      content: { summary: 'Restructured Graphheight service directories' },
    });
    assert.equal(result.classification, 'STRUCTURAL_CHANGE');
    assert.equal(result.persona_name, 'Oracle');
  });

  it('classifies COSMETIC via LLM', async () => {
    const llm = mockLLM({
      classification: 'COSMETIC',
      entity: 'llm-ops',
      summary: 'Fixed typo in readme',
      persona_name: null,
    });
    const classify = createGovernanceEventClassifier(llm);
    const result = await classify({
      subtype: 'gov_file_modified',
      content: { summary: 'Fixed typo in readme file' },
    });
    assert.equal(result.classification, 'COSMETIC');
  });

  it('falls back to keyword heuristic when LLM unavailable', async () => {
    const classify = createGovernanceEventClassifier(unavailableLLM());
    const result = await classify({
      subtype: 'gov_file_created',
      content: { summary: 'New constitutional policy constraint added' },
    });
    assert.equal(result.classification, 'POLICY_CHANGE');
  });

  it('heuristic detects STRUCTURAL_CHANGE keywords', async () => {
    const classify = createGovernanceEventClassifier(unavailableLLM());
    const result = await classify({
      subtype: 'gov_file_modified',
      content: { summary: 'Directory restructured for new architecture' },
    });
    assert.equal(result.classification, 'STRUCTURAL_CHANGE');
  });

  it('heuristic defaults to GOVERNANCE_EVENT when no keywords match', async () => {
    const classify = createGovernanceEventClassifier(unavailableLLM());
    const result = await classify({
      subtype: 'gov_file_created',
      content: { summary: 'Updated the configuration file' },
    });
    assert.equal(result.classification, 'GOVERNANCE_EVENT');
  });
});
