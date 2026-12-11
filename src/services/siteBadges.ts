/**
 * 原生知乎页面角标矩阵配置、页面识别与展示辅助纯函数
 */

export type SiteSurface =
  | 'home_search'
  | 'collection'
  | 'question_answer'
  | 'article'
  | 'profile';

export interface SurfaceBadgeOptions {
  enabled: boolean;
  showAiVerdict: boolean;
  showContentTags: boolean;
  showAuthorTags: boolean;
  showReadProgress: boolean;
  showOneLineSummary: boolean;
}

export interface SiteBadgeConfig {
  showFloatingTrigger: boolean;
  autoTrackReadProgress: boolean;
  surfaces: Record<SiteSurface, SurfaceBadgeOptions>;
}

export interface SiteBadgeContentPayload {
  contentId: string;
  rating?: 'keep' | 'discard' | 'review';
  summary?: string;
  tags: string[];
  readProgress?: number;
  readCompleted?: boolean;
  userKept?: boolean;
  inQueue?: boolean;
  inHistory?: boolean;
  collectionTitles?: string[];
  aiClassifiedAt?: number;
  aiDeepReadAt?: number;
}

export interface SiteBadgeAuthorPayload {
  authorToken: string;
  authorName?: string;
  tags: string[];
  activityStatus?: string;
  isSpecialFollow?: boolean;
}

export interface SiteBadgeTagMeta {
  name: string;
  color: string;
}

export interface SiteBadgeSnapshotResponse {
  config: SiteBadgeConfig;
  contentMap: Record<string, SiteBadgeContentPayload>;
  authorMap: Record<string, SiteBadgeAuthorPayload>;
  availableContentTags: SiteBadgeTagMeta[];
  availableAuthorTags: SiteBadgeTagMeta[];
}

export const SITE_BADGE_STORAGE_KEY = 'zhihuflow_site_badge_config_v1';

export const SITE_SURFACE_LABELS: Array<{ key: SiteSurface; label: string; desc: string }> = [
  { key: 'home_search', label: '首页 / 搜索流', desc: '信息流卡片与搜索结果' },
  { key: 'collection', label: '收藏夹页面', desc: '知乎网页端收藏夹内容列表' },
  { key: 'question_answer', label: '问题 / 回答页', desc: '问题详情与各条回答标题栏' },
  { key: 'article', label: '专栏文章页', desc: 'zhuanlan.zhihu.com 正文头部' },
  { key: 'profile', label: '创作者主页', desc: '用户主页顶部与个人动态' },
];

export const DEFAULT_SURFACE_OPTIONS: Record<SiteSurface, SurfaceBadgeOptions> = {
  home_search: {
    enabled: true,
    showAiVerdict: true,
    showContentTags: true,
    showAuthorTags: true,
    showReadProgress: true,
    showOneLineSummary: false,
  },
  collection: {
    enabled: true,
    showAiVerdict: true,
    showContentTags: true,
    showAuthorTags: true,
    showReadProgress: true,
    showOneLineSummary: false,
  },
  question_answer: {
    enabled: true,
    showAiVerdict: true,
    showContentTags: true,
    showAuthorTags: true,
    showReadProgress: true,
    showOneLineSummary: true,
  },
  article: {
    enabled: true,
    showAiVerdict: true,
    showContentTags: true,
    showAuthorTags: true,
    showReadProgress: true,
    showOneLineSummary: true,
  },
  profile: {
    enabled: true,
    showAiVerdict: false,
    showContentTags: false,
    showAuthorTags: true,
    showReadProgress: false,
    showOneLineSummary: false,
  },
};

export const DEFAULT_SITE_BADGE_CONFIG: SiteBadgeConfig = {
  showFloatingTrigger: true,
  autoTrackReadProgress: true,
  surfaces: DEFAULT_SURFACE_OPTIONS,
};

export function cloneSiteBadgeConfig(cfg: SiteBadgeConfig = DEFAULT_SITE_BADGE_CONFIG): SiteBadgeConfig {
  return {
    showFloatingTrigger: cfg.showFloatingTrigger,
    autoTrackReadProgress: cfg.autoTrackReadProgress,
    surfaces: {
      home_search: { ...cfg.surfaces.home_search },
      collection: { ...cfg.surfaces.collection },
      question_answer: { ...cfg.surfaces.question_answer },
      article: { ...cfg.surfaces.article },
      profile: { ...cfg.surfaces.profile },
    },
  };
}

