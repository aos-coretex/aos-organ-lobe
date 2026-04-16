const vaultRoot = process.env.VAULT_ROOT
  || '/Library/AI/AI-Infra-MDvaults/MDvault-LLM-Ops';

export const config = {
  port: parseInt(process.env.LOBE_PORT || '4010', 10),
  binding: '127.0.0.1',
  spineUrl: process.env.SPINE_URL || 'http://127.0.0.1:4000',
  aiMode: process.env.LOBE_AI_MODE || 'include', // off | include | only

  vaultRoot,
  settingsRoot: process.env.SETTINGS_ROOT || `${vaultRoot}/01-Organs`,
};
