import React, { useEffect, useState } from 'react';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import type { TagDefinition } from '../db';
import { suggestTagsWithAI, type AiTagSuggestionResult } from '../services/ai';
import type { AiTaggingCandidate } from '../services/aiPrompts';
import { pickNextTagColor, upsertTagDefinition } from '../services/tagSystem';

export interface AppliedTagChange {
  id: string;
  previousTags: string[];
  nextTags: string[];
}

interface AITagPreviewModalProps {
  isOpen: boolean;
  scope: string;
  unitLabel: '内容' | 'UP 主' | '摘读记录';
  candidates: readonly AiTaggingCandidate[];
  availableTags: readonly TagDefinition[];
  defaultNewTagLimit?: number;
  defaultAllowRemove?: boolean;
  onApply: (changes: AppliedTagChange[], createdTagNames: string[]) => Promise<void>;
  onClose: () => void;
}

export const AITagPreviewModal: React.FC<AITagPreviewModalProps> = ({
  isOpen,
  scope,
  unitLabel,
  candidates,
  availableTags,
  defaultNewTagLimit = 5,
  defaultAllowRemove = false,
  onApply,
  onClose,
}) => {
  const [instruction, setInstruction] = useState(
    '按主题领域提炼简洁规范的标签，优先复用已有标签'
  );
  const [newTagLimit, setNewTagLimit] = useState(defaultNewTagLimit);
  const [allowRemove, setAllowRemove] = useState(defaultAllowRemove);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState<AiTagSuggestionResult | null>(null);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (isOpen) {
      setProposal(null);
      setError('');
      setNewTagLimit(defaultNewTagLimit);
      setAllowRemove(defaultAllowRemove);
    }
  }, [isOpen, defaultNewTagLimit, defaultAllowRemove]);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    if (candidates.length === 0) return;
    setRunning(true);
    setError('');
    try {
      const res = await suggestTagsWithAI({
        unitLabel,
        instruction,
        candidates,
        availableTags: availableTags.map((t) => ({ name: t.name, description: t.description })),
        newTagLimit,
        allowRemove,
      });
      setProposal(res);
      setCheckedIds(new Set(res.items.map((it) => it.id)));
    } catch (err: any) {
      setError(err?.message || 'AI 生成标签建议失败');
    } finally {
      setRunning(false);
    }
  };

  const handleConfirmApply = async () => {
    if (!proposal) return;
    const candidateMap = new Map(candidates.map((c) => [c.id, c]));
    const selectedItems = proposal.items.filter((it) => checkedIds.has(it.id));
    if (selectedItems.length === 0) {
      onClose();
      return;
    }

    const neededNewNames = new Set<string>();
    const existingSet = new Set(availableTags.map((t) => t.name));
    for (const item of selectedItems) {
      for (const name of item.addTags) {
        if (!existingSet.has(name)) neededNewNames.add(name);
      }
    }

    const createdTagNames: string[] = [];
    const currentPool = [...availableTags];
    for (const name of neededNewNames) {
      const meta = proposal.newTags.find((n) => n.name === name);
      const created = await upsertTagDefinition({
        scope,
        name,
        color: pickNextTagColor(currentPool),
        description: meta?.description,
      });
      currentPool.push(created);
      createdTagNames.push(created.name);
    }

    const changes: AppliedTagChange[] = [];
    for (const item of selectedItems) {
      const orig = candidateMap.get(item.id);
      if (!orig) continue;
      const removeSet = new Set(item.removeTags);
      const next = Array.from(
        new Set([
          ...orig.existingTags.filter((t) => !removeSet.has(t)),
          ...item.addTags,
        ])
      );
      changes.push({
        id: item.id,
        previousTags: [...orig.existingTags],
        nextTags: next,
      });
    }

    await onApply(changes, createdTagNames);
    onClose();
  };

  const candidateTitleMap = new Map(candidates.map((c) => [c.id, c.title]));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 flex flex-col max-h-[86vh] space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-2 border-b border-slate-200/70 dark:border-slate-800">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-800 dark:text-slate-100">
            <Sparkles className="w-4 h-4 text-indigo-600" />
            <span>✦ AI 打标签（共 {candidates.length} {unitLabel}）</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-full text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>

        {!proposal ? (
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                打标指令（AI 会优先复用已有标签说明）
              </label>
              <textarea
                rows={3}
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700">
                <label className="block font-semibold mb-1">最多新建标签数</label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={newTagLimit}
                  onChange={(e) => setNewTagLimit(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <label className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowRemove}
                  onChange={(e) => setAllowRemove(e.target.checked)}
                />
                <span>允许 AI 建议去掉已有标签</span>
              </label>
            </div>

            {error && <p className="text-rose-600 text-xs">{error}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-xl text-slate-500 hover:bg-slate-100">
                取消
              </button>
              <button
                type="button"
                disabled={running || candidates.length === 0}
                onClick={() => void handleGenerate()}
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
              >
                {running && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{running ? 'AI 分析中...' : '生成打标建议'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-semibold">
                建议修改 {proposal.items.length} 条，拟新建 {proposal.newTags.length} 个标签（勾选后点「应用」生效，支持按 U 撤销）：
              </p>
              {proposal.newTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {proposal.newTags.map((nt) => (
                    <span
                      key={nt.name}
                      className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 text-[11px]"
                    >
                      + 新标签：{nt.name}{nt.description ? `（${nt.description}）` : ''}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 max-h-72">
              {proposal.items.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">AI 认为当前标签已合适，没有建议改动</p>
              ) : (
                proposal.items.map((item) => {
                  const checked = checkedIds.has(item.id);
                  return (
                    <label
                      key={item.id}
                      className="flex items-start gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = new Set(checkedIds);
                          e.target.checked ? next.add(item.id) : next.delete(item.id);
                          setCheckedIds(next);
                        }}
                        className="mt-0.5"
                      />
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                          {candidateTitleMap.get(item.id) ?? item.id}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {item.addTags.map((t) => (
                            <span key={`add-${t}`} className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[11px]">
                              + #{t}
                            </span>
                          ))}
                          {item.removeTags.map((t) => (
                            <span key={`rm-${t}`} className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 text-[11px] line-through">
                              #{t}
                            </span>
                          ))}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setProposal(null)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
              >
                返回改指令
              </button>
              <div className="flex gap-2">
                <button type="button" onClick={onClose} className="px-3 py-1.5 rounded-xl text-slate-500">
                  放弃
                </button>
                <button
                  type="button"
                  disabled={checkedIds.size === 0}
                  onClick={() => void handleConfirmApply()}
                  className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white font-semibold flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>应用 ({checkedIds.size})</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
