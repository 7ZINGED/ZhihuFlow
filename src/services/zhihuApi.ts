import { type ZhihuArticleItem, type ZhihuCollection } from '../db';

/**
 * 抓取当前已登录知乎用户的 xsrf-token
 */
export async function getZhihuXsrfToken(): Promise<string> {
  const cookie = await chrome.cookies.get({
    url: 'https://www.zhihu.com',
    name: '_xsrf',
  });
  return cookie?.value || '';
}

/**
 * 获取请求所需的 Headers
 */
export async function getZhihuHeaders(): Promise<HeadersInit> {
  const xsrf = await getZhihuXsrfToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-requested-with': 'fetch',
  };
  if (xsrf) {
    headers['x-xsrftoken'] = xsrf;
  }
  return headers;
}

/**
 * 从当前打开的知乎页面标签中直接提取收藏夹列表（100% 成功，不受 x-zse-96 签名拦截）
 */
export async function scrapeCollectionsFromActiveTab(): Promise<ZhihuCollection[]> {
  const tabs = await chrome.tabs.query({ url: '*://www.zhihu.com/*' });
  const activeTab = tabs[0];
  if (!activeTab?.id) {
    throw new Error('未检测到已打开的知乎页面，请先在浏览器任意标签页打开知乎！');
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId: activeTab.id },
    func: () => {
      // 1. 尝试直接从页面 HTML DOM 提取
      const items = document.querySelectorAll('.SelfCollectionItem-innerContainer, .CollectionsItem, .Favlists-item');
      if (items.length > 0) {
        const list: any[] = [];
        items.forEach((item) => {
          const titleEl = item.querySelector('a.SelfCollectionItem-title, .Favlists-itemTitle a, h2 a');
          const descEl = item.querySelector('.SelfCollectionItem-description, .Favlists-itemDesc');
          const metaEl = item.querySelector('.SelfCollectionItem-meta, .Favlists-itemMeta');

          if (titleEl) {
            const url = (titleEl as HTMLAnchorElement).href;
            const match = url.match(/\/collection\/(\d+)/);
            if (match) {
              const id = match[1];
              if (!id) return;
              const title = titleEl.textContent?.trim() || '未命名收藏夹';
              let count = 0;
              if (metaEl) {
                const countMatch = metaEl.textContent?.match(/(\d+)\s*条内容/);
                if (countMatch?.[1]) count = parseInt(countMatch[1], 10);
              }
              list.push({
                id,
                title,
                itemCount: count,
                description: descEl?.textContent?.trim() || '',
                updatedTime: Date.now(),
              });
            }
          }
        });
        if (list.length > 0) return list;
      }

      // 2. 备用方式：从知乎网页全局初始数据提取 (window.__INITIAL_STATE__)
      try {
        const state = (window as any).__INITIAL_STATE__;
        if (state?.entities?.favlists) {
          return Object.values(state.entities.favlists).map((fav: any) => ({
            id: String(fav.id),
            title: fav.title,
            itemCount: fav.item_count || fav.items_count || 0,
            description: fav.description || '',
            updatedTime: fav.updated_time ? fav.updated_time * 1000 : Date.now(),
          }));
        }
      } catch (e) {
        console.warn('提取 initial state 失败', e);
      }

      return null;
    },
  });

  const scraped = results?.[0]?.result;
  if (Array.isArray(scraped) && scraped.length > 0) {
    return scraped as ZhihuCollection[];
  }

  return [];
}

export async function fetchCurrentUserToken(): Promise<string> {
  const headers = await getZhihuHeaders();
  const meRes = await fetch('https://www.zhihu.com/api/v4/me', { headers });
  if (!meRes.ok) {
    throw new Error('未登录知乎或无法读取当前用户信息');
  }
  const meData = await meRes.json();
  const token = meData.url_token || meData.id;
  if (!token) throw new Error('未能解析当前知乎用户标识');
  return String(token);
}

/**
 * 获取当前登录用户的收藏夹列表 (双模驱动：官方API全量分页优先，DOM 页面提取回退)
 */
