import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  History,
  LayoutGrid,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type ChatTurn, type ReadingConversation } from '../db';
import { RichMarkdown } from '../components/RichMarkdown';
import { SettingsModal } from '../components/SettingsModal';
import { streamChatCompletions } from '../services/ai';
import {
  buildSidepanelChatMessages,
  MAX_QUICK_PROMPTS,
  normalizeQuickPrompts,
  resolveSidepanelPrompts,
} from '../services/aiPrompts';
import {
  loadProfileStore,
  normalizeAISettings,
  saveProfileStore,
  setActiveProfile,
  type ApiProfileStore,
} from '../services/apiProfiles';
import {
  extractActiveTabContent,
  isZhihuUrl,
  normalizePageUrl,
  type ExtractedPageData,
} from '../services/pageExtract';
import {
  hasOriginPermission,
  hasWebReadingPermission,
  requestOriginPermission,
  requestWebReadingPermission,
} from '../services/permissions';
import { classifyAiError } from '../services/rateLimit';
import {
  buildRecordId,
  formatRecordToMarkdown,
  saveConversation,
  updateRecordNote,
  upsertReadingRecord,
} from '../services/readingRecords';

export const SIDEPANEL_PENDING_KEY = 'zh_sidepanel_pending_request';

export interface SidepanelPendingRequest {
  url?: string;
  title?: string;
  kind?: 'zhihu' | 'web';
  contentId?: string;
  contentType?: string;
  author?: string;
  bodyText?: string;
  hotComments?: string[];
  autoSummarize?: boolean;
  conversationId?: string;
  createdAt: number;
}

