import React, { useEffect, useState } from 'react';
import {
  X,
  ExternalLink,
  Pin,
  PinOff,
  ListPlus,
  Check,
  Copy,
  FileDown,
  Share2,
  Sparkles,
  MessageSquare,
  Save,
  BookOpenCheck,
  Tag,
} from 'lucide-react';
import type { ZhihuArticleItem } from '../db';
import { copyMarkdownToClipboard, downloadMarkdownFile, sendToObsidian } from '../services/exporter';
import { RichMarkdown } from './RichMarkdown';

interface SplitPreviewPaneProps {
  article: ZhihuArticleItem | null;
  inReadingQueue: boolean;
  tagColorMap?: Map<string, string>;
  onClose: () => void;
  onToggleKept: (article: ZhihuArticleItem) => Promise<void>;
  onToggleQueue: (article: ZhihuArticleItem) => Promise<void>;
  onSaveNote: (article: ZhihuArticleItem, note: string) => Promise<void>;
  onMarkRead: (article: ZhihuArticleItem) => Promise<void>;
  onOpenTagPicker: (article: ZhihuArticleItem) => void;
  onAskSidepanel: (article: ZhihuArticleItem) => void;
  onAnalyze?: (article: ZhihuArticleItem, mode: 'quick' | 'categorize' | 'deep') => Promise<void>;
}

