import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db';
import {
  TAG_COLORS,
  deleteTagDefinition,
  listTagsByScope,
  pickNextTagColor,
  renameTagDefinition,
  upsertTagDefinition,
} from './tagSystem';

describe('tagSystem', () => {
  beforeEach(async () => {
    await db.tags.clear();
    await db.readingRecords.clear();
  });

  it('按 11 色色板依次分配不重复颜色', () => {
    expect(TAG_COLORS).toHaveLength(11);
    const next = pickNextTagColor([{ color: TAG_COLORS[0] ?? '#2563EB' }]);
    expect(next).toBe(TAG_COLORS[1]);
  });

  it('新建、重命名、删除结构化标签时同步更新记录与说明限制', async () => {
    const created = await upsertTagDefinition({
      scope: 'history',
      name: '  #系统架构 ',
      description: '分布式与架构设计文章'.repeat(10),
    });
    expect(created.name).toBe('系统架构');
    expect(created.description?.length).toBeLessThanOrEqual(80);

    await db.readingRecords.put({
      id: 'web:https://example.com',
      kind: 'web',
      url: 'https://example.com',
      title: '测试',
      tags: ['系统架构'],
      createdAt: 1,
      updatedAt: 1,
    });

    await renameTagDefinition({ scope: 'history', oldName: '系统架构', newName: '架构设计' });
    const rec = await db.readingRecords.get('web:https://example.com');
    expect(rec?.tags).toEqual(['架构设计']);
    expect((await listTagsByScope('history')).map((t) => t.name)).toEqual(['架构设计']);

    await deleteTagDefinition('history', '架构设计');
    const recAfter = await db.readingRecords.get('web:https://example.com');
    expect(recAfter?.tags).toEqual([]);
    expect(await listTagsByScope('history')).toEqual([]);
  });
});