export async function fetchUserCollectionsList(): Promise<ZhihuCollection[]> {
  // 1. 优先使用官方 API 全量分页获取（最完整、包含准确条目数）
  try {
    const headers = await getZhihuHeaders();
    const urlToken = await fetchCurrentUserToken();

    const collections: ZhihuCollection[] = [];
    let nextUrl: string | null = `https://www.zhihu.com/api/v4/members/${urlToken}/collections?offset=0&limit=20`;

    while (nextUrl) {
      const res: Response = await fetch(nextUrl, { headers });
      if (!res.ok) break;
      const data: any = await res.json();
      if (Array.isArray(data.data)) {
        for (const item of data.data) {
          const count = item.item_count ?? item.items_count ?? item.itemCount ?? item.total_count ?? 0;
          collections.push({
            id: String(item.id),
            title: item.title,
            itemCount: count,
            description: item.description || '',
            isPrivate: item.is_public === false,
            updatedTime: item.updated_time ? item.updated_time * 1000 : Date.now(),
          });
        }
      }
      nextUrl = data.paging?.is_end ? null : data.paging?.next;
    }

    if (collections.length > 0) {
      return collections;
    }
  } catch (apiErr) {
    console.warn('[ZhihuFlow] API 获取收藏夹列表异常，尝试从标签页提取回退...', apiErr);
  }

  // 2. 回退方案：从当前已打开的知乎标签页 DOM 提取
  try {
    const list = await scrapeCollectionsFromActiveTab();
    if (list.length > 0) {
      console.log('[ZhihuFlow] 成功从知乎页面回退获取收藏夹列表:', list);
      return list;
    }
  } catch (err) {
    console.warn('[ZhihuFlow] 标签页 DOM 提取亦未命中', err);
  }

  return [];
}

export interface CollectionFetchResult {
  items: ZhihuArticleItem[];
  /**
   * 是否完整走完主接口分页（最后一页 is_end=true）。
   * 备用接口只取第一页、响应结构异常或缺分页信息时为 false。
   * 只有 complete=true 才能用它做成员关系差集，否则会把未抓到的正常成员误判为已取消收藏。
   */
  complete: boolean;
}

/**
 * 分页拉取单个收藏夹下的所有收藏内容条目，并附带抓取完整性标志。
 */
export async function fetchCollectionContentsDetailed(
  collectionId: string,
  collectionTitle: string,
  onProgress?: (loaded: number) => void
): Promise<CollectionFetchResult> {
  const headers = await getZhihuHeaders();
  const articles: ZhihuArticleItem[] = [];
  let nextUrl: string | null = `https://www.zhihu.com/api/v4/collections/${collectionId}/items?offset=0&limit=20`;

  while (nextUrl) {
    const res: Response = await fetch(nextUrl, { headers });
    if (!res.ok) {
      // 备用接口 /contents：只取第一页，无法保证完整，禁止用于差集
      const backupRes = await fetch(`https://www.zhihu.com/api/v4/collections/${collectionId}/contents?offset=0&limit=20`, { headers });
      if (!backupRes.ok) {
        throw new Error(`获取收藏夹内容失败 [HTTP ${res.status}]，可能触发知乎风控，请刷新知乎网页后重试。`);
      }
      const bData = await backupRes.json();
      if (Array.isArray(bData.data)) {
        for (const raw of bData.data) {
          articles.push(formatRawContent(raw, collectionId, collectionTitle));
        }
      }
      if (onProgress) onProgress(articles.length);
      return { items: articles, complete: false };
    }

    const data: any = await res.json();
    if (!Array.isArray(data.data)) {
      // 响应结构异常，已抓到的部分不足以判定差集
      return { items: articles, complete: false };
    }
    for (const raw of data.data) {
      articles.push(formatRawContent(raw, collectionId, collectionTitle));
    }

    if (onProgress) onProgress(articles.length);

    if (data.paging?.is_end) {
      return { items: articles, complete: true };
    }
    nextUrl = data.paging?.next || null;
    if (!nextUrl) {
      // 既无 is_end 也无 next：分页信息缺失，保守认定不完整
      return { items: articles, complete: false };
    }
  }

  return { items: articles, complete: false };
}

/**
 * 分页拉取单个收藏夹下的所有收藏内容条目。
 * 保留原签名供简介生成 / 自动整理等只读场景使用；差集场景请用 Detailed 版本。
 */
export async function fetchCollectionContents(
  collectionId: string,
  collectionTitle: string,
  onProgress?: (loaded: number) => void
): Promise<ZhihuArticleItem[]> {
  const { items } = await fetchCollectionContentsDetailed(collectionId, collectionTitle, onProgress);
  return items;
}

