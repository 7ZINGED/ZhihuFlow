import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classifyCreatorActivity,
  fetchCreatorRecentPosts,
  fetchUserFollowees,
  mergeSyncedFollowees,
} from './zhihuFollows';

const DAY_MS = 86_400_000;

describe('zhihuFollows', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      cookies: { get: vi.fn(async () => ({ value: 'test-xsrf' })) },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('classifyCreatorActivity 按活跃阈值、无作品与注销账号准确分级', () => {
    const now = 1_700_000_000_000;
    expect(classifyCreatorActivity({ lastPostAt: now - 5 * DAY_MS, now })).toBe('active');
    expect(classifyCreatorActivity({ lastPostAt: now - 60 * DAY_MS, now })).toBe('slow');
    expect(classifyCreatorActivity({ lastPostAt: now - 220 * DAY_MS, now })).toBe('dormant');
    expect(classifyCreatorActivity({ answerCount: 0, articlesCount: 0, now })).toBe('no_posts');
    expect(classifyCreatorActivity({ name: '已注销用户', isDeactivated: true, now })).toBe('deactivated');
  });

  it('mergeSyncedFollowees 保留本地分组与标签并保留已取关历史', () => {
    const merged = mergeSyncedFollowees(
      [
        {
          id: 'alice',
          urlToken: 'alice',
          name: 'Alice 新名字',
          url: 'https://www.zhihu.com/people/alice',
          groupIds: ['default'],
          tags: [],
          activityStatus: 'unchecked',
          updatedAt: 200,
        },
      ],
      [
        {
          id: 'alice',
          urlToken: 'alice',
          name: 'Alice 旧名字',
          url: 'https://www.zhihu.com/people/alice',
          groupIds: ['special', 'g_ai'],
          tags: ['大模型'],
          lastPostAt: 150,
          activityStatus: 'active',
          updatedAt: 100,
        },
        {
          id: 'bob',
          urlToken: 'bob',
          name: 'Bob',
          url: 'https://www.zhihu.com/people/bob',
          groupIds: ['default'],
          tags: ['历史'],
          activityStatus: 'dormant',
          updatedAt: 100,
        },
      ]
    );

    const alice = merged.find((m) => m.id === 'alice');
    const bob = merged.find((m) => m.id === 'bob');
    expect(alice?.name).toBe('Alice 新名字');
    expect(alice?.tags).toEqual(['大模型']);
    expect(alice?.groupIds).toEqual(['special', 'g_ai']);
    expect(bob?.unfollowed).toBe(true);
  });

  it('fetchUserFollowees 与 fetchCreatorRecentPosts 正确解析远端分页与最近作品', async () => {
    const nowSec = Math.floor(Date.now() / 1000) - 3 * 86400;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === 'https://www.zhihu.com/api/v4/me') {
          return { ok: true, json: async () => ({ url_token: 'me_tok' }) } as Response;
        }
        if (url.includes('/followees')) {
          return {
            ok: true,
            json: async () => ({
              data: [
                {
                  url_token: 'u1',
                  name: '架构师',
                  headline: '高并发',
                  answer_count: 12,
                  articles_count: 3,
                  follower_count: 9000,
                },
              ],
              paging: { is_end: true },
            }),
          } as Response;
        }
        if (url.includes('/answers')) {
          return {
            ok: true,
            json: async () => ({
              data: [
                {
                  id: 101,
                  created_time: nowSec,
                  question: { id: 55, title: '分布式事务方案' },
                  excerpt: '两阶段提交对比',
                  voteup_count: 420,
                },
              ],
            }),
          } as Response;
        }
        return { ok: true, json: async () => ({ data: [] }) } as Response;
      })
    );

    const list = await fetchUserFollowees();
    expect(list).toHaveLength(1);
    expect(list[0]?.urlToken).toBe('u1');

    const recent = await fetchCreatorRecentPosts('u1');
    expect(recent.posts).toHaveLength(1);
    expect(recent.lastPostTitle).toBe('分布式事务方案');
    expect(recent.activityStatus).toBe('active');
  });
});
