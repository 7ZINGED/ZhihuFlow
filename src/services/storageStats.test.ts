import { describe, expect, it } from 'vitest';
import { buildStorageSnapshot, formatBytes } from './storageStats';

describe('storageStats', () => {
  it('准确格式化存储字节大小', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(1024 * 1024 * 1.5)).toBe('1.50 MB');
  });

  it('构建包含星标排除计数与 AI 预算表的透明面板数据', () => {
    const snapshot = buildStorageSnapshot({
      collectionsCount: 4,
      articlesCount: 120,
      trashedArticlesCount: 8,
      recordsCount: 25,
      starredRecordsCount: 6,
      nonStarredConversations: 14,
      starredConversations: 9,
      followeesCount: 42,
      tagsCount: 18,
      readingQueueCount: 3,
      chromeStorageBytes: 4096,
    });

    expect(snapshot.rows.find((r) => r.label === 'AI 对话历史')?.used).toBe(
      '14 段（★ 星标 9 段不计）'
    );
    expect(snapshot.rows.find((r) => r.label === '配置与权限设置（chrome.storage）')?.used).toBe('4.0 KB');
    expect(snapshot.aiBudgets).toHaveLength(4);
  });
});