export function normalizeSiteBadgeConfig(raw: unknown): SiteBadgeConfig {
  const base = cloneSiteBadgeConfig(DEFAULT_SITE_BADGE_CONFIG);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.showFloatingTrigger === 'boolean') {
    base.showFloatingTrigger = obj.showFloatingTrigger;
  }
  if (typeof obj.autoTrackReadProgress === 'boolean') {
    base.autoTrackReadProgress = obj.autoTrackReadProgress;
  }
  const surfaces = obj.surfaces as Record<string, unknown> | undefined;
  if (surfaces && typeof surfaces === 'object') {
    for (const item of SITE_SURFACE_LABELS) {
      const sRaw = surfaces[item.key] as Record<string, unknown> | undefined;
      if (!sRaw || typeof sRaw !== 'object') continue;
      const target = base.surfaces[item.key];
      if (typeof sRaw.enabled === 'boolean') target.enabled = sRaw.enabled;
      if (typeof sRaw.showAiVerdict === 'boolean') target.showAiVerdict = sRaw.showAiVerdict;
      if (typeof sRaw.showContentTags === 'boolean') target.showContentTags = sRaw.showContentTags;
      if (typeof sRaw.showAuthorTags === 'boolean') target.showAuthorTags = sRaw.showAuthorTags;
      if (typeof sRaw.showReadProgress === 'boolean') target.showReadProgress = sRaw.showReadProgress;
      if (typeof sRaw.showOneLineSummary === 'boolean') target.showOneLineSummary = sRaw.showOneLineSummary;
    }
  }
  return base;
}

export async function loadSiteBadgeConfig(): Promise<SiteBadgeConfig> {
  try {
    const res = await chrome.storage?.local?.get(SITE_BADGE_STORAGE_KEY);
    return normalizeSiteBadgeConfig(res?.[SITE_BADGE_STORAGE_KEY]);
  } catch {
    return cloneSiteBadgeConfig();
  }
}

export async function saveSiteBadgeConfig(config: SiteBadgeConfig): Promise<void> {
  const normalized = normalizeSiteBadgeConfig(config);
  await chrome.storage?.local?.set({ [SITE_BADGE_STORAGE_KEY]: normalized });
}

export function detectZhihuSurface(urlStr: string): SiteSurface | null {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;

    if (host === 'zhuanlan.zhihu.com' && /^\/p\/\d+/.test(path)) {
      return 'article';
    }
    if (!host.endsWith('zhihu.com')) return null;

    if (/^\/collection\/\d+/.test(path)) {
      return 'collection';
    }
    if (/^\/question\/\d+/.test(path)) {
      return 'question_answer';
    }
    if (/^\/people\/[^/]+/.test(path) || /^\/org\/[^/]+/.test(path)) {
      return 'profile';
    }
    if (
      path === '/' ||
      path.startsWith('/follow') ||
      path.startsWith('/hot') ||
      path.startsWith('/search') ||
      path.startsWith('/explore')
    ) {
      return 'home_search';
    }
    return 'home_search';
  } catch {
    return null;
  }
}

export function formatBadgeVerdictText(
  item: SiteBadgeContentPayload
): { label: string; tone: 'high' | 'mid' | 'low' | 'done' | 'neutral' } {
  if (item.rating === 'keep') {
    return {
      label: item.aiDeepReadAt ? 'AI 精华 · 值得留' : 'AI 精选 · 值得留',
      tone: 'high',
    };
  }
  if (item.rating === 'review') {
    return {
      label: 'AI 待定 · 建议复查',
      tone: 'mid',
    };
  }
  if (item.rating === 'discard') {
    return {
      label: 'AI 建议清理',
      tone: 'low',
    };
  }
  if (item.aiDeepReadAt || item.inHistory) {
    return { label: '已精读归档', tone: 'done' };
  }
  if (item.aiClassifiedAt) {
    return { label: '已AI分类', tone: 'done' };
  }
  if (item.userKept) {
    return { label: '人工锁定', tone: 'high' };
  }
  if (item.inQueue) {
    return { label: '待读清单', tone: 'neutral' };
  }
  return { label: '已收录', tone: 'neutral' };
}
