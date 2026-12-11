/**
 * 网页与知乎内容本地提取器（Feature #1）：
 * - 知乎问答/专栏/想法页面：提取标题、作者、赞同数、正文、热评；
 * - 任意普通网页：启发式正文识别并转为干净 Markdown（无网络请求）。
 */

export interface ExtractedPageData {
  kind: 'zhihu' | 'web';
  url: string;
  title: string;
  author?: string;
  authorToken?: string;
  published?: string;
  contentId?: string;
  contentType?: 'answer' | 'article' | 'pin' | 'question' | string;
  excerpt: string;
  bodyText: string;
  pageMarkdown: string;
  hotComments: string[];
  wordCount: number;
}

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'spm_id_from',
  'vd_source',
]);

export function normalizePageUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    u.hash = '';
    for (const key of Array.from(u.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key)) u.searchParams.delete(key);
    }
    return u.toString();
  } catch {
    return rawUrl.trim();
  }
}

export function isZhihuUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'zhihu.com' || host.endsWith('.zhihu.com');
  } catch {
    return false;
  }
}

export function parseZhihuContentUrl(rawUrl: string): {
  contentId: string;
  contentType: 'answer' | 'article' | 'pin' | 'question';
} | null {
  try {
    const u = new URL(rawUrl);
    const path = u.pathname;
    const answerMatch = path.match(/\/question\/\d+\/answer\/(\d+)/);
    if (answerMatch?.[1]) return { contentId: answerMatch[1], contentType: 'answer' };

    const articleMatch = path.match(/\/p\/(\d+)/);
    if (u.hostname.includes('zhuanlan') && articleMatch?.[1]) {
      return { contentId: articleMatch[1], contentType: 'article' };
    }

    const pinMatch = path.match(/\/pin\/(\d+)/);
    if (pinMatch?.[1]) return { contentId: pinMatch[1], contentType: 'pin' };

    const questionMatch = path.match(/\/question\/(\d+)/);
    if (questionMatch?.[1]) return { contentId: questionMatch[1], contentType: 'question' };
    return null;
  } catch {
    return null;
  }
}

function cleanText(raw: string | null | undefined): string {
  return (raw || '').replace(/\u00a0/g, ' ').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'NAV', 'FOOTER', 'ASIDE', 'IFRAME']);

/**
 * 提取纯文本时跳过 script/style/nav 等噪声节点，避免脚本代码混入正文
 */
function extractPlainTextSkippingNoise(root: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      const text = node.nodeValue || '';
      if (text) parts.push(text);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (SKIP_TAGS.has(el.tagName)) return;
    const isBlock = /^(P|DIV|SECTION|ARTICLE|H[1-6]|LI|TR|BLOCKQUOTE|PRE)$/i.test(el.tagName);
    if (isBlock && parts.length > 0) parts.push('\n');
    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }
    if (isBlock) parts.push('\n');
  };
  walk(root);
  return cleanText(parts.join(''));
}

