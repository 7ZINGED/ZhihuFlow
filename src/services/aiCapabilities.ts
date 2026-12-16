import type { AISettings } from '../db';

export interface ProviderCapabilities {
  providerId: 'deepseek' | 'zhipu' | 'kimi' | 'openai' | 'ollama' | 'custom';
  providerLabel: string;
  supportsThinking: boolean;
  supportsWebSearch: boolean;
}

/**
 * 识别 AI 平台能力（Thinking 推理开关、联网核实开关），对齐 MoonDigest 的平台能力探测逻辑。
 */
export function detectProviderCapabilities(endpoint: string, model: string): ProviderCapabilities {
  const lowerUrl = (endpoint || '').toLowerCase();
  const lowerModel = (model || '').toLowerCase();

  if (lowerUrl.includes('deepseek.com') || lowerModel.includes('deepseek')) {
    const isReasoner = lowerModel.includes('reasoner') || lowerModel.includes('r1');
    const isFlashSearch = lowerModel.includes('deepseek-chat') || lowerModel.includes('deepseek-flash');
    return {
      providerId: 'deepseek',
      providerLabel: 'DeepSeek',
      supportsThinking: isReasoner || lowerModel.includes('deepseek-chat') || lowerModel.includes('v3'),
      supportsWebSearch: isFlashSearch,
    };
  }

  if (lowerUrl.includes('bigmodel.cn') || lowerModel.includes('glm')) {
    return {
      providerId: 'zhipu',
      providerLabel: '智谱 GLM',
      supportsThinking: true,
      supportsWebSearch: false,
    };
  }

  if (lowerUrl.includes('moonshot.cn') || lowerModel.includes('kimi') || lowerModel.includes('moonshot')) {
    return {
      providerId: 'kimi',
      providerLabel: 'Kimi 月之暗面',
      supportsThinking: lowerModel.includes('k2') || lowerModel.includes('thinking'),
      supportsWebSearch: false,
    };
  }

  if (lowerUrl.includes('127.0.0.1') || lowerUrl.includes('localhost') || lowerUrl.includes(':11434')) {
    return {
      providerId: 'ollama',
      providerLabel: '本地模型',
      supportsThinking: lowerModel.includes('qwen3') || lowerModel.includes('deepseek-r1'),
      supportsWebSearch: false,
    };
  }

  if (lowerUrl.includes('openai.com')) {
    return {
      providerId: 'openai',
      providerLabel: 'OpenAI',
      supportsThinking: false,
      supportsWebSearch: false,
    };
  }

  return {
    providerId: 'custom',
    providerLabel: '自定义兼容接口',
    supportsThinking: lowerModel.includes('thinking') || lowerModel.includes('reasoner'),
    supportsWebSearch: false,
  };
}

/**
 * 构造可选的能力请求参数。仅当用户显式配置了对应能力开关时注入字段，
 * 保持未启用时请求体与既有快照测试逐字一致。
 */
export function buildChatExtraParams(
  settings: Pick<AISettings, 'endpoint' | 'model' | 'enableThinking' | 'enableWebSearch'>,
  options: { allowWebSearch?: boolean; maxTokens?: number } = {}
): Record<string, unknown> {
  const caps = detectProviderCapabilities(settings.endpoint, settings.model);
  const extra: Record<string, unknown> = {};

  if (typeof options.maxTokens === 'number' && options.maxTokens > 0) {
    extra.max_tokens = Math.round(options.maxTokens);
  }

  if (caps.supportsThinking && typeof settings.enableThinking === 'boolean') {
    if (caps.providerId === 'zhipu') {
      extra.thinking = { type: settings.enableThinking ? 'enabled' : 'disabled' };
    } else if (caps.providerId === 'deepseek') {
      extra.thinking = { type: settings.enableThinking ? 'enabled' : 'disabled' };
    } else if (caps.providerId === 'kimi') {
      extra.thinking = { type: settings.enableThinking ? 'enabled' : 'disabled' };
    } else {
      extra.enable_thinking = settings.enableThinking;
    }
  }

  if (options.allowWebSearch && caps.supportsWebSearch && settings.enableWebSearch) {
    extra.tools = [{ type: 'deepseek_web_search' }];
  }

  return extra;
}
