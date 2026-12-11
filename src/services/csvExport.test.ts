import { describe, expect, it } from 'vitest';
import { escapeCsvCell, formatArticlesToCsv, formatFolloweesToCsv } from './csvExport';

describe('csvExport', () => {
  it('正确转义引号、逗号与换行', () => {
    expect(escapeCsvCell('普通文本')).toBe('普通文本');
    expect(escapeCsvCell('含,逗号')).toBe('"含,逗号"');
    expect(escapeCsvCell('含"双引号"\n换行')).toBe('"含""双引号""\n换行"');
  });

  it('将收藏文章格式化为带 BOM 的标准 CSV', () => {
    const csv = formatArticlesToCsv([
      {
        id: 'c1_a1',
        contentId: 'a1',
        contentType: 'answer',
        collectionId: 'c1',
        collectionTitle: '工程',
        title: '系统设计, 第一篇',
        authorName: '张工',
        url: 'https://www.zhihu.com/question/1/answer/a1',
        aiTriageRating: 'keep',
        tags: ['架构', '后端'],
        userNote: '值得二刷',
        userKept: true,
        readProgress: 90,
        readCompleted: true,
        voteupCount: 120,
      },
    ]);
    expect(csv.startsWith('\ufeff标题,作者,收藏夹')).toBe(true);
    expect(csv).toContain('"系统设计, 第一篇"');
    expect(csv).toContain('架构 | 后端');
    expect(csv).toContain('值得二刷');
    expect(csv).toContain('100% (已读)');
  });

  it('将创作者关注列表格式化为 CSV 并映射分组名', () => {
    const csv = formatFolloweesToCsv(
      [
        {
          id: 'u1',
          urlToken: 'u1',
          name: '李四',
          url: 'https://www.zhihu.com/people/u1',
          groupIds: ['special', 'g1'],
          tags: ['AI', '工程'],
          activityStatus: 'dormant',
          followerCount: 1000,
          updatedAt: 1000,
        },
      ],
      new Map([['g1', '技术大牛']])
    );
    expect(csv).toContain('长期停更');
    expect(csv).toContain('特别关注 | 技术大牛');
    expect(csv).toContain('AI | 工程');
  });
});
