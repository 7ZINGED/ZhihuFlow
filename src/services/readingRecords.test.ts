import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import {
  buildRecordId,
  clearNonStarredConversations,
  enforceConversationLimit,
  formatRecordToMarkdown,
  saveConversation,
  toggleRecordStar,
  upsertReadingRecord,
} from './readingRecords';

describe('readingRecords', () => {
  beforeEach(async () => {
    await db.readingRecords.clear();
    await db.conversations.clear();
  });

  it('为知乎和网页生成稳定唯一的记录 ID', () => {
    expect(buildRecordId({ kind: 'zhihu', contentId: '12345', url: 'https://www.zhihu.com/question/1/answer/12345' })).toBe(
      'zhihu:12345'
    );
    expect(buildRecordId({ kind: 'web', url: 'https://example.com/a?utm_source=t#h' })).toBe(
      'web:https://example.com/a'
    );
  });

  it('星标记录的对话豁免数量上限淘汰与清空全部对话', async () => {
    const starredRec = await upsertReadingRecord({
      kind: 'web',
      url: 'https://starred.example.com',
      title: '星标文章',
      starred: true,
    });
    const normal1 = await upsertReadingRecord({
      kind: 'web',
      url: 'https://n1.example.com',
      title: '普通1',
    });
    const normal2 = await upsertReadingRecord({
      kind: 'web',
      url: 'https://n2.example.com',
      title: '普通2',
    });

    await saveConversation({
      conversationId: 'c-star',
      recordId: starredRec.id,
      title: starredRec.title,
      url: starredRec.url,
      messages: [{ role: 'user', content: '留存的问题', createdAt: 1 }],
      limit: 1,
    });
    await saveConversation({
      conversationId: 'c-n1',
      recordId: normal1.id,
      title: normal1.title,
      url: normal1.url,
      messages: [{ role: 'user', content: '旧问题', createdAt: 2 }],
      limit: 1,
    });
    await new Promise((r) => setTimeout(r, 5));
    await saveConversation({
      conversationId: 'c-n2',
      recordId: normal2.id,
      title: normal2.title,
      url: normal2.url,
      messages: [{ role: 'user', content: '新问题', createdAt: 3 }],
      limit: 1,
    });

    await enforceConversationLimit(1);
    const remaining = await db.conversations.toArray();
    expect(remaining.map((c) => c.id).sort()).toEqual(['c-n2', 'c-star']);

    const cleared = await clearNonStarredConversations();
    expect(cleared).toEqual({ deleted: 1, keptStarred: 1 });
    expect((await db.conversations.toArray()).map((c) => c.id)).toEqual(['c-star']);
  });

  it('取消星标后若非星标对话超限，会按最旧淘汰超额部分', async () => {
    const rec = await upsertReadingRecord({
      kind: 'web',
      url: 'https://unstar.example.com',
      title: '即将取消星标',
      starred: true,
    });
    await saveConversation({
      conversationId: 'c1',
      recordId: rec.id,
      title: rec.title,
      url: rec.url,
      messages: [{ role: 'user', content: 'Q1', createdAt: 1 }],
      limit: 10,
    });
    await saveConversation({
      conversationId: 'c2',
      recordId: rec.id,
      title: rec.title,
      url: rec.url,
      messages: [{ role: 'user', content: 'Q2', createdAt: 2 }],
      limit: 10,
    });

    const toggled = await toggleRecordStar(rec.id, 1);
    expect(toggled.starred).toBe(false);
    expect(toggled.trimmedCount).toBe(1);
    expect(await db.conversations.count()).toBe(1);
  });

  it('导出的 Markdown 对星标记录写入 starred: true 与备注/对话', () => {
    const md = formatRecordToMarkdown(
      {
        id: 'web:https://a.com',
        kind: 'web',
        url: 'https://a.com',
        title: '测试标题',
        starred: true,
        tags: ['深度阅读'],
        userNote: '很重要',
        aiSummary: '核心总结',
        createdAt: 1000,
        updatedAt: 1000,
      },
      [
        {
          id: 'c1',
          recordId: 'web:https://a.com',
          title: '测试标题',
          url: 'https://a.com',
          messages: [
            { role: 'user', content: '讲了什么？', createdAt: 1 },
            { role: 'assistant', content: '讲了重点。', createdAt: 2 },
          ],
          createdAt: 1,
          updatedAt: 2,
        },
      ]
    );

    expect(md).toContain('starred: true');
    expect(md).toContain('很重要');
    expect(md).toContain('讲了重点。');
  });
});
