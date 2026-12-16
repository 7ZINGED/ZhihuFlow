import { describe, expect, it } from 'vitest';
import { extractFromDocument, isZhihuUrl, normalizePageUrl, parseZhihuContentUrl } from './pageExtract';

describe('pageExtract', () => {
  it('规范化页面 URL 并识别知乎内容类型', () => {
    expect(normalizePageUrl('https://example.com/post?utm_source=x&id=1#section')).toBe(
      'https://example.com/post?id=1'
    );
    expect(isZhihuUrl('https://zhuanlan.zhihu.com/p/123456')).toBe(true);
    expect(parseZhihuContentUrl('https://www.zhihu.com/question/11/answer/22')).toEqual({
      contentId: '22',
      contentType: 'answer',
    });
    expect(parseZhihuContentUrl('https://zhuanlan.zhihu.com/p/9988')).toEqual({
      contentId: '9988',
      contentType: 'article',
    });
  });

  it('提取普通网页正文并忽略导航与脚本', () => {
    const doc = new DOMParser().parseFromString(
      `<html><head><title>网页测试</title><meta name="author" content="Alice"/></head>
       <body>
         <nav>导航菜单</nav>
         <article>
           <h1>核心标题</h1>
           <p>第一段正文内容，包含<strong>重点</strong>。</p>
           <script>console.log("ignore")</script>
         </article>
         <footer>页脚版权</footer>
       </body></html>`,
      'text/html'
    );

    const extracted = extractFromDocument(doc, 'https://blog.example.com/post#top');
    expect(extracted.kind).toBe('web');
    expect(extracted.url).toBe('https://blog.example.com/post');
    expect(extracted.author).toBe('Alice');
    expect(extracted.pageMarkdown).toContain('# 核心标题');
    expect(extracted.pageMarkdown).toContain('**重点**');
    expect(extracted.bodyText).not.toContain('导航菜单');
    expect(extracted.bodyText).not.toContain('console.log');
  });

  it('提取知乎问答标题、作者、正文与热评', () => {
    const doc = new DOMParser().parseFromString(
      `<html><body>
        <h1 class="QuestionHeader-title">为什么需要本地优先？</h1>
        <div class="AuthorInfo-name"><a href="/people/zhangsan">张三</a></div>
        <div class="AnswerItem"><div class="RichContent-inner"><p>因为数据属于用户自己。</p></div></div>
        <div class="CommentContent">非常赞同这个观点</div>
      </body></html>`,
      'text/html'
    );

    const extracted = extractFromDocument(doc, 'https://www.zhihu.com/question/100/answer/200');
    expect(extracted.kind).toBe('zhihu');
    expect(extracted.contentId).toBe('200');
    expect(extracted.author).toBe('张三');
    expect(extracted.authorToken).toBe('zhangsan');
    expect(extracted.bodyText).toContain('因为数据属于用户自己');
    expect(extracted.hotComments).toEqual(['非常赞同这个观点']);
  });
});