function formatRawContent(raw: any, collectionId: string, collectionTitle: string): ZhihuArticleItem {
  // 知乎 API 常见结构：raw.content (问答/专栏/想法), raw.pin (想法), raw.target (部分聚合端点)
  const content = raw.content || raw.target || raw.pin;

  // 1. 如果完全没有内容实体，说明是被知乎彻底下架/原作者物理删除或封禁的“幽灵条目”
  if (!content) {
    const rawId = raw.id || raw.created_time || Math.floor(Math.random() * 1000000);
    return {
      id: `${collectionId}_deleted_${rawId}`,
      contentId: String(rawId),
      contentType: 'deleted',
      collectionId,
      collectionTitle,
      title: '（该内容已被原作者删除、设为私密或已被知乎屏蔽）',
      url: 'https://www.zhihu.com',
      isDeletedOrInvalid: true,
      createdTime: raw.created_time ? raw.created_time * 1000 : Date.now(),
    };
  }

  // 2. 正常内容解析
  const isQuestionAnswer = content.type === 'answer';
  const isPin = content.type === 'pin';
  const isArticle = content.type === 'article' || content.type === 'post';

  let title = '知乎内容';
  if (isQuestionAnswer) {
    title = content.question?.title || '知乎问答';
  } else if (isArticle) {
    title = content.title || '知乎专栏/文章';
  } else if (isPin) {
    title = '知乎想法: ' + (content.excerpt_title || (typeof content.content === 'string' ? content.content.slice(0, 30) : '想法动态'));
  } else {
    title = content.title || content.question?.title || '知乎条目';
  }

  const authorName = content.author?.name || '匿名用户';
  const authorAvatar = content.author?.avatar_url || '';
  const authorToken =
    typeof content.author?.url_token === 'string' && content.author.url_token.trim()
      ? content.author.url_token.trim()
      : undefined;
  
  let url = content.url || '';
  if (!url) {
    url = `https://www.zhihu.com/${content.type || 'answer'}/${content.id}`;
  }
  url = url.replace(/^http:/, 'https:');

  // 正文清洗与类型安全
  let cleanText = '';
  if (typeof content.content === 'string') {
    cleanText = content.content.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
  } else if (typeof content.excerpt === 'string') {
    cleanText = content.excerpt.replace(/<[^>]+>/g, '').trim();
  } else if (typeof content.description === 'string') {
    cleanText = content.description.replace(/<[^>]+>/g, '').trim();
  } else if (typeof content.content === 'object' && content.content !== null) {
    cleanText = content.content.text || content.content.body || '';
  }

  return {
    id: `${collectionId}_${content.id || raw.id}`,
    contentId: String(content.id || raw.id),
    contentType: content.type || 'unknown',
    collectionId,
    collectionTitle,
    title,
    authorName,
    authorAvatar,
    authorToken,
    url,
    createdTime: content.created_time ? content.created_time * 1000 : raw.created_time * 1000,
    updatedTime: content.updated_time ? content.updated_time * 1000 : Date.now(),
    voteupCount: content.voteup_count || 0,
    commentCount: content.comment_count || 0,
    fullContent: cleanText,
    isDeletedOrInvalid: false,
  };
}

/**
 * 将某条内容移动到目标收藏夹
 */
export async function moveArticleBetweenCollections(
  contentId: string,
  contentType: string,
  sourceCollectionId: string,
  targetCollectionId: string
): Promise<void> {
  const headers = await getZhihuHeaders();

  const addRes = await fetch(
    `https://www.zhihu.com/api/v4/collections/${targetCollectionId}/contents?content_id=${contentId}&content_type=${contentType}`,
    {
      method: 'POST',
      headers,
      body: '{}',
    }
  );
  if (!addRes.ok) {
    const errText = await addRes.text();
    let isAlreadyFavorited = false;
    try {
      const errJson = JSON.parse(errText);
      // 知乎错误码 106: "您已经收藏过该内容" (说明目标收藏夹中本来就有此条目，添加阶段视为已满足)
      if (errJson?.error?.code === 106 || errJson?.error?.message?.includes('已经收藏过')) {
        isAlreadyFavorited = true;
      }
    } catch (_) {}

    if (!isAlreadyFavorited) {
      throw new Error(`移动添加至目标收藏夹失败: ${errText}`);
    }
  }

  const rmRes = await fetch(
    `https://www.zhihu.com/api/v4/collections/${sourceCollectionId}/contents/${contentId}?content_type=${contentType}`,
    {
      method: 'DELETE',
      headers,
    }
  );
  if (!rmRes.ok) {
    const err = await rmRes.text();
    throw new Error(`从原收藏夹移出失败: ${err}`);
  }
}

