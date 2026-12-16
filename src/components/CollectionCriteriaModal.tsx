import React, { useEffect, useState } from 'react';
import { X, Sparkles, Lock, Globe, FolderPlus, Cpu, Brain, SearchCheck } from 'lucide-react';
import { db, type ZhihuCollection } from '../db';
import { loadProfileStore, type ApiProfile } from '../services/apiProfiles';
import { createCollection, renameCollection } from '../services/zhihuApi';

interface CollectionCriteriaModalProps {
  collection: ZhihuCollection | null;
  onClose: () => void;
  onSaved: (updated: ZhihuCollection) => void;
}

const CRITERIA_PRESETS: Array<{ label: string; text: string }> = [
  {
    label: '工程实战',
    text: '优先保留有完整架构图、性能数据、故障复盘或可直接复用代码的硬核工程经验；纯情绪吐槽、营销软文或空泛概念综述判定为可清理。',
  },
  {
    label: '系统学习',
    text: '保留体系化讲解、第一性原理推演、论文精读和可长期查阅的参考索引；碎片化新闻与时效性过强的短评建议清理。',
  },
  {
    label: '避坑指南',
    text: '重点考察评论区或正文是否给出反例、边界条件与真实踩坑结论；只讲优点不谈前提条件的内容标为不确定。',
  },
];

export const CollectionCriteriaModal: React.FC<CollectionCriteriaModalProps> = ({
  collection,
  onClose,
  onSaved,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [includedInTriage, setIncludedInTriage] = useState(true);
  const [criteria, setCriteria] = useState('');
  const [profileId, setProfileId] = useState('');
  const [thinkingMode, setThinkingMode] = useState<'inherit' | 'on' | 'off'>('inherit');
  const [webSearchMode, setWebSearchMode] = useState<'inherit' | 'on' | 'off'>('inherit');
  const [profiles, setProfiles] = useState<ApiProfile[]>([]);
  const [syncRemote, setSyncRemote] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!collection) return;
    setTitle(collection.title);
    setDescription(collection.description ?? '');
    setIsPrivate(Boolean(collection.isPrivate));
    setIncludedInTriage(collection.includedInTriage !== false);
    setCriteria(collection.criteria ?? '');
    setProfileId(collection.profileId ?? '');
    setThinkingMode(
      collection.enableThinking === true ? 'on' : collection.enableThinking === false ? 'off' : 'inherit'
    );
    setWebSearchMode(
      collection.enableWebSearch === true ? 'on' : collection.enableWebSearch === false ? 'off' : 'inherit'
    );
    setSyncRemote(false);
    setError('');
    void loadProfileStore().then((store) => setProfiles(store.profiles));
  }, [collection]);

  if (!collection) return null;

  const handleSave = async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('收藏夹名称不能为空');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const metadataChanged =
        cleanTitle !== collection.title ||
        description !== (collection.description ?? '') ||
        isPrivate !== Boolean(collection.isPrivate);

      if (syncRemote && metadataChanged) {
        await renameCollection(collection.id, cleanTitle, description, isPrivate);
      }

      const next: ZhihuCollection = {
        ...collection,
        title: cleanTitle,
        description,
        isPrivate,
        includedInTriage,
        criteria: criteria.trim() || undefined,
        profileId: profileId || undefined,
        enableThinking: thinkingMode === 'inherit' ? undefined : thinkingMode === 'on',
        enableWebSearch: webSearchMode === 'inherit' ? undefined : webSearchMode === 'on',
      };

      await db.collections.put(next);
      onSaved(next);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-fade-in">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              收藏夹设置与 AI 判断标准
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              为「{collection.title}」配置独立分拣规则、专属模型与同步选项
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-xs">
          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                收藏夹名称
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                可见性与分拣范围
              </label>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsPrivate(!isPrivate)}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition ${
                    isPrivate
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 text-amber-700 dark:text-amber-300'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isPrivate ? <Lock className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
                  <span>{isPrivate ? '私密' : '公开'}</span>
                </button>

                <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includedInTriage}
                    onChange={(e) => setIncludedInTriage(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  <span>纳入分拣视角</span>
                </label>
              </div>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              收藏夹简介（说明本夹应收录何类主题）
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="简述该收藏夹的定位，AI 重分类推荐归属时会重点参考..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
            />
            <label className="inline-flex items-center gap-1.5 mt-1.5 text-[11px] text-slate-500 cursor-pointer">
              <input
                type="checkbox"
                checked={syncRemote}
                onChange={(e) => setSyncRemote(e.target.checked)}
                className="rounded text-blue-600"
              />
              <span>保存时同步名称/简介/隐私状态到知乎线上</span>
            </label>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                专属「判断标准」Prompt（优先于全局默认筛选标准）
              </label>
              <div className="flex items-center gap-1">
                {CRITERIA_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setCriteria(p.text)}
                    className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 hover:bg-blue-100 text-[11px] font-medium"
                  >
                    + {p.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={3}
              value={criteria}
              onChange={(e) => setCriteria(e.target.value)}
              placeholder="留空则使用「设置」中的全局分拣筛选提示词..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Cpu className="w-3.5 h-3.5 text-indigo-500" />
                专属模型档案
              </label>
              <select
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
              >
                <option value="">跟随当前全局激活档案</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.settings.model})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Brain className="w-3.5 h-3.5 text-purple-500" />
                开启思考
              </label>
              <select
                value={thinkingMode}
                onChange={(e) => setThinkingMode(e.target.value as 'inherit' | 'on' | 'off')}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
              >
                <option value="inherit">跟随档案默认</option>
                <option value="on">本夹强制开启</option>
                <option value="off">本夹强制关闭</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                <SearchCheck className="w-3.5 h-3.5 text-emerald-500" />
                联网核实
              </label>
              <select
                value={webSearchMode}
                onChange={(e) => setWebSearchMode(e.target.value as 'inherit' | 'on' | 'off')}
                className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
              >
                <option value="inherit">跟随档案默认</option>
                <option value="on">本夹强制开启</option>
                <option value="off">本夹强制关闭</option>
              </select>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-sm disabled:opacity-50"
          >
            {saving ? '保存中...' : '保存设置'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface CreateCollectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (created: ZhihuCollection) => void;
}

export const CreateCollectionModal: React.FC<CreateCollectionModalProps> = ({
  isOpen,
  onClose,
  onCreated,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('请输入新收藏夹名称');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const col = await createCollection(title, description, isPrivate);
      await db.collections.put(col);
      setTitle('');
      setDescription('');
      setIsPrivate(false);
      onCreated(col);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建知乎收藏夹失败');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden animate-fade-in"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-slate-100">
            <FolderPlus className="w-4 h-4 text-blue-600" />
            <span>在知乎新建收藏夹</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          {error && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 border border-rose-200 dark:border-rose-900">
              {error}
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              收藏夹标题
            </label>
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：系统架构与高并发"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              简介描述（可选）
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="说明该收藏夹收纳的内容标准，有助于 AI 自动归类"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
            />
          </div>

          <label className="flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="rounded text-blue-600"
            />
            <span>设为仅自己可见（私密收藏夹）</span>
          </label>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/80 border-t border-slate-100 dark:border-slate-800 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={creating}
            className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
          >
            {creating ? '创建中...' : '确认创建'}
          </button>
        </div>
      </form>
    </div>
  );
};