export const Sidepanel: React.FC = () => {
  const [context, setContext] = useState<ExtractedPageData | null>(null);
  const [recordId, setRecordId] = useState<string>('');
  const [loadingPage, setLoadingPage] = useState<boolean>(true);
  const [pageError, setPageError] = useState<string>('');
  const [needsWebPerm, setNeedsWebPerm] = useState<boolean>(false);

  const [profileStore, setProfileStore] = useState<ApiProfileStore>({ profiles: [], activeProfileId: '' });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [activeConvId, setActiveConvId] = useState<string>('');
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [streamingText, setStreamingText] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [chatError, setChatError] = useState<string>('');
  const [needsApiPermOrigin, setNeedsApiPermOrigin] = useState<string>('');

  const [input, setInput] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSavedHint, setNoteSavedHint] = useState('');

  const [showPresetsPopover, setShowPresetsPopover] = useState(false);
  const [newPresetInput, setNewPresetInput] = useState('');
  const [showHistoryPopover, setShowHistoryPopover] = useState(false);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const recordConversations =
    useLiveQuery(
      () => (recordId ? db.conversations.where('recordId').equals(recordId).reverse().sortBy('updatedAt') : []),
      [recordId]
    ) ?? [];

  const activeProfile =
    profileStore.profiles.find((p) => p.id === profileStore.activeProfileId) ?? profileStore.profiles[0];
  const settings = normalizeAISettings(activeProfile?.settings);
  const kind: 'zhihu' | 'web' = context?.kind ?? 'zhihu';
  const promptSet = resolveSidepanelPrompts(settings, kind);

  const refreshProfiles = async () => {
    const store = await loadProfileStore();
    setProfileStore(store);
  };

  useEffect(() => {
    void refreshProfiles();
  }, [isSettingsOpen]);

  const hydrateRecordAndLatestConv = async (data: ExtractedPageData, preferredConvId?: string) => {
    const recId = buildRecordId({ kind: data.kind, contentId: data.contentId, url: data.url });
    const record = await upsertReadingRecord({
      id: recId,
      kind: data.kind,
      url: data.url,
      title: data.title,
      author: data.author,
      contentId: data.contentId,
      contentType: data.contentType,
      excerpt: data.excerpt,
      pageMarkdown: data.pageMarkdown,
    });
    setRecordId(recId);
    setNoteDraft(record.userNote ?? '');

    const convs = await db.conversations.where('recordId').equals(recId).toArray();
    convs.sort((a, b) => b.updatedAt - a.updatedAt);
    const target = preferredConvId ? convs.find((c) => c.id === preferredConvId) : convs[0];
    if (target) {
      setActiveConvId(target.id);
      setMessages(target.messages);
    } else {
      setActiveConvId('');
      setMessages([]);
    }
  };

  const loadFromActiveTab = async () => {
    setLoadingPage(true);
    setPageError('');
    setNeedsWebPerm(false);
    try {
      if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
        setPageError('当前环境不支持读取浏览器标签页');
        return;
      }
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab?.id || !tab.url) {
        setPageError('未检测到当前标签页');
        return;
      }
      if (!/^https?:\/\//i.test(tab.url)) {
        setPageError('这个页面不能读取：只支持知乎与普通 http/https 网页');
        setContext(null);
        return;
      }

      const zhihu = isZhihuUrl(tab.url);
      if (!zhihu) {
        const permOk = await hasWebReadingPermission();
        if (!permOk) {
          setNeedsWebPerm(true);
          setContext({
            kind: 'web',
            url: normalizePageUrl(tab.url),
            title: tab.title || tab.url,
            excerpt: '',
            bodyText: '',
            pageMarkdown: '',
            hotComments: [],
            wordCount: 0,
          });
          return;
        }
      }

      const extracted = await extractActiveTabContent(tab.id);
      setContext(extracted);
      await hydrateRecordAndLatestConv(extracted);
    } catch (err: any) {
      setPageError(err?.message || '读取页面正文失败，请刷新网页后重试');
    } finally {
      setLoadingPage(false);
    }
  };

  const consumePendingRequest = async () => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      await loadFromActiveTab();
      return;
    }
    const raw = await chrome.storage.local.get([SIDEPANEL_PENDING_KEY]);
    const req = raw[SIDEPANEL_PENDING_KEY] as SidepanelPendingRequest | undefined;
    if (req && Date.now() - req.createdAt < 60_000 && req.url) {
      await chrome.storage.local.remove([SIDEPANEL_PENDING_KEY]);
      setLoadingPage(true);
      setPageError('');
      try {
        if (req.bodyText) {
          const data: ExtractedPageData = {
            kind: req.kind ?? (isZhihuUrl(req.url) ? 'zhihu' : 'web'),
            url: normalizePageUrl(req.url),
            title: req.title || req.url,
            author: req.author,
            contentId: req.contentId,
            contentType: req.contentType,
            excerpt: req.bodyText.slice(0, 220),
            bodyText: req.bodyText,
            pageMarkdown: req.bodyText,
            hotComments: req.hotComments ?? [],
            wordCount: req.bodyText.length,
          };
          setContext(data);
          await hydrateRecordAndLatestConv(data, req.conversationId);
          if (req.autoSummarize) {
            const p = resolveSidepanelPrompts(settings, data.kind);
            void sendPromptMessage(p.summaryPrompt, data, buildRecordId(data));
          }
          return;
        }
      } finally {
        setLoadingPage(false);
      }
    }
    await loadFromActiveTab();
  };

  useEffect(() => {
    void consumePendingRequest();

    if (typeof chrome === 'undefined') return;
    const onTabActivated = () => {
      if (!generating) void loadFromActiveTab();
    };
    const onTabUpdated = (_tabId: number, changeInfo: { status?: string }) => {
      if (changeInfo.status === 'complete' && !generating) {
        void loadFromActiveTab();
      }
    };
    const onStorageChanged = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes[SIDEPANEL_PENDING_KEY]?.newValue) {
        void consumePendingRequest();
      }
    };
    chrome.tabs?.onActivated?.addListener(onTabActivated);
    chrome.tabs?.onUpdated?.addListener(onTabUpdated);
    chrome.storage?.onChanged?.addListener(onStorageChanged);
    return () => {
      chrome.tabs?.onActivated?.removeListener(onTabActivated);
      chrome.tabs?.onUpdated?.removeListener(onTabUpdated);
      chrome.storage?.onChanged?.removeListener(onStorageChanged);
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  const handleGrantWebPermission = async () => {
    const ok = await requestWebReadingPermission();
    if (ok) {
      setNeedsWebPerm(false);
      await loadFromActiveTab();
    }
  };

  const handleSwitchProfile = async (id: string) => {
    const next = setActiveProfile(profileStore, id);
    await saveProfileStore(next);
    setProfileStore(next);
  };

  const sendPromptMessage = async (
    textToSend: string,
    overrideContext?: ExtractedPageData,
    overrideRecordId?: string
  ) => {
    const clean = textToSend.trim();
    const activeCtx = overrideContext ?? context;
    const activeRecId = overrideRecordId ?? recordId;
    if (!clean || !activeCtx || !activeRecId || generating) return;

    setChatError('');
    setNeedsApiPermOrigin('');

    const apiPermOk = await hasOriginPermission(settings.endpoint);
    if (!apiPermOk) {
      try {
        setNeedsApiPermOrigin(new URL(settings.endpoint).origin);
      } catch {
        setNeedsApiPermOrigin(settings.endpoint);
      }
      setChatError(`未授权访问 ${settings.endpoint}，请先点击下方「授权访问」后再提问。`);
      return;
    }

    const userTurn: ChatTurn = { role: 'user', content: clean, createdAt: Date.now() };
    const nextHistory = [...messages, userTurn];
    setMessages(nextHistory);
    setInput('');
    setGenerating(true);
    setStreamingText('');

    const controller = new AbortController();
    abortRef.current = controller;

    const apiMessages = buildSidepanelChatMessages(
      {
        kind: activeCtx.kind,
        title: activeCtx.title,
        url: activeCtx.url,
        author: activeCtx.author,
        bodyText: activeCtx.bodyText || activeCtx.pageMarkdown,
        hotComments: activeCtx.hotComments,
        userNote: noteDraft,
      },
      messages.map((m) => ({ role: m.role, content: m.content })),
      clean,
      settings
    );

    try {
      let accumulated = '';
      const finalReply = await streamChatCompletions(apiMessages, {
        settings,
        signal: controller.signal,
        onChunk: (_delta, full) => {
          accumulated = full;
          setStreamingText(full);
        },
      });
      const replyText = (finalReply || accumulated).trim() || 'AI 平台没有返回回答';
      const assistantTurn: ChatTurn = { role: 'assistant', content: replyText, createdAt: Date.now() };
      const completedMessages = [...nextHistory, assistantTurn];
      setMessages(completedMessages);
      setStreamingText('');

      const saved = await saveConversation({
        conversationId: activeConvId || undefined,
        recordId: activeRecId,
        title: activeCtx.title,
        url: activeCtx.url,
        messages: completedMessages,
        profileId: activeProfile?.id,
      });
      setActiveConvId(saved.id);
    } catch (err: any) {
      const classified = classifyAiError(err);
      setChatError(classified.message);
      setStreamingText('');
    } finally {
      abortRef.current = null;
      setGenerating(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleNoteBlur = async () => {
    if (!recordId) return;
    await updateRecordNote(recordId, noteDraft);
    setNoteSavedHint('已保存');
    setTimeout(() => setNoteSavedHint(''), 1500);
  };

  const handleSaveQuickPrompts = async (nextList: string[]) => {
    if (!activeProfile) return;
    const cleanList = normalizeQuickPrompts(nextList, []);
    const updatedStore: ApiProfileStore = {
      ...profileStore,
      profiles: profileStore.profiles.map((p) => {
        if (p.id !== activeProfile.id) return p;
        return {
          ...p,
          settings: {
            ...p.settings,
            ...(kind === 'zhihu' ? { zhihuQuickPrompts: cleanList } : { webQuickPrompts: cleanList }),
          },
        };
      }),
    };
    await saveProfileStore(updatedStore);
    setProfileStore(updatedStore);
  };

  const handleExportConversation = async (action: 'copy' | 'download') => {
    if (!recordId) return;
    const rec = await db.readingRecords.get(recordId);
    if (!rec) return;
    const syntheticConv: ReadingConversation[] =
      messages.length > 0
        ? [
            {
              id: activeConvId || 'current',
              recordId,
              title: rec.title,
              url: rec.url,
              messages,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
          ]
        : [];
    const md = formatRecordToMarkdown(rec, syntheticConv);
    if (action === 'copy') {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${rec.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.md`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const openPage = (path: string) => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create && chrome.runtime?.getURL) {
      void chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    }
  };

  return (
    <div className="flex flex-col h-screen bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100">
      {/* 顶栏 */}
      <header className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 px-3 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold shrink-0">
              {kind === 'zhihu' ? '知乎' : '网页'}
            </span>
            <span className="text-xs font-bold truncate" title={context?.title}>
              {context?.title || (loadingPage ? '正在读取页面...' : 'AI 侧边栏')}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadFromActiveTab()}
              title="重新读取当前标签页"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingPage ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => openPage('dashboard.html')}
              title="打开全屏分拣台"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => openPage('records.html')}
              title="打开摘读记录"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              <BookOpen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              title="设置"
              className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <select
            value={profileStore.activeProfileId}
            onChange={(e) => void handleSwitchProfile(e.target.value)}
            className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          >
            {profileStore.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.settings.model}
              </option>
            ))}
          </select>
          {context && context.wordCount > 0 && (
            <span className="text-[10px] text-slate-400 shrink-0">约 {context.wordCount} 字</span>
          )}
        </div>
      </header>

      {/* 主体消息区 */}
      <main className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* 内嵌个人备注 */}
        {context && !needsWebPerm && (
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-2.5 text-xs">
            <button
              type="button"
              onClick={() => setNoteOpen(!noteOpen)}
              className="w-full flex items-center justify-between text-left text-slate-600 dark:text-slate-300"
            >
              <span className="font-semibold">✎ 个人备注 {noteDraft.trim() ? `：${noteDraft.slice(0, 24)}` : ''}</span>
              {noteSavedHint && <span className="text-[10px] text-emerald-600">{noteSavedHint}</span>}
            </button>
            {noteOpen && (
              <textarea
                rows={2}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onBlur={() => void handleNoteBlur()}
                placeholder="写一句个人备注，与分拣台和摘读记录同步..."
                className="mt-2 w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
            )}
          </div>
        )}

        {needsWebPerm ? (
          <div className="rounded-2xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/30 p-4 text-center space-y-2.5 text-xs">
            <ShieldCheck className="w-6 h-6 text-blue-600 mx-auto" />
            <p className="font-semibold text-slate-800 dark:text-slate-100">
              读取普通网页正文需要先授权一次
            </p>
            <p className="text-[11px] text-slate-500">
              知乎页面无需额外授权；授权后可在任意网页一键总结并追问。
            </p>
            <button
              type="button"
              onClick={() => void handleGrantWebPermission()}
              className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold"
            >
              允许读取网页
            </button>
          </div>
        ) : pageError ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 p-4 text-center space-y-2 text-xs text-rose-700 dark:text-rose-300">
            <p>{pageError}</p>
            <button
              type="button"
              onClick={() => void loadFromActiveTab()}
              className="px-3 py-1 rounded-lg bg-rose-600 text-white font-medium"
            >
              重试
            </button>
          </div>
        ) : messages.length === 0 && !streamingText ? (
          <div className="py-8 text-center space-y-3">
            <button
              type="button"
              disabled={!context || generating}
              onClick={() => void sendPromptMessage(promptSet.summaryPrompt)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold shadow-md shadow-blue-500/20"
            >
              <Sparkles className="w-4 h-4" />
              <span>✦ AI 总结当前内容</span>
            </button>
            <p className="text-[11px] text-slate-400">或点击下方快捷追问开始对话</p>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((turn, idx) => (
              <div
                key={idx}
                className={`rounded-2xl p-3 text-xs ${
                  turn.role === 'user'
                    ? 'bg-blue-600 text-white ml-6'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 mr-2'
                }`}
              >
                {turn.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{turn.content}</p>
                ) : (
                  <RichMarkdown content={turn.content} />
                )}
              </div>
            ))}
            {streamingText && (
              <div className="rounded-2xl p-3 bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-800 mr-2">
                <RichMarkdown content={streamingText} />
              </div>
            )}
          </div>
        )}

        {chatError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 space-y-2">
            <p>{chatError}</p>
            <div className="flex flex-wrap gap-2">
              {needsApiPermOrigin && (
                <button
                  type="button"
                  onClick={() => {
                    void requestOriginPermission(settings.endpoint).then((ok) => {
                      if (ok) {
                        setNeedsApiPermOrigin('');
                        setChatError('');
                      }
                    });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-blue-600 text-white font-semibold"
                >
                  授权访问
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700"
              >
                去设置
              </button>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </main>

      {/* 底部工具条 + 快捷追问 + 输入框 */}
      <footer className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 space-y-2 relative">
        <div className="flex items-center justify-between gap-1 text-[11px]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveConvId('');
                setMessages([]);
                setChatError('');
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>新对话</span>
            </button>
            <button
              type="button"
              onClick={() => setShowHistoryPopover(!showHistoryPopover)}
              className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <History className="w-3.5 h-3.5" />
              <span>历史 ({recordConversations.length})</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportConversation('copy')}
              className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? '已复制' : '复制'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportConversation('download')}
              className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <Download className="w-3.5 h-3.5" />
              <span>.md</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowPresetsPopover(!showPresetsPopover)}
            className="text-blue-600 dark:text-blue-400 hover:underline px-1.5 py-1"
          >
            管理快捷追问
          </button>
        </div>

        {/* 快捷追问浮层 */}
        {showPresetsPopover && (
          <div className="absolute bottom-full left-2 right-2 mb-1 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl space-y-2 z-30 text-xs">
            <div className="flex items-center justify-between font-bold">
              <span>管理快捷追问（{promptSet.quickPrompts.length}/{MAX_QUICK_PROMPTS}）</span>
              <button type="button" onClick={() => setShowPresetsPopover(false)} className="text-slate-400">
                完成
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {promptSet.quickPrompts.map((q, idx) => (
                <div key={`${q}-${idx}`} className="flex items-center gap-1">
                  <span className="flex-1 truncate px-2 py-1 rounded bg-slate-50 dark:bg-slate-800">{q}</span>
                  <button
                    type="button"
                    onClick={() => void handleSaveQuickPrompts(promptSet.quickPrompts.filter((_, i) => i !== idx))}
                    className="p-1 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-1">
              <input
                type="text"
                value={newPresetInput}
                onChange={(e) => setNewPresetInput(e.target.value)}
                placeholder="添加快捷追问..."
                className="flex-1 px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <button
                type="button"
                disabled={promptSet.quickPrompts.length >= MAX_QUICK_PROMPTS || !newPresetInput.trim()}
                onClick={() => {
                  void handleSaveQuickPrompts([...promptSet.quickPrompts, newPresetInput.trim()]);
                  setNewPresetInput('');
                }}
                className="px-2.5 py-1 rounded-lg bg-blue-600 text-white disabled:opacity-40"
              >
                添加
              </button>
            </div>
          </div>
        )}

        {/* 历史对话浮层 */}
        {showHistoryPopover && (
          <div className="absolute bottom-full left-2 right-2 mb-1 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl space-y-2 z-30 text-xs">
            <div className="flex items-center justify-between font-bold">
              <span>本条目历史对话</span>
              <button
                type="button"
                onClick={() => openPage('records.html')}
                className="text-blue-600 flex items-center gap-1 font-medium"
              >
                <span>全部摘读记录</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {recordConversations.length === 0 ? (
                <p className="text-slate-400 text-center py-3">暂无历史对话</p>
              ) : (
                recordConversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setActiveConvId(c.id);
                      setMessages(c.messages);
                      setShowHistoryPopover(false);
                    }}
                    className={`w-full text-left px-2 py-1.5 rounded-lg truncate ${
                      c.id === activeConvId
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {new Date(c.updatedAt).toLocaleString()} · {c.messages.length} 条消息
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* 快捷追问药丸 */}
        {context && !needsWebPerm && promptSet.quickPrompts.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {promptSet.quickPrompts.map((q) => (
              <button
                key={q}
                type="button"
                disabled={generating}
                onClick={() => void sendPromptMessage(q)}
                className="shrink-0 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/50 text-[11px] text-slate-700 dark:text-slate-300 disabled:opacity-40"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {/* 输入区 */}
        <div className="flex items-end gap-1.5">
          <textarea
            rows={2}
            value={input}
            disabled={!context || needsWebPerm || generating}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void sendPromptMessage(input);
              }
            }}
            placeholder={
              needsWebPerm
                ? '先允许读取网页才能提问'
                : '输入追问（Enter 发送，Shift+Enter 换行）'
            }
            className="flex-1 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          />
          {generating ? (
            <button
              type="button"
              onClick={handleStop}
              className="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold flex items-center gap-1"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>停止</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!input.trim() || !context || needsWebPerm}
              onClick={() => void sendPromptMessage(input)}
              className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1"
            >
              {loadingPage ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>发送</span>
            </button>
          )}
        </div>
      </footer>

      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
    </div>
  );
};
