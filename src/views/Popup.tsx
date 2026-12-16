import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Download,
  Eye,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import { extractActiveTabContent, type ExtractedPageData } from '../services/pageExtract';
import { SIDEPANEL_PENDING_KEY } from './Sidepanel';

export const Popup: React.FC = () => {
  const [data, setData] = useState<ExtractedPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusText, setStatusText] = useState('');
  const [copied, setCopied] = useState(false);

  const readCurrentTab = async () => {
    setLoading(true);
    setStatusText('');
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
        setStatusText('当前页面不支持提取：请打开知乎或普通网页');
        setData(null);
        return;
      }
      const extracted = await extractActiveTabContent(tab.id);
      setData(extracted);
      setStatusText(extracted.kind === 'zhihu' ? '知乎正文读取完成。' : '网页正文读取完成。');
    } catch (err: any) {
      setStatusText(`读取失败：${err?.message || '请刷新网页后重试'}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void readCurrentTab();
  }, []);

  const handleOpenSidepanelSummarize = async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (data) {
      await chrome.storage.local.set({
        [SIDEPANEL_PENDING_KEY]: {
          url: data.url,
          title: data.title,
          kind: data.kind,
          contentId: data.contentId,
          contentType: data.contentType,
          author: data.author,
          bodyText: data.bodyText,
          hotComments: data.hotComments,
          autoSummarize: true,
          createdAt: Date.now(),
        },
      });
    }
    if (tab?.windowId && chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }
  };

  const handleFocusMode = async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0];
    if (!tab?.id) return;
    try {
      await chrome.tabs.sendMessage(tab.id, { action: 'OPEN_FOCUS_READER' });
      window.close();
    } catch {
      setStatusText('当前页未注入专注阅读脚本，请刷新网页或先打开侧边栏');
    }
  };

  const buildNoteMd = (item: ExtractedPageData) => `---
title: "${item.title.replace(/"/g, '\\"')}"
source: "${item.url}"
author: "${item.author || '未知'}"
date: "${new Date().toISOString().slice(0, 10)}"
---

# ${item.title}

${item.pageMarkdown || item.bodyText}
`;

  const handleCopy = async () => {
    if (!data) return;
    await navigator.clipboard.writeText(buildNoteMd(data));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (!data) return;
    const blob = new Blob([buildNoteMd(data)], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openExtensionPage = (path: string) => {
    void chrome.tabs.create({ url: chrome.runtime.getURL(path) });
    window.close();
  };

  return (
    <div className="w-[340px] bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 p-3.5 space-y-3 text-xs">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-sm">
          <span className="w-6 h-6 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center text-white">
            <Sparkles className="w-3.5 h-3.5" />
          </span>
          <span>知流 · ZhihuFlow</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void readCurrentTab()}
            title="刷新当前页面"
            className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => openExtensionPage('dashboard.html')}
            title="设置与分拣台"
            className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div className="p-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1">
        <div className="font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
          {loading ? '正在读取当前标签页...' : data?.title || '未读取到内容'}
        </div>
        {data && (
          <div className="text-[11px] text-slate-500 flex items-center gap-2">
            <span>{data.kind === 'zhihu' ? '知乎' : '网页'}</span>
            {data.author && <span>· {data.author}</span>}
            <span>· {data.wordCount} 字</span>
          </div>
        )}
        {statusText && <p className="text-[11px] text-blue-600 dark:text-blue-400">{statusText}</p>}
      </div>

      <button
        type="button"
        disabled={!data || loading}
        onClick={() => void handleOpenSidepanelSummarize()}
        className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-semibold flex items-center justify-center gap-1.5 shadow-md shadow-blue-500/20"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
        <span>✦ AI 总结与追问</span>
      </button>

      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          disabled={!data}
          onClick={() => void handleFocusMode()}
          className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 disabled:opacity-40"
        >
          <Eye className="w-3.5 h-3.5 text-indigo-500" />
          <span className="text-[11px]">专注阅读</span>
        </button>
        <button
          type="button"
          disabled={!data}
          onClick={() => void handleCopy()}
          className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 disabled:opacity-40"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 text-blue-500" />}
          <span className="text-[11px]">{copied ? '已复制' : '复制 MD'}</span>
        </button>
        <button
          type="button"
          disabled={!data}
          onClick={handleDownload}
          className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5 text-emerald-500" />
          <span className="text-[11px]">下载 .md</span>
        </button>
      </div>

      <nav className="space-y-1 pt-1 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => openExtensionPage('dashboard.html')}
          className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 transition"
        >
          <span className="flex items-center gap-2 font-medium">
            <LayoutGrid className="w-4 h-4 text-blue-600" />
            <span>打开知流分拣台</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
        <button
          type="button"
          onClick={() => openExtensionPage('records.html')}
          className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 transition"
        >
          <span className="flex items-center gap-2 font-medium">
            <BookOpen className="w-4 h-4 text-amber-500" />
            <span>打开摘读记录</span>
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>
      </nav>
    </div>
  );
};
