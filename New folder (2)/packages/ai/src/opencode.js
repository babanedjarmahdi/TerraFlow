import { GroqProvider } from './groq.js';

// OpenCode Zen — the hosted model API behind OpenCode's developer tooling.
// OpenAI-compatible chat completions live under /zen/v1.
export const OPENCODE_BASE_URL = 'https://opencode.ai/zen/v1';

// Models Zen serves over /chat/completions. big-pickle is a free stealth model;
// the rest are the free-tier + light coding/analysis models from the same list.
export const OPENCODE_FREE_MODELS = [
  'big-pickle',
  'deepseek-v4-flash-free',
  'deepseek-v4-flash',
  'deepseek-v4-pro',
  'kimi-k2.7-code',
  'kimi-k2.6',
  'glm-5.2',
  'minimax-m2.5',
  'nemotron-3-ultra-free',
  'mimo-v2.5-free',
];

// OpenCode Zen shares the OpenAI-compatible chat-completions wire format, so it
// reuses GroqProvider's retry/pacing/usage logic. Differences: default endpoint,
// JSON-only parsing via the system prompt (the gateway can reject response_format).
export class OpenCodeProvider extends GroqProvider {
  constructor(config = {}) {
    super({
      ...config,
      baseUrl: config.baseUrl || OPENCODE_BASE_URL,
      model: config.model || 'big-pickle',
    });
    this.label = 'OpenCode';
    this.responseFormat = null;
  }
}