function nodeToMarkdown(node: Node): string {
  if (node.nodeType === 3) {
    return (node.textContent || '').replace(/\s+/g, ' ');
  }
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (SKIP_TAGS.has(tag)) return '';

  const childrenMd = () => Array.from(el.childNodes).map(nodeToMarkdown).join('');

  if (tag === 'BR') return '\n';
  if (tag === 'HR') return '\n\n---\n\n';
  if (/^H[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const text = childrenMd().trim();
    return text ? `\n\n${'#'.repeat(level)} ${text}\n\n` : '';
  }
  if (tag === 'P') {
    const text = childrenMd().trim();
    return text ? `\n\n${text}\n\n` : '';
  }
  if (tag === 'BLOCKQUOTE') {
    const text = childrenMd().trim();
    if (!text) return '';
    return `\n\n${text.split('\n').map((l) => `> ${l}`).join('\n')}\n\n`;
  }
  if (tag === 'PRE') {
    const code = (el.textContent || '').trim();
    return code ? `\n\n\`\`\`\n${code}\n\`\`\`\n\n` : '';
  }
  if (tag === 'CODE') {
    const code = (el.textContent || '').trim();
    return code ? `\`${code}\`` : '';
  }
  if (tag === 'STRONG' || tag === 'B') {
    const t = childrenMd().trim();
    return t ? `**${t}**` : '';
  }
  if (tag === 'EM' || tag === 'I') {
    const t = childrenMd().trim();
    return t ? `*${t}*` : '';
  }
  if (tag === 'A') {
    const href = el.getAttribute('href') || '';
    const t = childrenMd().trim();
    if (!t) return '';
    return href && /^https?:\/\//i.test(href) ? `[${t}](${href})` : t;
  }
  if (tag === 'IMG') {
    const src = el.getAttribute('src') || el.getAttribute('data-original') || '';
    const alt = (el.getAttribute('alt') || '').trim();
    return src && /^https?:\/\//i.test(src) ? `\n\n![${alt}](${src})\n\n` : '';
  }
  if (tag === 'LI') {
    const t = childrenMd().trim();
    return t ? `- ${t}\n` : '';
  }
  if (tag === 'UL' || tag === 'OL') {
    const t = childrenMd().trim();
    return t ? `\n\n${t}\n\n` : '';
  }

  return childrenMd();
}

function scoreWebContainer(el: Element): number {
  const cls = `${el.className || ''} ${el.id || ''}`.toLowerCase();
  if (/(nav|sidebar|footer|header|comment|recommend|ad-|ads|popup|modal|cookie)/.test(cls)) {
    return -100;
  }
  const paragraphs = el.querySelectorAll('p').length;
  const textLen = (el.textContent || '').trim().length;
  return textLen + paragraphs * 80;
}

function pickMainContainer(doc: Document): Element | null {
  const direct =
    doc.querySelector('article') ||
    doc.querySelector('main') ||
    doc.querySelector('[role="main"]') ||
    doc.querySelector('.post-content, .article-content, .entry-content, .markdown-body');
  if (direct && (direct.textContent || '').trim().length > 120) {
    return direct;
  }

  const candidates = Array.from(doc.querySelectorAll('section, div, main, article'));
  let best: Element | null = null;
  let bestScore = 0;
  for (const el of candidates) {
    const score = scoreWebContainer(el);
    if (score > bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best || doc.body;
}

export function extractFromDocument(doc: Document, rawUrl: string): ExtractedPageData {
  const url = normalizePageUrl(rawUrl);
  const zhihu = isZhihuUrl(url);
  const parsedZhihu = zhihu ? parseZhihuContentUrl(url) : null;

  const ogTitle = doc.querySelector('meta[property="og:title"]')?.getAttribute('content');
  const metaAuthor = doc.querySelector('meta[name="author"]')?.getAttribute('content');
  const metaPub =
    doc.querySelector('meta[property="article:published_time"]')?.getAttribute('content') ||
    doc.querySelector('time')?.getAttribute('datetime') ||
    undefined;

  if (zhihu) {
    const titleEl =
      doc.querySelector('h1.QuestionHeader-title') ||
      doc.querySelector('h1.Post-Title') ||
      doc.querySelector('h1');
    const title = cleanText(titleEl?.textContent || ogTitle || doc.title) || '知乎内容';

    const authorEl =
      doc.querySelector('.AuthorInfo-name a, .Post-Author a') ||
      doc.querySelector('.AuthorInfo-name');
    const author = cleanText(authorEl?.textContent || metaAuthor) || undefined;
    const authorHref = authorEl?.getAttribute('href') || '';
    const tokenMatch = authorHref.match(/\/people\/([^/?#]+)/);
    const authorToken = tokenMatch?.[1];

    const contentEl =
      doc.querySelector('.AnswerItem .RichContent-inner') ||
      doc.querySelector('.Post-RichTextContainer .RichText') ||
      doc.querySelector('.RichContent-inner') ||
      doc.querySelector('.PinItem-content-inner') ||
      doc.querySelector('article') ||
      doc.body;

    const md = cleanText(contentEl ? nodeToMarkdown(contentEl) : '');
    const bodyText = contentEl ? extractPlainTextSkippingNoise(contentEl) || md : md;

    const commentNodes = Array.from(
      doc.querySelectorAll('.CommentContent, .CommentItemV2-metaSibling .RichText')
    ).slice(0, 5);
    const hotComments = commentNodes
      .map((c) => cleanText(c.textContent).slice(0, 160))
      .filter(Boolean);

    return {
      kind: 'zhihu',
      url,
      title,
      author,
      authorToken,
      published: metaPub,
      contentId: parsedZhihu?.contentId,
      contentType: parsedZhihu?.contentType,
      excerpt: bodyText.slice(0, 220),
      bodyText,
      pageMarkdown: md || bodyText,
      hotComments,
      wordCount: bodyText.length,
    };
  }

  const title = cleanText(ogTitle || doc.querySelector('h1')?.textContent || doc.title) || url;
  const author = cleanText(metaAuthor) || undefined;
  const container = pickMainContainer(doc);
  const md = cleanText(container ? nodeToMarkdown(container) : '');
  const bodyText = container ? extractPlainTextSkippingNoise(container) || md : md;

  return {
    kind: 'web',
    url,
    title,
    author,
    published: metaPub,
    excerpt: bodyText.slice(0, 220),
    bodyText,
    pageMarkdown: md || bodyText,
    hotComments: [],
    wordCount: bodyText.length,
  };
}

export async function extractActiveTabContent(tabId: number): Promise<ExtractedPageData> {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const url = location.href;
      const title =
        document.querySelector('meta[property="og:title"]')?.getAttribute('content') ||
        document.querySelector('h1.QuestionHeader-title, h1.Post-Title, h1')?.textContent ||
        document.title ||
        url;
      const authorEl =
        document.querySelector('.AuthorInfo-name a, .Post-Author a') ||
        document.querySelector('.AuthorInfo-name');
      const author =
        authorEl?.textContent ||
        document.querySelector('meta[name="author"]')?.getAttribute('content') ||
        '';
      const authorHref = authorEl?.getAttribute('href') || '';
      const published =
        document.querySelector('meta[property="article:published_time"]')?.getAttribute('content') ||
        document.querySelector('time')?.getAttribute('datetime') ||
        '';
      const isZhihu = location.hostname.endsWith('zhihu.com');
      const targetEl = isZhihu
        ? document.querySelector(
            '.AnswerItem .RichContent-inner, .Post-RichTextContainer .RichText, .RichContent-inner, .PinItem-content-inner, article'
          ) || document.body
        : document.querySelector('article, main, [role="main"]') || document.body;

      const clone = targetEl.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('script, style, nav, aside, footer, noscript').forEach((n) => n.remove());
      const bodyText = (clone.innerText || clone.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
      const comments = isZhihu
        ? Array.from(document.querySelectorAll('.CommentContent, .CommentItemV2-metaSibling .RichText'))
            .slice(0, 5)
            .map((el) => (el.textContent || '').trim().slice(0, 160))
            .filter(Boolean)
        : [];
      return { url, title: title.trim(), author: author.trim(), authorHref, published, bodyText, comments };
    },
  });

  const raw = results?.[0]?.result as
    | {
        url: string;
        title: string;
        author: string;
        authorHref: string;
        published: string;
        bodyText: string;
        comments: string[];
      }
    | undefined;

  if (!raw) {
    throw new Error('未能读取到页面正文（可能是浏览器受限页面）');
  }

  const normalizedUrl = normalizePageUrl(raw.url);
  const zhihu = isZhihuUrl(normalizedUrl);
  const parsedZhihu = zhihu ? parseZhihuContentUrl(normalizedUrl) : null;
  const tokenMatch = raw.authorHref.match(/\/people\/([^/?#]+)/);

  return {
    kind: zhihu ? 'zhihu' : 'web',
    url: normalizedUrl,
    title: raw.title || normalizedUrl,
    author: raw.author || undefined,
    authorToken: tokenMatch?.[1],
    published: raw.published || undefined,
    contentId: parsedZhihu?.contentId,
    contentType: parsedZhihu?.contentType,
    excerpt: raw.bodyText.slice(0, 220),
    bodyText: raw.bodyText,
    pageMarkdown: raw.bodyText,
    hotComments: raw.comments,
    wordCount: raw.bodyText.length,
  };
}