/**
 * 彻底取消收藏
 */
export async function removeArticleFromCollection(
  contentId: string,
  contentType: string,
  collectionId: string
): Promise<void> {
  const headers = await getZhihuHeaders();
  const res = await fetch(
    `https://www.zhihu.com/api/v4/collections/${collectionId}/contents/${contentId}?content_type=${contentType}`,
    {
      method: 'DELETE',
      headers,
    }
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`取消收藏失败: ${err}`);
  }
}

/**
 * 调用知乎 API 更新收藏夹描述简介 (同步到知乎线上)
 */
export async function updateCollectionDescription(
  collectionId: string,
  title: string,
  description: string
): Promise<void> {
  const headers = await getZhihuHeaders();
  const res = await fetch(`https://www.zhihu.com/api/v4/collections/${collectionId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      title,
      description,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`更新收藏夹简介失败: ${err}`);
  }
}

export async function createCollection(
  title: string,
  description: string = '',
  isPrivate: boolean = false
): Promise<ZhihuCollection> {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw new Error('收藏夹名称不能为空');
  const headers = await getZhihuHeaders();
  const res = await fetch('https://www.zhihu.com/api/v4/collections', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title: cleanTitle,
      description: description.trim(),
      is_public: !isPrivate,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`创建收藏夹失败: ${err}`);
  }
  const json = await res.json();
  const id = json?.id ?? json?.data?.id;
  if (!id) throw new Error('知乎未返回新收藏夹 ID');
  return {
    id: String(id),
    title: json?.title ?? json?.data?.title ?? cleanTitle,
    description: json?.description ?? json?.data?.description ?? description.trim(),
    itemCount: 0,
    isPrivate,
    updatedTime: Date.now(),
    includedInTriage: true,
  };
}

export async function renameCollection(
  collectionId: string,
  title: string,
  description?: string,
  isPrivate?: boolean
): Promise<void> {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw new Error('收藏夹名称不能为空');
  const headers = await getZhihuHeaders();
  const body: Record<string, unknown> = { title: cleanTitle };
  if (description !== undefined) body.description = description;
  if (isPrivate !== undefined) body.is_public = !isPrivate;
  const res = await fetch(`https://www.zhihu.com/api/v4/collections/${collectionId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`修改收藏夹失败: ${err}`);
  }
}

export async function deleteCollection(collectionId: string): Promise<void> {
  const headers = await getZhihuHeaders();
  const res = await fetch(`https://www.zhihu.com/api/v4/collections/${collectionId}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`删除收藏夹失败: ${err}`);
  }
}

/**
 * 抓取单篇文章/回答的高赞热评 / 神评 (Top 5)
 */
export async function fetchHotComments(contentId: string, contentType: string): Promise<string[]> {
  try {
    const headers = await getZhihuHeaders();
    let typeName = 'answers';
    if (contentType === 'article' || contentType === 'post') {
      typeName = 'articles';
    } else if (contentType === 'pin') {
      typeName = 'pins';
    }

    // 优先尝试 comment_v5 根评论排序接口，失败则回退到 root_comments
    const endpoints = [
      `https://www.zhihu.com/api/v4/comment_v5/${typeName}/${contentId}/root_comment?order_by=score&limit=5`,
      `https://www.zhihu.com/api/v4/${typeName}/${contentId}/root_comments?limit=5&order=score`,
    ];

    for (const url of endpoints) {
      try {
        const res = await fetch(url, { headers });
        if (!res.ok) continue;
        const json = await res.json();
        if (Array.isArray(json.data) && json.data.length > 0) {
          const comments: string[] = [];
          for (const item of json.data.slice(0, 5)) {
            const rawContent = item.content || item.text || '';
            const clean = typeof rawContent === 'string'
              ? rawContent.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim()
              : '';
            const author = item.author?.name || item.author?.member?.name || '知友';
            const likes = item.vote_count ?? item.like_count ?? 0;
            if (clean) {
              comments.push(`${author} (赞同 ${likes}): ${clean.slice(0, 160)}`);
            }
          }
          if (comments.length > 0) return comments;
        }
      } catch (err) {
        // 继续尝试下一个端点
      }
    }
  } catch (e) {
    console.warn(`抓取评论失败 [${contentId}]:`, e);
  }
  return [];
}
