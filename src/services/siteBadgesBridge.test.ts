import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import {
  addSiteAuthorTag,
  addSiteContentTag,
  buildSiteBadgesSnapshot,
  reportSiteReadProgress,
} from './siteBadgesBridge';

describe('siteBadgesBridge', () => {
  beforeEach(async () => {
    await db.articles.clear();
    await db.collections.clear();
    await db.readingRecords.clear();
    await db.readingQueue.clear();
    await db.followees.clear();
    await db.tags.clear();
  });

  it('聚合同 contentId 多收藏夹字段、待读清单、摘读记录与创作者标签', async () => {
    await db.collections.put({ id: 'c1', title: '工程架构' });
    await db.articles.bulkPut([
      {
        id: 'c1_a1',
        contentId: 'a1',
        contentType: 'answer',
        collectionId: 'c1',
        collectionTitle: '工程架构',
        title: '系统设计',
        url: 'https://www.zhihu.com/question/1/answer/a1',
        aiTriageRating: 'keep',
        aiSummary: '一篇扎实的系统架构综述。',
        tags: ['架构'],
        readProgress: 40,
      },
    ]);
    await db.readingQueue.put({
      id: 'c1_a1',
      articleId: 'c1_a1',
      contentId: 'a1',
      title: '系统设计',
      url: 'https://www.zhihu.com/question/1/answer/a1',
      collectionTitle: '工程架构',
      addedAt: 1000,
    });
    await db.followees.put({
      id: 'author_x',
      urlToken: 'author_x',
      name: '张工',
      url: 'https://www.zhihu.com/people/author_x',
      groupIds: ['special'],
      tags: ['一线实践'],
      activityStatus: 'active',
      updatedAt: 1000,
    });

    const snapshot = await buildSiteBadgesSnapshot({
      contentIds: ['a1', 'missing'],
      authorTokens: ['author_x'],
    });

    expect(snapshot.contentMap['a1']).toMatchObject({
      contentId: 'a1',
      rating: 'keep',
      summary: '一篇扎实的系统架构综述。',
      tags: ['架构'],
      inQueue: true,
      collectionTitles: ['工程架构'],
      readProgress: 40,
    });
    expect(snapshot.contentMap['missing']).toBeUndefined();
    expect(snapshot.authorMap['author_x']).toMatchObject({
      authorName: '张工',
      tags: ['一线实践'],
      isSpecialFollow: true,
    });
  });

  it('addSiteContentTag、addSiteAuthorTag 与 reportSiteReadProgress 能双向回写数据库', async () => {
    await db.articles.put({
      id: 'c1_a2',
      contentId: 'a2',
      contentType: 'article',
      collectionId: 'c1',
      collectionTitle: '默认',
      title: '测试文章',
      url: 'https://zhuanlan.zhihu.com/p/a2',
      tags: ['原有'],
    });

    const contentTagRes = await addSiteContentTag({ contentId: 'a2', tagName: '#深度长文' });
    expect(contentTagRes.tags).toEqual(['原有', '深度长文']);
    const updatedArticle = await db.articles.get('c1_a2');
    expect(updatedArticle?.tags).toEqual(['原有', '深度长文']);

    const authorTagRes = await addSiteAuthorTag({
      authorToken: 'new_creator',
      authorName: '新答主',
      tagName: '机器学习',
    });
    expect(authorTagRes.tags).toEqual(['机器学习']);
    const createdFollowee = await db.followees.get('new_creator');
    expect(createdFollowee?.name).toBe('新答主');

    const progressRes = await reportSiteReadProgress({ contentId: 'a2', progress: 90 });
    expect(progressRes).toEqual({ readProgress: 90, readCompleted: true });
    const regressed = await reportSiteReadProgress({ contentId: 'a2', progress: 20 });
    expect(regressed).toEqual({ readProgress: 90, readCompleted: true });
  });
});