export const SplitPreviewPane: React.FC<SplitPreviewPaneProps> = ({
  article,
  inReadingQueue,
  tagColorMap,
  onClose,
  onToggleKept,
  onToggleQueue,
  onSaveNote,
  onMarkRead,
  onOpenTagPicker,
  onAskSidepanel,
  onAnalyze,
}) => {
  const [noteDraft, setNoteDraft] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [runningMode, setRunningMode] = useState<'quick' | 'categorize' | 'deep' | null>(null);

  useEffect(() => {
    setNoteDraft(article?.userNote ?? '');
    setNoteSaved(false);
  }, [article?.id, article?.userNote]);

  if (!article) return null;

  const handleSaveNote = async () => {
    await onSaveNote(article, noteDraft);
    setNoteSaved(true);
    setTimeout(() => setNoteSaved(false), 1800);
  };

  const handleCopy = async () => {
    await copyMarkdownToClipboard(article);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const runAnalysis = async (mode: 'quick' | 'categorize' | 'deep') => {
    if (!onAnalyze) return;
    setRunningMode(mode);
    try {
      await onAnalyze(article, mode);
    } finally {
      setRunningMode(null);
    }
  };

  const wordCount = article.totalWordCount ?? article.fullContent?.length ?? 0;

  return (
    <aside className="w-[420px] xl:w-[480px] shrink-0 h-full border-l border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden animate-fade-in">
      <div className="px-4 py-3 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-slate-50/70 dark:bg-slate-950/60">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-300 text-[11px] font-semibold truncate max-w-[140px]">
            {article.collectionTitle}
          </span>
          {article.readCompleted && (
            <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
              已读
            </span>
          )}
          <span className="text-[11px] text-slate-400">{wordCount} 字</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => void onToggleKept(article)}
            className={`p-1.5 rounded-lg text-xs transition ${
              article.userKept
                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                : 'text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
            }`}
            title={article.userKept ? '取消人工保留锁定 (S)' : '人工保留锁定 (S)'}
          >
            {article.userKept ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => void onToggleQueue(article)}
            className={`p-1.5 rounded-lg text-xs transition ${
              inReadingQueue
                ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                : 'text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800'
            }`}
            title={inReadingQueue ? '移出待读清单 (E)' : '加入待读清单 (E)'}
          >
            <ListPlus className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => onAskSidepanel(article)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition"
            title="在 AI 侧边栏深入问答 (Q)"
          >
            <MessageSquare className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => void handleCopy()}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition"
            title="复制 Markdown"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
          </button>

          <button
            onClick={() => downloadMarkdownFile(article)}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition"
            title="下载 .md"
          >
            <FileDown className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => sendToObsidian(article)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/40 transition"
            title="发送到 Obsidian"
          >
            <Share2 className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition"
            title="关闭预览 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
        <div>
          <a
            href={article.url}
            target="_blank"
            rel="noreferrer"
            className="text-base font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 leading-snug inline-flex items-start gap-1.5"
          >
            <span>{article.title}</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1 text-slate-400" />
          </a>
          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <span>作者：{article.authorName || '知乎用户'}</span>
            <span>·</span>
            <span>赞同 {article.voteupCount ?? 0}</span>
            <span>·</span>
            <span>评论 {article.commentCount ?? 0}</span>
            {typeof article.readProgress === 'number' && article.readProgress > 0 && (
              <>
                <span>·</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  已读 {article.readProgress}%
                </span>
              </>
            )}
          </div>
        </div>

        {/* 标签与三阶段触发 */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(article.tags ?? []).map((tag) => {
            const color = tagColorMap?.get(tag);
            return (
              <span
                key={tag}
                style={color ? { borderColor: color, color } : undefined}
                className="px-2 py-0.5 rounded-full text-[11px] font-medium border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300"
              >
                #{tag}
              </span>
            );
          })}
          <button
            onClick={() => onOpenTagPicker(article)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-dashed border-slate-300 dark:border-slate-700 text-slate-500 hover:text-blue-600 hover:border-blue-400 text-[11px]"
          >
            <Tag className="w-3 h-3" /> 标签 (T)
          </button>

          {!article.readCompleted && (
            <button
              onClick={() => void onMarkRead(article)}
              className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 text-[11px] font-medium"
            >
              <BookOpenCheck className="w-3 h-3" /> 标记已读
            </button>
          )}
        </div>

        {/* 个人备注 */}
        <div className="p-3 rounded-2xl bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/50 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-amber-900 dark:text-amber-200">📝 个人备注（跨同篇同步）</span>
            <button
              onClick={() => void handleSaveNote()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[11px] font-semibold transition"
            >
              {noteSaved ? <Check className="w-3 h-3" /> : <Save className="w-3 h-3" />}
              <span>{noteSaved ? '已保存' : '保存备注'}</span>
            </button>
          </div>
          <textarea
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="记录你的核心结论、实战用途或后续行动点..."
            className="w-full px-2.5 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-400"
          />
        </div>

        {/* AI 摘要、要点、热评洞察 */}
        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200/70 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-blue-500" />
              AI 摘读结论
            </span>
            {onAnalyze && (
              <div className="flex items-center gap-1">
                {(['quick', 'categorize', 'deep'] as const).map((m) => (
                  <button
                    key={m}
                    disabled={!!runningMode}
                    onClick={() => void runAnalysis(m)}
                    className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-[11px] font-medium disabled:opacity-50"
                  >
                    {runningMode === m ? '处理中...' : m === 'quick' ? '粗读' : m === 'categorize' ? '分类' : '精读'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {article.aiSummary ? (
            <>
              <RichMarkdown content={article.aiSummary} />
              {article.aiKeyTakeaways && article.aiKeyTakeaways.length > 0 && (
                <ul className="space-y-1 pt-2 border-t border-slate-200/60 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                  {article.aiKeyTakeaways.map((k, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-1.5 shrink-0" />
                      <span>{k}</span>
                    </li>
                  ))}
                </ul>
              )}
              {article.aiTriageReason && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                  评级依据：{article.aiTriageReason}
                </p>
              )}
              {article.aiCommentsInsight && (
                <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 text-[11px]">
                  <strong>💬 评论区洞察：</strong>
                  {article.aiCommentsInsight}
                </div>
              )}
            </>
          ) : (
            <p className="text-slate-400">尚未进行 AI 摘要提炼，可点击右上角触发粗读/精读。</p>
          )}
        </div>

        {/* 热评 Top 5 */}
        {article.hotComments && article.hotComments.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="font-semibold text-slate-700 dark:text-slate-300">🔥 高赞热评摘录</h4>
            <div className="space-y-1.5">
              {article.hotComments.map((c, idx) => (
                <div
                  key={idx}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed"
                >
                  {c}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 正文原文 */}
        <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <h4 className="font-semibold text-slate-700 dark:text-slate-300">📖 正文原文预览</h4>
          <div className="p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-950/40 text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap break-words text-xs max-h-[420px] overflow-y-auto">
            {article.fullContent || '暂无完整正文内容（可点击上方链接前往知乎原站阅读，并在侧边栏直接总结当前页）'}
          </div>
        </div>
      </div>
    </aside>
  );
};
