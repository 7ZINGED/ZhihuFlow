import { parseZhihuContentUrl } from '../src/services/pageExtract';
import {
  detectZhihuSurface,
  formatBadgeVerdictText,
  type SiteBadgeAuthorPayload,
  type SiteBadgeContentPayload,
  type SiteBadgeSnapshotResponse,
  type SiteBadgeTagMeta,
} from '../src/services/siteBadges';

const STYLE_ID = 'zhihuflow-site-styles';
const SIDEPANEL_PENDING_KEY = 'zh_sidepanel_pending_request';

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .zf-badge-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin: 6px 0 8px 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 12px;
      line-height: 1.4;
      position: relative;
      z-index: 5;
    }
    .zf-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid rgba(100,116,139,0.22);
      background: #f8fafc;
      color: #334155;
      cursor: default;
      user-select: none;
    }
    .zf-pill.tone-high { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
    .zf-pill.tone-mid { background: #fffbeb; color: #b45309; border-color: #fde68a; }
    .zf-pill.tone-low { background: #fff1f2; color: #be123c; border-color: #fecdd3; }
    .zf-pill.tone-done { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .zf-pill-btn {
      cursor: pointer;
      border: 1px dashed #94a3b8;
      background: transparent;
      color: #475569;
      padding: 2px 7px;
      border-radius: 999px;
      font-size: 11px;
    }
    .zf-pill-btn:hover { border-color: #2563eb; color: #2563eb; background: #eff6ff; }
    .zf-tag-popover {
      position: absolute;
      top: 100%;
      left: 0;
      margin-top: 4px;
      width: 220px;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 8px;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.16);
      z-index: 9999;
    }
    .zf-tag-popover input {
      width: 100%;
      box-sizing: border-box;
      padding: 5px 8px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 12px;
      margin-bottom: 6px;
      outline: none;
    }
    .zf-tag-popover input:focus { border-color: #2563eb; }
    .zf-tag-chips { display: flex; flex-wrap: wrap; gap: 4px; max-height: 110px; overflow-y: auto; }
    .zf-tag-chip {
      padding: 2px 7px;
      border-radius: 6px;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      font-size: 11px;
      cursor: pointer;
    }
    .zf-tag-chip:hover { background: #eff6ff; border-color: #93c5fd; color: #1d4ed8; }
    .zf-one-line-summary {
      margin: 8px 0 12px 0;
      padding: 8px 12px;
      border-radius: 12px;
      background: linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%);
      border: 1px solid #bfdbfe;
      color: #1e293b;
      font-size: 13px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .zf-floating-dock {
      position: fixed;
      right: 20px;
      bottom: 84px;
      z-index: 9990;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .zf-float-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 9px 14px;
      border-radius: 999px;
      border: none;
      background: linear-gradient(135deg, #2563eb 0%, #4f46e5 100%);
      color: #ffffff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 6px 20px rgba(37, 99, 235, 0.35);
      transition: transform 0.15s ease;
    }
    .zf-float-btn.secondary {
      background: #0f172a;
      box-shadow: 0 6px 18px rgba(15, 23, 42, 0.25);
    }
    .zf-float-btn:hover { transform: translateY(-2px); }
    .zf-focus-overlay {
      position: fixed;
      inset: 0;
      z-index: 2147483600;
      background: rgba(248, 250, 252, 0.98);
      color: #0f172a;
      overflow-y: auto;
      padding: 28px 20px 80px;
      font-family: -apple-system, BlinkMacSystemFont, "Noto Serif SC", "Segoe UI", sans-serif;
    }
    .zf-focus-overlay.dark {
      background: #0b1120;
      color: #e2e8f0;
    }
    .zf-focus-inner {
      max-width: 740px;
      margin: 0 auto;
    }
    .zf-focus-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 14px;
      margin-bottom: 22px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.25);
    }
    .zf-focus-body {
      font-size: 17px;
      line-height: 1.85;
      letter-spacing: 0.01em;
    }
    .zf-focus-body img { max-width: 100%; border-radius: 10px; margin: 14px 0; }
    .zf-focus-body p { margin: 14px 0; }
  `;
  document.head.appendChild(style);
}

interface DetectedTarget {
  hostEl: HTMLElement;
  anchorEl: HTMLElement;
  contentId?: string;
  authorToken?: string;
  authorName?: string;
  isDetailContainer?: boolean;
}

function extractTargetsFromDom(): DetectedTarget[] {
  const results: DetectedTarget[] = [];
  const seenHosts = new Set<HTMLElement>();

  const cardSelectors = [
    '.ContentItem',
    '.CollectionDetailPageItem',
    '.List-item',
    '.SearchResult-Card',
    '.Post-Main',
    '.ProfileHeader',
  ];

  const candidates = document.querySelectorAll(cardSelectors.join(','));
  candidates.forEach((node) => {
    const hostEl = node as HTMLElement;
    if (seenHosts.has(hostEl)) return;

    let contentId: string | undefined;
    const rawZop = hostEl.getAttribute('data-zop');
    if (rawZop) {
      try {
        const zop = JSON.parse(rawZop);
        if (zop?.itemId) contentId = String(zop.itemId);
      } catch {
        // 忽略非法 JSON
      }
    }

    if (!contentId) {
      const linkEl = hostEl.querySelector(
        'a[href*="/answer/"], a[href*="zhuanlan.zhihu.com/p/"], a[href*="/pin/"], meta[itemprop="url"]'
      );
      const href = linkEl?.getAttribute('href') || linkEl?.getAttribute('content') || '';
      const parsed = href ? parseZhihuContentUrl(href) : null;
      if (parsed?.contentId) contentId = parsed.contentId;
    }

    if (!contentId && (hostEl.matches('.Post-Main') || location.pathname.includes('/answer/'))) {
      const parsedPage = parseZhihuContentUrl(location.href);
      if (parsedPage?.contentId) contentId = parsedPage.contentId;
    }

    const authorLink =
      hostEl.querySelector('.AuthorInfo-name a, .Post-Author a') ||
      hostEl.querySelector('a[href*="/people/"]');
    const authorHref = authorLink?.getAttribute('href') || '';
    let authorToken = authorHref.match(/\/people\/([^/?#]+)/)?.[1];
    if (!authorToken && hostEl.matches('.ProfileHeader')) {
      authorToken = location.pathname.match(/^\/people\/([^/?#]+)/)?.[1];
    }
    const authorName =
      hostEl.querySelector('.ProfileHeader-name, .AuthorInfo-name')?.textContent?.trim() ||
      authorLink?.textContent?.trim() ||
      undefined;

    if (!contentId && !authorToken) return;
    seenHosts.add(hostEl);

    const anchorEl =
      (hostEl.querySelector(
        '.ContentItem-title, .Post-Title, .ProfileHeader-name, .AuthorInfo'
      ) as HTMLElement | null) ?? hostEl;

    results.push({
      hostEl,
      anchorEl,
      contentId,
      authorToken,
      authorName,
      isDetailContainer: hostEl.matches('.Post-Main, .AnswerCard, .QuestionAnswer-content'),
    });
  });

  // 详情页 URL 兜底（例如 zhuanlan 文章首屏或单回答页）
  const pageParsed = parseZhihuContentUrl(location.href);
  if (pageParsed?.contentId && !results.some((r) => r.contentId === pageParsed.contentId)) {
    const titleEl = document.querySelector('h1.Post-Title, h1.QuestionHeader-title') as HTMLElement | null;
    if (titleEl && titleEl.parentElement) {
      results.push({
        hostEl: titleEl.parentElement,
        anchorEl: titleEl,
        contentId: pageParsed.contentId,
        isDetailContainer: true,
      });
    }
  }

  return results;
}

export default defineContentScript({
  matches: ['*://www.zhihu.com/*', '*://zhuanlan.zhihu.com/*'],
  main() {
    ensureStyles();

    const injectDashboardButton = () => {
      if (document.getElementById('zh-open-flow-btn')) return;

      const container =
        document.querySelector('.CollectionsHeader-mainContent') ||
        document.querySelector('.Profile-main .Profile-sideColumn') ||
        document.querySelector('.CollectionDetailPageHeader-actions');

      if (!container) return;

      const btn = document.createElement('button');
      btn.id = 'zh-open-flow-btn';
      btn.className = 'zh-flow-button';
      btn.innerHTML = `<span>✦ 打开知流分拣台</span>`;
      btn.style.cssText = `
        display: inline-flex;
        align-items: center;
        justify-content: center;
        height: 36px;
        background: linear-gradient(135deg, #056DE8 0%, #3B82F6 100%);
        color: white;
        border: none;
        border-radius: 12px;
        cursor: pointer;
        padding: 0 16px;
        margin-right: 12px;
        font-size: 14px;
        font-weight: 500;
        box-shadow: 0 2px 6px rgba(5, 109, 232, 0.25);
      `;
      btn.onclick = () => {
        chrome.runtime.sendMessage({ action: 'OPEN_DASHBOARD' });
      };

      const addBtn = container.querySelector('.CollectionsHeader-addFavlistButton, .css-10dextj');
      if (addBtn) container.insertBefore(btn, addBtn);
      else container.prepend(btn);
    };

    const openQuickTagPopover = (
      anchorBtn: HTMLElement,
      mode: 'content' | 'author',
      idOrToken: string,
      extraName: string | undefined,
      presets: SiteBadgeTagMeta[],
      onSaved: () => void
    ) => {
      document.querySelectorAll('.zf-tag-popover').forEach((el) => el.remove());

      const pop = document.createElement('div');
      pop.className = 'zf-tag-popover';

      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = mode === 'content' ? '输入新内容标签，回车保存...' : '输入作者标签，回车保存...';

      const chips = document.createElement('div');
      chips.className = 'zf-tag-chips';

      const submitTag = async (tagName: string) => {
        const clean = tagName.trim().replace(/^#+/, '');
        if (!clean) return;
        const action = mode === 'content' ? 'ADD_CONTENT_TAG' : 'ADD_AUTHOR_TAG';
        const payload =
          mode === 'content'
            ? { contentId: idOrToken, tagName: clean }
            : { authorToken: idOrToken, authorName: extraName, tagName: clean };
        await chrome.runtime.sendMessage({ action, ...payload });
        pop.remove();
        onSaved();
      };

      for (const preset of presets.slice(0, 18)) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'zf-tag-chip';
        chip.textContent = `#${preset.name}`;
        chip.style.borderColor = preset.color;
        chip.style.color = preset.color;
        chip.onclick = (e) => {
          e.stopPropagation();
          void submitTag(preset.name);
        };
        chips.appendChild(chip);
      }

      input.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          void submitTag(input.value);
        } else if (e.key === 'Escape') {
          pop.remove();
        }
      };

      pop.appendChild(input);
      pop.appendChild(chips);
      pop.onclick = (e) => e.stopPropagation();

      const parent = anchorBtn.closest('.zf-badge-bar') as HTMLElement | null;
      (parent ?? document.body).appendChild(pop);
      input.focus();

      const dismiss = () => {
        pop.remove();
        document.removeEventListener('click', dismiss);
      };
      setTimeout(() => document.addEventListener('click', dismiss), 10);
    };

    const openFocusReader = () => {
      if (document.getElementById('zhihuflow-focus-overlay')) return;
      const title =
        document.querySelector('h1.QuestionHeader-title, h1.Post-Title, h1')?.textContent?.trim() ||
        document.title;
      const author =
        (
          document.querySelector('.AuthorInfo-name a, .Post-Author a') ||
          document.querySelector('.AuthorInfo-name')
        )?.textContent?.trim() || '知乎用户';
      const contentEl =
        document.querySelector('.AnswerItem .RichContent-inner') ||
        document.querySelector('.Post-RichTextContainer .RichText') ||
        document.querySelector('.RichContent-inner');
      if (!contentEl) return;

      const overlay = document.createElement('div');
      overlay.id = 'zhihuflow-focus-overlay';
      overlay.className = 'zf-focus-overlay';

      const inner = document.createElement('div');
      inner.className = 'zf-focus-inner';

      const toolbar = document.createElement('div');
      toolbar.className = 'zf-focus-toolbar';

      const metaLeft = document.createElement('div');
      metaLeft.innerHTML = `<strong>专注阅读模式</strong> · <span>${author}</span>`;
      metaLeft.style.fontSize = '13px';

      const btnGroup = document.createElement('div');
      btnGroup.style.display = 'flex';
      btnGroup.style.gap = '8px';

      const themeBtn = document.createElement('button');
      themeBtn.className = 'zf-pill-btn';
      themeBtn.textContent = '🌙 夜间/日间';
      themeBtn.onclick = () => overlay.classList.toggle('dark');

      const aiBtn = document.createElement('button');
      aiBtn.className = 'zf-pill-btn';
      aiBtn.textContent = '✦ AI 侧栏问答';
      aiBtn.onclick = () => {
        overlay.remove();
        void triggerSidepanelSummary(false);
      };

      const closeBtn = document.createElement('button');
      closeBtn.className = 'zf-pill-btn';
      closeBtn.textContent = '✕ 退出 (Esc)';
      closeBtn.onclick = () => overlay.remove();

      btnGroup.append(themeBtn, aiBtn, closeBtn);
      toolbar.append(metaLeft, btnGroup);

      const h1 = document.createElement('h1');
      h1.textContent = title;
      h1.style.fontSize = '26px';
      h1.style.fontWeight = '700';
      h1.style.lineHeight = '1.35';
      h1.style.marginBottom = '18px';

      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'zf-focus-body';
      bodyWrap.innerHTML = contentEl.innerHTML;

      inner.append(toolbar, h1, bodyWrap);
      overlay.appendChild(inner);
      document.body.appendChild(overlay);

      const onEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          overlay.remove();
          document.removeEventListener('keydown', onEsc);
        }
      };
      document.addEventListener('keydown', onEsc);
    };

    const triggerSidepanelSummary = async (autoSummarize: boolean) => {
      const parsed = parseZhihuContentUrl(location.href);
      const title =
        document.querySelector('h1.QuestionHeader-title, h1.Post-Title, h1')?.textContent?.trim() ||
        document.title;
      const authorEl =
        document.querySelector('.AuthorInfo-name a, .Post-Author a') ||
        document.querySelector('.AuthorInfo-name');
      const contentEl =
        document.querySelector('.AnswerItem .RichContent-inner') ||
        document.querySelector('.Post-RichTextContainer .RichText') ||
        document.querySelector('.RichContent-inner');
      const bodyText = (contentEl?.textContent || '').trim();

      await chrome.storage?.local?.set({
        [SIDEPANEL_PENDING_KEY]: {
          url: location.href,
          title,
          kind: 'zhihu',
          contentId: parsed?.contentId,
          contentType: parsed?.contentType,
          author: authorEl?.textContent?.trim() || undefined,
          bodyText,
          autoSummarize,
          createdAt: Date.now(),
        },
      });
      chrome.runtime.sendMessage({ action: 'OPEN_SIDEPANEL' });
    };

    const ensureFloatingDock = (showDock: boolean) => {
      const existing = document.getElementById('zhihuflow-floating-dock');
      if (!showDock) {
        existing?.remove();
        return;
      }
      if (existing) return;

      const dock = document.createElement('div');
      dock.id = 'zhihuflow-floating-dock';
      dock.className = 'zf-floating-dock';

      const sumBtn = document.createElement('button');
      sumBtn.className = 'zf-float-btn';
      sumBtn.textContent = '✦ AI 总结';
      sumBtn.title = '打开知流侧边栏总结并追问本页';
      sumBtn.onclick = () => void triggerSidepanelSummary(true);

      dock.appendChild(sumBtn);

      if (parseZhihuContentUrl(location.href)) {
        const focusBtn = document.createElement('button');
        focusBtn.className = 'zf-float-btn secondary';
        focusBtn.textContent = '📖 专注阅读';
        focusBtn.title = '隐藏侧边栏与推荐流，进入纯净阅读排版';
        focusBtn.onclick = openFocusReader;
        dock.appendChild(focusBtn);
      }

      document.body.appendChild(dock);
    };

    const renderBadgesFromSnapshot = (
      targets: DetectedTarget[],
      snapshot: SiteBadgeSnapshotResponse
    ) => {
      const surface = detectZhihuSurface(location.href);
      ensureFloatingDock(snapshot.config.showFloatingTrigger);
      if (!surface) return;
      const surfaceCfg = snapshot.config.surfaces[surface];
      if (!surfaceCfg.enabled) return;

      for (const target of targets) {
        const contentInfo: SiteBadgeContentPayload | undefined = target.contentId
          ? snapshot.contentMap[target.contentId]
          : undefined;
        const authorInfo: SiteBadgeAuthorPayload | undefined = target.authorToken
          ? snapshot.authorMap[target.authorToken]
          : undefined;

        const barId = `zf-bar-${target.contentId || ''}-${target.authorToken || ''}`;
        const existingBar = target.hostEl.querySelector(`:scope > .zf-badge-bar[data-zf-id="${barId}"]`) ||
          target.anchorEl.parentElement?.querySelector(`.zf-badge-bar[data-zf-id="${barId}"]`);

        const shouldRenderAny =
          Boolean(contentInfo || authorInfo || target.contentId || target.authorToken) &&
          (surfaceCfg.showAiVerdict ||
            surfaceCfg.showContentTags ||
            surfaceCfg.showAuthorTags ||
            surfaceCfg.showReadProgress);

        if (!shouldRenderAny) continue;

        const bar = (existingBar as HTMLElement | null) ?? document.createElement('div');
        bar.className = 'zf-badge-bar';
        bar.setAttribute('data-zf-id', barId);
        bar.innerHTML = '';

        // 1. AI 判断 & 收录状态
        if (contentInfo && surfaceCfg.showAiVerdict) {
          const verdict = formatBadgeVerdictText(contentInfo);
          const pill = document.createElement('span');
          pill.className = `zf-pill tone-${verdict.tone}`;
          pill.textContent = verdict.label;
          if (contentInfo.summary) {
            pill.title = contentInfo.summary;
          }
          bar.appendChild(pill);
        }

        // 2. 阅读进度
        if (contentInfo && surfaceCfg.showReadProgress && (contentInfo.readCompleted || contentInfo.readProgress)) {
          const rPill = document.createElement('span');
          rPill.className = 'zf-pill tone-high';
          rPill.textContent = contentInfo.readCompleted ? '✓ 已读' : `已读 ${contentInfo.readProgress}%`;
          bar.appendChild(rPill);
        }

        // 3. 内容标签 + 快捷打标
        if (target.contentId && surfaceCfg.showContentTags) {
          for (const tag of contentInfo?.tags ?? []) {
            const meta = snapshot.availableContentTags.find((t) => t.name === tag);
            const tPill = document.createElement('span');
            tPill.className = 'zf-pill';
            tPill.textContent = `#${tag}`;
            if (meta) {
              tPill.style.borderColor = `${meta.color}66`;
              tPill.style.color = meta.color;
              tPill.style.backgroundColor = `${meta.color}12`;
            }
            bar.appendChild(tPill);
          }
          const addTagBtn = document.createElement('button');
          addTagBtn.type = 'button';
          addTagBtn.className = 'zf-pill-btn';
          addTagBtn.textContent = '+ 标签';
          addTagBtn.onclick = (e) => {
            e.stopPropagation();
            openQuickTagPopover(
              addTagBtn,
              'content',
              target.contentId as string,
              undefined,
              snapshot.availableContentTags,
              () => void syncAndRender()
            );
          };
          bar.appendChild(addTagBtn);
        }

        // 4. 作者标签与特别关注
        if (target.authorToken && surfaceCfg.showAuthorTags) {
          if (authorInfo?.isSpecialFollow) {
            const sp = document.createElement('span');
            sp.className = 'zf-pill tone-mid';
            sp.textContent = '★ 特别关注';
            bar.appendChild(sp);
          }
          for (const tag of authorInfo?.tags ?? []) {
            const meta = snapshot.availableAuthorTags.find((t) => t.name === tag);
            const aPill = document.createElement('span');
            aPill.className = 'zf-pill';
            aPill.textContent = `@${tag}`;
            if (meta) {
              aPill.style.borderColor = `${meta.color}66`;
              aPill.style.color = meta.color;
            }
            bar.appendChild(aPill);
          }
          const addAuthorBtn = document.createElement('button');
          addAuthorBtn.type = 'button';
          addAuthorBtn.className = 'zf-pill-btn';
          addAuthorBtn.textContent = '+ 作者标签';
          addAuthorBtn.onclick = (e) => {
            e.stopPropagation();
            openQuickTagPopover(
              addAuthorBtn,
              'author',
              target.authorToken as string,
              target.authorName,
              snapshot.availableAuthorTags,
              () => void syncAndRender()
            );
          };
          bar.appendChild(addAuthorBtn);
        }

        if (!existingBar && bar.childElementCount > 0) {
          target.anchorEl.insertAdjacentElement('afterend', bar);
        }

        // 5. 详情页一句话 AI 总结条
        if (
          target.isDetailContainer &&
          contentInfo?.summary &&
          surfaceCfg.showOneLineSummary &&
          !target.hostEl.querySelector(`.zf-one-line-summary[data-cid="${contentInfo.contentId}"]`)
        ) {
          const strip = document.createElement('div');
          strip.className = 'zf-one-line-summary';
          strip.setAttribute('data-cid', contentInfo.contentId);
          strip.innerHTML = `<span><strong>✦ AI 一句话总结：</strong>${contentInfo.summary.slice(0, 140)}</span>`;
          const goDash = document.createElement('button');
          goDash.className = 'zf-pill-btn';
          goDash.textContent = '分拣台详情';
          goDash.onclick = () =>
            chrome.runtime.sendMessage({
              action: 'OPEN_DASHBOARD',
              contentId: contentInfo.contentId,
            });
          strip.appendChild(goDash);
          bar.insertAdjacentElement('afterend', strip);
        }
      }
    };

    let syncTimer: number | null = null;
    const syncAndRender = async () => {
      try {
        const targets = extractTargetsFromDom();
        const contentIds = targets.map((t) => t.contentId).filter((s): s is string => Boolean(s));
        const authorTokens = targets.map((t) => t.authorToken).filter((s): s is string => Boolean(s));
        const res = await chrome.runtime.sendMessage({
          action: 'GET_SITE_BADGES',
          contentIds,
          authorTokens,
        });
        if (res?.success && res.data) {
          renderBadgesFromSnapshot(targets, res.data as SiteBadgeSnapshotResponse);
        }
      } catch {
        // 扩展上下文失效或后台休眠时静默忽略
      }
    };

    const scheduleSync = () => {
      if (syncTimer) window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => {
        injectDashboardButton();
        void syncAndRender();
      }, 350);
    };

    // 详情页滚动阅读进度自动上报（≥85% 标记已读）
    let lastReportedProgress = 0;
    const onScrollProgress = () => {
      const parsed = parseZhihuContentUrl(location.href);
      if (!parsed?.contentId) return;
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 100) return;
      const pct = Math.min(100, Math.max(0, Math.round((window.scrollY / docHeight) * 100)));
      if (pct >= lastReportedProgress + 12 || (pct >= 85 && lastReportedProgress < 85)) {
        lastReportedProgress = pct;
        chrome.runtime?.sendMessage?.({
          action: 'REPORT_READ_PROGRESS',
          contentId: parsed.contentId,
          progress: pct,
          completed: pct >= 85,
        });
      }
    };

    let scrollDebounce: number | null = null;
    window.addEventListener(
      'scroll',
      () => {
        if (scrollDebounce) window.clearTimeout(scrollDebounce);
        scrollDebounce = window.setTimeout(onScrollProgress, 500);
      },
      { passive: true }
    );

    // 来自 Popup 的专注于读触发消息
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.action === 'OPEN_FOCUS_READER') {
        openFocusReader();
      }
    });

    injectDashboardButton();
    void syncAndRender();

    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, { childList: true, subtree: true });
  },
});
