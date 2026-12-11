import {
  addSiteAuthorTag,
  addSiteContentTag,
  buildSiteBadgesSnapshot,
  reportSiteReadProgress,
} from '../src/services/siteBadgesBridge';

async function openExtensionPage(
  pagePath: string,
  params?: Record<string, string | undefined>
): Promise<void> {
  const baseUrl = chrome.runtime.getURL(pagePath);
  const query = new URLSearchParams();
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v) query.set(k, v);
    }
  }
  const targetUrl = query.toString() ? `${baseUrl}?${query.toString()}` : baseUrl;
  const existingTabs = await chrome.tabs.query({ url: `${baseUrl}*` });
  const existing = existingTabs[0];
  if (existing?.id) {
    await chrome.tabs.update(existing.id, {
      active: true,
      url: query.toString() ? targetUrl : undefined,
    });
    if (existing.windowId) {
      await chrome.windows?.update?.(existing.windowId, { focused: true }).catch(() => {});
    }
    return;
  }
  await chrome.tabs.create({ url: targetUrl });
}

export default defineBackground(() => {
  console.log('知流 · ZhihuFlow 后台服务已就绪');

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const action = message?.action as string | undefined;

    if (action === 'OPEN_DASHBOARD') {
      openExtensionPage('dashboard.html', {
        collectionId: typeof message.collectionId === 'string' ? message.collectionId : undefined,
        mode: typeof message.mode === 'string' ? message.mode : undefined,
        contentId: typeof message.contentId === 'string' ? message.contentId : undefined,
        tab: typeof message.tab === 'string' ? message.tab : undefined,
      })
        .then(() => sendResponse({ success: true }))
        .catch((err) => sendResponse({ success: false, error: err?.message || '打开分拣台失败' }));
      return true;
    }

    if (action === 'OPEN_HISTORY') {
      openExtensionPage('records.html', {
        recordId: typeof message.recordId === 'string' ? message.recordId : undefined,
      })
        .then(() => sendResponse({ success: true }))
        .catch((err) => sendResponse({ success: false, error: err?.message || '打开摘读记录失败' }));
      return true;
    }

    if (action === 'OPEN_SIDEPANEL') {
      const windowId = sender?.tab?.windowId;
      const openFn = async () => {
        if (windowId && chrome.sidePanel?.open) {
          await chrome.sidePanel.open({ windowId });
          return;
        }
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (activeTab?.windowId && chrome.sidePanel?.open) {
          await chrome.sidePanel.open({ windowId: activeTab.windowId });
          return;
        }
        await openExtensionPage('sidepanel.html');
      };
      openFn()
        .then(() => sendResponse({ success: true }))
        .catch((err) => sendResponse({ success: false, error: err?.message || '打开侧边栏失败' }));
      return true;
    }

    if (action === 'GET_SITE_BADGES') {
      buildSiteBadgesSnapshot({
        contentIds: Array.isArray(message.contentIds) ? message.contentIds : [],
        authorTokens: Array.isArray(message.authorTokens) ? message.authorTokens : [],
      })
        .then((data) => sendResponse({ success: true, data }))
        .catch((err) => sendResponse({ success: false, error: err?.message || '读取页面标记失败' }));
      return true;
    }

    if (action === 'ADD_CONTENT_TAG') {
      addSiteContentTag({
        contentId: String(message.contentId || ''),
        tagName: String(message.tagName || ''),
      })
        .then((data) => sendResponse({ success: true, ...data }))
        .catch((err) => sendResponse({ success: false, error: err?.message || '保存标签失败' }));
      return true;
    }

    if (action === 'ADD_AUTHOR_TAG') {
      addSiteAuthorTag({
        authorToken: String(message.authorToken || ''),
        authorName: typeof message.authorName === 'string' ? message.authorName : undefined,
        tagName: String(message.tagName || ''),
      })
        .then((data) => sendResponse({ success: true, ...data }))
        .catch((err) => sendResponse({ success: false, error: err?.message || '保存作者标签失败' }));
      return true;
    }

    if (action === 'REPORT_READ_PROGRESS') {
      reportSiteReadProgress({
        contentId: String(message.contentId || ''),
        progress: Number(message.progress || 0),
        completed: Boolean(message.completed),
      })
        .then((data) => sendResponse({ success: true, ...data }))
        .catch((err) => sendResponse({ success: false, error: err?.message || '上报阅读进度失败' }));
      return true;
    }

    return false;
  });

  chrome.action?.onClicked?.addListener(async () => {
    await openExtensionPage('dashboard.html');
  });
});
