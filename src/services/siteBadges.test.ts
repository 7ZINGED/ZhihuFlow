import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SITE_BADGE_CONFIG,
  detectZhihuSurface,
  formatBadgeVerdictText,
  normalizeSiteBadgeConfig,
} from './siteBadges';

describe('siteBadges', () => {
  it('能正确识别五类知乎页面上下文', () => {
    expect(detectZhihuSurface('https://www.zhihu.com/')).toBe('home_search');
    expect(detectZhihuSurface('https://www.zhihu.com/search?q=ai')).toBe('home_search');
    expect(detectZhihuSurface('https://www.zhihu.com/collection/123456')).toBe('collection');
    expect(detectZhihuSurface('https://www.zhihu.com/question/100/answer/200')).toBe('question_answer');
    expect(detectZhihuSurface('https://zhuanlan.zhihu.com/p/998877')).toBe('article');
    expect(detectZhihuSurface('https://www.zhihu.com/people/some-user/answers')).toBe('profile');
    expect(detectZhihuSurface('https://example.com/post')).toBeNull();
  });

  it('normalizeSiteBadgeConfig 兼容缺省与部分字段覆盖', () => {
    const normalized = normalizeSiteBadgeConfig({
      showFloatingTrigger: false,
      surfaces: {
        home_search: { enabled: false, showAiVerdict: false },
      },
    });
    expect(normalized.showFloatingTrigger).toBe(false);
    expect(normalized.surfaces.home_search.enabled).toBe(false);
    expect(normalized.surfaces.home_search.showAiVerdict).toBe(false);
    expect(normalized.surfaces.home_search.showContentTags).toBe(
      DEFAULT_SITE_BADGE_CONFIG.surfaces.home_search.showContentTags
    );
    expect(normalized.surfaces.article.showOneLineSummary).toBe(true);
  });

  it('formatBadgeVerdictText 按评级与归档状态返回准确标签', () => {
    expect(formatBadgeVerdictText({ contentId: '1', rating: 'keep', tags: [], aiDeepReadAt: 1 })).toEqual({
      label: 'AI 精华 · 值得留',
      tone: 'high',
    });
    expect(formatBadgeVerdictText({ contentId: '2', rating: 'discard', tags: [] })).toEqual({
      label: 'AI 建议清理',
      tone: 'low',
    });
    expect(formatBadgeVerdictText({ contentId: '3', tags: [], inHistory: true })).toEqual({
      label: '已精读归档',
      tone: 'done',
    });
  });
});
