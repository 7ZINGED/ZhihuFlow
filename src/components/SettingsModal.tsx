import React, { useState, useEffect, useRef } from 'react';
import {
  Settings,
  X,
  Save,
  Key,
  Globe,
  Cpu,
  Download,
  Upload,
  Database,
  RotateCcw,
  Sparkles,
  Sliders,
  Tag,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  HardDrive,
  Eye,
  Trash2,
} from 'lucide-react';
import { type AISettings } from '../db';
import {
  DEFAULT_TRIAGE_PROMPT,
  DEFAULT_CATEGORIZE_PROMPT,
  normalizeEndpoint,
  testApiConnection,
  type ConnectionTestResult,
} from '../services/ai';
import {
  DEFAULT_WEB_QUICK_PROMPTS,
  DEFAULT_WEB_SUMMARY_PROMPT,
  DEFAULT_WEB_SYSTEM_PROMPT,
  DEFAULT_ZHIHU_QUICK_PROMPTS,
  DEFAULT_ZHIHU_SUMMARY_PROMPT,
  DEFAULT_ZHIHU_SYSTEM_PROMPT,
  MAX_QUICK_PROMPTS,
  normalizeQuickPrompts,
} from '../services/aiPrompts';
import { detectProviderCapabilities } from '../services/aiCapabilities';
import {
  DEFAULT_AI_SETTINGS,
  addProfile,
  deleteProfile,
  getActiveSettings,
  loadProfileStore,
  normalizeAISettings,
  renameProfile,
  saveProfileStore,
  setActiveProfile,
  type ApiProfileStore,
} from '../services/apiProfiles';
import {
  exportAllDataToJson,
  exportSettingsOnlyToJson,
  formatBackupExportMessage,
  formatBackupImportMessage,
  importDataFromJsonFile,
} from '../services/backup';
import {
  hasOriginPermission,
  isBuiltinLocalOrigin,
  requestOriginPermission,
} from '../services/permissions';
import { clearNonStarredConversations } from '../services/readingRecords';
import {
  DEFAULT_SITE_BADGE_CONFIG,
  SITE_SURFACE_LABELS,
  cloneSiteBadgeConfig,
  loadSiteBadgeConfig,
  saveSiteBadgeConfig,
  type SiteBadgeConfig,
  type SurfaceBadgeOptions,
} from '../services/siteBadges';
import { collectLiveStorageSnapshot, type StorageSnapshot } from '../services/storageStats';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onDataImported?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, onDataImported }) => {
  const [activeTab, setActiveTab] = useState<'api' | 'prompts' | 'badges' | 'storage' | 'backup'>('api');
  const [promptSubTab, setPromptSubTab] = useState<'triage' | 'zhihu' | 'web'>('triage');
  const [settings, setSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [profileStore, setProfileStore] = useState<ApiProfileStore>({
    profiles: [],
    activeProfileId: '',
  });
  const [profileName, setProfileName] = useState('');
  const [badgeConfig, setBadgeConfig] = useState<SiteBadgeConfig>(() => cloneSiteBadgeConfig());
  const [storageSnapshot, setStorageSnapshot] = useState<StorageSnapshot | null>(null);
  const [endpointPermOk, setEndpointPermOk] = useState<boolean>(true);

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [backupMsg, setBackupMsg] = useState('');
  const [backupLoading, setBackupLoading] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshStorageStats = async () => {
    try {
      const snap = await collectLiveStorageSnapshot();
      setStorageSnapshot(snap);
    } catch {
      // 忽略统计异常
    }
  };

  useEffect(() => {
    if (isOpen) {
      void (async () => {
        const [store, loadedBadges] = await Promise.all([loadProfileStore(), loadSiteBadgeConfig()]);
        const active = store.profiles.find((p) => p.id === store.activeProfileId);
        setProfileStore(store);
        setProfileName(active?.name ?? '默认配置');
        setSettings(normalizeAISettings(getActiveSettings(store) ?? DEFAULT_AI_SETTINGS));
        setBadgeConfig(loadedBadges);
        await refreshStorageStats();
      })();
      setMsg('');
      setBackupMsg('');
      setTestResult(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const ep = settings.endpoint?.trim() || '';
    if (!ep) {
      setEndpointPermOk(true);
      return;
    }
    if (isBuiltinLocalOrigin(ep)) {
      setEndpointPermOk(true);
      return;
    }
    void hasOriginPermission(ep).then((ok) => {
      if (!cancelled) setEndpointPermOk(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, settings.endpoint]);

  if (!isOpen) return null;

  const caps = detectProviderCapabilities(settings.endpoint, settings.model);

  const persistDraftToActive = async (): Promise<ApiProfileStore> => {
    const next = renameProfile(profileStore, profileStore.activeProfileId, profileName.trim() || '未命名配置');
    const active = next.profiles.find((p) => p.id === next.activeProfileId);
    if (!active) return profileStore;
    active.settings = normalizeAISettings(settings);
    await Promise.all([saveProfileStore(next), saveSiteBadgeConfig(badgeConfig)]);
    setProfileStore(next);
    return next;
  };

  const loadActiveIntoEditor = (store: ApiProfileStore) => {
    const active = store.profiles.find((p) => p.id === store.activeProfileId);
    setProfileName(active?.name ?? '默认配置');
    setSettings(normalizeAISettings(getActiveSettings(store) ?? DEFAULT_AI_SETTINGS));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await persistDraftToActive();
      setMsg('设置已成功保存！');
      setTimeout(() => {
        setMsg('');
        onClose();
      }, 700);
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchProfile = async (id: string) => {
    if (id === profileStore.activeProfileId) return;
    try {
      const saved = await persistDraftToActive();
      const next = setActiveProfile(saved, id);
      await saveProfileStore(next);
      setProfileStore(next);
      loadActiveIntoEditor(next);
      setMsg(`已切换到档案「${next.profiles.find((p) => p.id === id)?.name ?? ''}」`);
      setTimeout(() => setMsg(''), 2200);
    } catch (e: any) {
      setMsg(`切换失败: ${e.message}`);
    }
  };

  const handleAddProfile = async () => {
    const name = window.prompt('新 API 配置档案名称', '新配置');
    if (!name?.trim()) return;
    try {
      const saved = await persistDraftToActive();
      const next = addProfile(saved, name.trim(), normalizeAISettings(settings));
      await saveProfileStore(next);
      setProfileStore(next);
      loadActiveIntoEditor(next);
      setMsg(`已新增并切换到档案「${name.trim()}」`);
      setTimeout(() => setMsg(''), 2200);
    } catch (e: any) {
      setMsg(`新增失败: ${e.message}`);
    }
  };

  const handleRenameProfile = async () => {
    if (!profileName.trim()) {
      setMsg('档案名称不能为空');
      return;
    }
    try {
      await persistDraftToActive();
      setMsg('档案名称已更新');
      setTimeout(() => setMsg(''), 2200);
    } catch (e: any) {
      setMsg(`重命名失败: ${e.message}`);
    }
  };

  const handleDeleteProfile = async () => {
    if (profileStore.profiles.length <= 1) {
      setMsg('至少需要保留一份 API 配置档案');
      setTimeout(() => setMsg(''), 2200);
      return;
    }
    if (!window.confirm(`确定删除当前档案「${profileName}」吗？此操作不可撤销。`)) return;
    try {
      const saved = await persistDraftToActive();
      const next = deleteProfile(saved, saved.activeProfileId);
      if (next.profiles.length === saved.profiles.length) {
        setMsg('无法删除最后一份档案');
        return;
      }
      await saveProfileStore(next);
      setProfileStore(next);
      loadActiveIntoEditor(next);
      setMsg('档案已删除，已切换到剩余档案');
      setTimeout(() => setMsg(''), 2200);
    } catch (e: any) {
      setMsg(`删除失败: ${e.message}`);
    }
  };

  const handleGrantEndpointPermission = async () => {
    const granted = await requestOriginPermission(settings.endpoint);
    setEndpointPermOk(granted);
    setMsg(granted ? '✅ 已获得该接口域名访问权限' : '未授予域名权限，请重试');
    setTimeout(() => setMsg(''), 2500);
  };

  const handleTestConnection = async () => {
    if (testingConnection) return;
    setTestingConnection(true);
    setTestResult(null);
    try {
      if (!endpointPermOk && settings.endpoint) {
        const granted = await requestOriginPermission(settings.endpoint);
        setEndpointPermOk(granted);
      }
      const result = await testApiConnection(settings);
      setTestResult(result);
    } catch (e: any) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        category: 'response',
        message: `测试失败: ${e.message}`,
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleResetTriage = () => {
    setSettings((prev) => ({
      ...prev,
      customTriagePrompt: DEFAULT_TRIAGE_PROMPT,
    }));
    setMsg('已将【分拣筛选】提示词重置为系统默认');
    setTimeout(() => setMsg(''), 2500);
  };

  const handleResetCategorize = () => {
    setSettings((prev) => ({
      ...prev,
      customCategorizePrompt: DEFAULT_CATEGORIZE_PROMPT,
    }));
    setMsg('已将【词条分类】提示词重置为系统默认');
    setTimeout(() => setMsg(''), 2500);
  };

  const handleExportBackup = async () => {
    setBackupLoading(true);
    try {
      const res = await exportAllDataToJson();
      setBackupMsg(formatBackupExportMessage(res));
    } catch (e: any) {
      setBackupMsg(`导出失败: ${e.message}`);
    } finally {
      setBackupLoading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setBackupLoading(true);
    try {
      const res = await importDataFromJsonFile(file);
      const reloaded = await loadProfileStore();
      setProfileStore(reloaded);
      loadActiveIntoEditor(reloaded);
      setTestResult(null);
      setBackupMsg(formatBackupImportMessage(res));
      await refreshStorageStats();
      onDataImported?.();
    } catch (err: any) {
      setBackupMsg(`导入失败: ${err.message}`);
    } finally {
      setBackupLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleClearNonStarredChats = async () => {
    if (!window.confirm('确定清空所有未星标摘读记录下的 AI 对话历史吗？（星标记录对话与知识库正文完整保留）')) {
      return;
    }
    const res = await clearNonStarredConversations();
    await refreshStorageStats();
    setMsg(`🧹 已清理 ${res.deleted} 段非星标对话，保留 ${res.keptStarred} 段星标对话`);
    setTimeout(() => setMsg(''), 2500);
  };

  const setPreset = (preset: 'deepseek' | 'openai' | 'ollama' | 'kimi') => {
    if (preset === 'deepseek') {
      setSettings((prev) => ({
        ...prev,
        endpoint: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
      }));
    } else if (preset === 'openai') {
      setSettings((prev) => ({
        ...prev,
        endpoint: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
      }));
    } else if (preset === 'ollama') {
      setSettings((prev) => ({
        ...prev,
        endpoint: 'http://127.0.0.1:11434/v1',
        model: 'qwen2.5:7b',
      }));
    } else if (preset === 'kimi') {
      setSettings((prev) => ({
        ...prev,
        endpoint: 'https://api.moonshot.cn/v1',
        model: 'moonshot-v1-8k',
      }));
    }
  };

  const updateSurfaceOption = (
    surface: keyof SiteBadgeConfig['surfaces'],
    field: keyof SurfaceBadgeOptions,
    val: boolean
  ) => {
    setBadgeConfig((prev) => ({
      ...prev,
      surfaces: {
        ...prev.surfaces,
        [surface]: {
          ...prev.surfaces[surface],
          [field]: val,
        },
      },
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-fade-in">
      <div className="glass-panel w-full max-w-3xl rounded-3xl p-6 shadow-2xl space-y-4 border border-slate-200 dark:border-slate-800 max-h-[92vh] flex flex-col">
        {/* 顶部标题栏 */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-200/60 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2 text-slate-800 dark:text-slate-100 font-bold text-base">
            <Settings className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>知流设置中心 · 模型、提示词与原站体验</span>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 5 Tabs 导航 */}
        <div className="grid grid-cols-5 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/80 shrink-0 text-xs font-semibold">
          {(
            [
              ['api', '接口与能力', Globe],
              ['prompts', '提示词配置', Sliders],
              ['badges', '页面标记', Eye],
              ['storage', '数据与存储', HardDrive],
              ['backup', '备份与恢复', Database],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              onClick={() => {
                setActiveTab(key);
                if (key === 'storage') void refreshStorageStats();
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl transition ${
                activeTab === key
                  ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {/* 主内容滚动区 */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
          {/* TAB 1: API 配置档案与平台能力 */}
          {activeTab === 'api' && (
            <div className="space-y-4 animate-fade-in">
              <div className="p-3 rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 space-y-2.5">
                <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100 text-xs">
                  <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <span>API 配置档案</span>
                  <span className="ml-auto text-[10px] font-medium text-blue-600 dark:text-blue-400">
                    正在编辑：{profileName || '默认配置'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <select
                    value={profileStore.activeProfileId}
                    onChange={(e) => void handleSwitchProfile(e.target.value)}
                    className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    {profileStore.profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleAddProfile()}
                    className="px-2.5 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-medium hover:bg-blue-700 transition"
                  >
                    新增档案
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRenameProfile()}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs hover:bg-white dark:hover:bg-slate-800 transition"
                  >
                    重命名
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteProfile()}
                    disabled={profileStore.profiles.length <= 1}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 text-xs hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-40 transition"
                  >
                    删除
                  </button>
                </div>

                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="档案名称，例如：工作 DeepSeek"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">一键填入常用提供商：</label>
                <div className="flex flex-wrap gap-1.5">
                  <button onClick={() => setPreset('deepseek')} className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-medium">
                    DeepSeek
                  </button>
                  <button onClick={() => setPreset('openai')} className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-medium">
                    OpenAI
                  </button>
                  <button onClick={() => setPreset('kimi')} className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-medium">
                    Kimi 月之暗面
                  </button>
                  <button onClick={() => setPreset('ollama')} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                    本地 Ollama
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                      <Globe className="w-3.5 h-3.5 text-slate-400" />
                      API 地址 (Base URL / 自定义中转站):
                    </label>
                    {!endpointPermOk && settings.endpoint.trim() && (
                      <button
                        type="button"
                        onClick={() => void handleGrantEndpointPermission()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 text-[11px] font-semibold"
                      >
                        <ShieldCheck className="w-3 h-3" /> 授权该中转域名
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={settings.endpoint}
                    onChange={(e) => setSettings({ ...settings, endpoint: e.target.value })}
                    placeholder="例如: https://api.deepseek.com/v1"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100"
                  />
                  {settings.endpoint.trim() && (
                    <p className="mt-1 text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate">
                      实际请求：POST {normalizeEndpoint(settings.endpoint)}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300 mb-1">
                      <Cpu className="w-3.5 h-3.5 text-slate-400" />
                      模型名称 (Model):
                    </label>
                    <input
                      type="text"
                      value={settings.model}
                      onChange={(e) => setSettings({ ...settings, model: e.target.value })}
                      placeholder="例如: deepseek-chat 或 gpt-4o-mini"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300 mb-1">
                      <Key className="w-3.5 h-3.5 text-slate-400" />
                      API Key (密钥):
                    </label>
                    <input
                      type="password"
                      value={settings.apiKey}
                      onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })}
                      placeholder="sk-xxxxxxxx (本地可留空)"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                </div>

                {/* 平台能力与限流节流治理 */}
                <div className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      平台能力与限流策略（已识别：{caps.providerLabel}）
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="flex items-center gap-2 p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(settings.enableThinking)}
                        onChange={(e) => setSettings({ ...settings, enableThinking: e.target.checked })}
                        className="rounded text-blue-600"
                      />
                      <div>
                        <span className="font-semibold block">开启深度思考 (Thinking)</span>
                        <span className="text-[10px] text-slate-400">
                          {caps.supportsThinking ? '当前模型支持推理扩展参数' : '部分模型支持（不兼容时忽略）'}
                        </span>
                      </div>
                    </label>

                    <label className="flex items-center gap-2 p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(settings.enableWebSearch)}
                        onChange={(e) => setSettings({ ...settings, enableWebSearch: e.target.checked })}
                        className="rounded text-blue-600"
                      />
                      <div>
                        <span className="font-semibold block">精读 / 问答开启联网搜索</span>
                        <span className="text-[10px] text-slate-400">
                          {caps.supportsWebSearch ? '支持厂商联网插件注入' : '精读及侧栏追问时生效'}
                        </span>
                      </div>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-500 block">批处理间隔 (秒)</span>
                      <input
                        type="number"
                        min={0}
                        max={60}
                        step={0.5}
                        value={settings.requestIntervalSec ?? 0}
                        onChange={(e) =>
                          setSettings({ ...settings, requestIntervalSec: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-500 block">粗读 MaxTokens</span>
                      <input
                        type="number"
                        min={128}
                        value={settings.maxTokensQuick ?? ''}
                        placeholder="默认"
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            maxTokensQuick: e.target.value ? Math.max(128, Number(e.target.value)) : undefined,
                          })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-500 block">分类 MaxTokens</span>
                      <input
                        type="number"
                        min={128}
                        value={settings.maxTokensCategorize ?? ''}
                        placeholder="默认"
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            maxTokensCategorize: e.target.value ? Math.max(128, Number(e.target.value)) : undefined,
                          })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[10px] text-slate-500 block">精读 MaxTokens</span>
                      <input
                        type="number"
                        min={256}
                        value={settings.maxTokensDeep ?? ''}
                        placeholder="默认"
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            maxTokensDeep: e.target.value ? Math.max(256, Number(e.target.value)) : undefined,
                          })
                        }
                        className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-3 rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>连通性测试</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleTestConnection()}
                      disabled={testingConnection}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 transition"
                    >
                      {testingConnection ? '测试中...' : '测试当前档案'}
                    </button>
                  </div>

                  {testResult && (
                    <div
                      className={`flex items-start gap-1.5 text-[11px] leading-relaxed ${
                        testResult.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      )}
                      <span>
                        {testResult.ok
                          ? `连接成功：模型 ${testResult.model ?? settings.model}，耗时 ${testResult.latencyMs}ms`
                          : `${testResult.message}（耗时 ${testResult.latencyMs}ms）`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: 提示词配置 (三套子页签) */}
          {activeTab === 'prompts' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-xs font-semibold">
                <button
                  onClick={() => setPromptSubTab('triage')}
                  className={`flex-1 py-1.5 rounded-lg transition ${
                    promptSubTab === 'triage' ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  分拣与词条分类
                </button>
                <button
                  onClick={() => setPromptSubTab('zhihu')}
                  className={`flex-1 py-1.5 rounded-lg transition ${
                    promptSubTab === 'zhihu' ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  知乎侧栏问答
                </button>
                <button
                  onClick={() => setPromptSubTab('web')}
                  className={`flex-1 py-1.5 rounded-lg transition ${
                    promptSubTab === 'web' ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  网页侧栏摘读
                </button>
              </div>

              {promptSubTab === 'triage' && (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100 text-xs">
                        <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        <span>分拣筛选提示词 (控制“值得留/可清理/不确定”评估准则)</span>
                      </div>
                      <button
                        onClick={handleResetTriage}
                        className="flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline font-medium"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>重置为默认</span>
                      </button>
                    </div>
                    <textarea
                      rows={5}
                      value={settings.customTriagePrompt || ''}
                      onChange={(e) => setSettings({ ...settings, customTriagePrompt: e.target.value })}
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    />
                  </div>

                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100 text-xs">
                        <Tag className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>词条分类提示词 (控制主题标签与目标收藏夹归类规则)</span>
                      </div>
                      <button
                        onClick={handleResetCategorize}
                        className="flex items-center gap-1 text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>重置为默认</span>
                      </button>
                    </div>
                    <textarea
                      rows={5}
                      value={settings.customCategorizePrompt || ''}
                      onChange={(e) => setSettings({ ...settings, customCategorizePrompt: e.target.value })}
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono"
                    />
                  </div>

                  <div className="p-3.5 rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="font-bold">每篇最大标签数：</span>
                      {[1, 2, 3, 4].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => setSettings({ ...settings, maxTagCount: num })}
                          className={`px-3 py-1 rounded-xl text-xs font-medium transition ${
                            (settings.maxTagCount || 2) === num
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {num} 个
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="flex items-center gap-2 p-2 rounded-xl bg-white/80 dark:bg-slate-800/70 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settings.allowModifyTags ?? true}
                          onChange={(e) => setSettings({ ...settings, allowModifyTags: e.target.checked })}
                          className="rounded text-indigo-600"
                        />
                        <span>重新分类允许覆盖已有标签</span>
                      </label>
                      <label className="flex items-center gap-2 p-2 rounded-xl bg-white/80 dark:bg-slate-800/70 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={settings.allowModifyDescription ?? true}
                          onChange={(e) => setSettings({ ...settings, allowModifyDescription: e.target.checked })}
                          className="rounded text-indigo-600"
                        />
                        <span>允许 AI 提炼并更新摘要描述</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <label className="space-y-1">
                        <span className="text-[11px] block">粗读单批上限</span>
                        <input
                          type="number"
                          min={1}
                          value={settings.batchLimitQuick ?? 30}
                          onChange={(e) => setSettings({ ...settings, batchLimitQuick: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] block">分类打包篇数</span>
                        <input
                          type="number"
                          min={1}
                          value={settings.batchLimitCategorize ?? 20}
                          onChange={(e) => setSettings({ ...settings, batchLimitCategorize: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] block">精读单批上限</span>
                        <input
                          type="number"
                          min={1}
                          value={settings.batchLimitDeep ?? 10}
                          onChange={(e) => setSettings({ ...settings, batchLimitDeep: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] block">全局聚类上限</span>
                        <input
                          type="number"
                          min={1}
                          value={settings.maxGlobalTags ?? 8}
                          onChange={(e) => setSettings({ ...settings, maxGlobalTags: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-full px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              )}

              {promptSubTab === 'zhihu' && (
                <div className="space-y-3 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-100">知乎内容侧边栏系统提示词</span>
                    <button
                      onClick={() =>
                        setSettings({
                          ...settings,
                          zhihuSystemPrompt: DEFAULT_ZHIHU_SYSTEM_PROMPT,
                          zhihuSummaryPrompt: DEFAULT_ZHIHU_SUMMARY_PROMPT,
                          zhihuQuickPrompts: [...DEFAULT_ZHIHU_QUICK_PROMPTS],
                        })
                      }
                      className="text-[11px] text-blue-600 hover:underline flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> 重置知乎提示词
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={settings.zhihuSystemPrompt ?? DEFAULT_ZHIHU_SYSTEM_PROMPT}
                    onChange={(e) => setSettings({ ...settings, zhihuSystemPrompt: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                  />
                  <div>
                    <label className="font-semibold block mb-1">点击「✦ 总结」时的默认指令</label>
                    <input
                      value={settings.zhihuSummaryPrompt ?? DEFAULT_ZHIHU_SUMMARY_PROMPT}
                      onChange={(e) => setSettings({ ...settings, zhihuSummaryPrompt: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">
                      知乎快捷追问气泡（每行 1 条，最多 {MAX_QUICK_PROMPTS} 条）
                    </label>
                    <textarea
                      rows={4}
                      value={(settings.zhihuQuickPrompts?.length
                        ? settings.zhihuQuickPrompts
                        : DEFAULT_ZHIHU_QUICK_PROMPTS
                      ).join('\n')}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          zhihuQuickPrompts: normalizeQuickPrompts(e.target.value.split('\n')),
                        })
                      }
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>
              )}

              {promptSubTab === 'web' && (
                <div className="space-y-3 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-100">任意网页侧边栏系统提示词</span>
                    <button
                      onClick={() =>
                        setSettings({
                          ...settings,
                          webSystemPrompt: DEFAULT_WEB_SYSTEM_PROMPT,
                          webSummaryPrompt: DEFAULT_WEB_SUMMARY_PROMPT,
                          webQuickPrompts: [...DEFAULT_WEB_QUICK_PROMPTS],
                        })
                      }
                      className="text-[11px] text-blue-600 hover:underline flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> 重置网页提示词
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={settings.webSystemPrompt ?? DEFAULT_WEB_SYSTEM_PROMPT}
                    onChange={(e) => setSettings({ ...settings, webSystemPrompt: e.target.value })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono text-xs"
                  />
                  <div>
                    <label className="font-semibold block mb-1">点击「✦ 总结」时的默认指令</label>
                    <input
                      value={settings.webSummaryPrompt ?? DEFAULT_WEB_SUMMARY_PROMPT}
                      onChange={(e) => setSettings({ ...settings, webSummaryPrompt: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">
                      网页快捷追问气泡（每行 1 条，最多 {MAX_QUICK_PROMPTS} 条）
                    </label>
                    <textarea
                      rows={4}
                      value={(settings.webQuickPrompts?.length
                        ? settings.webQuickPrompts
                        : DEFAULT_WEB_QUICK_PROMPTS
                      ).join('\n')}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          webQuickPrompts: normalizeQuickPrompts(e.target.value.split('\n')),
                        })
                      }
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: 原生知乎页面角标矩阵开关 */}
          {activeTab === 'badges' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800">
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={badgeConfig.showFloatingTrigger}
                      onChange={(e) =>
                        setBadgeConfig({ ...badgeConfig, showFloatingTrigger: e.target.checked })
                      }
                      className="rounded text-blue-600"
                    />
                    <span>在知乎页面右下角显示浮动按钮（「✦ AI 总结」与「📖 专注阅读」）</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={badgeConfig.autoTrackReadProgress}
                      onChange={(e) =>
                        setBadgeConfig({ ...badgeConfig, autoTrackReadProgress: e.target.checked })
                      }
                      className="rounded text-blue-600"
                    />
                    <span>滚动浏览知乎详情页时自动同步阅读进度（≥85% 标为已读）</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => setBadgeConfig(cloneSiteBadgeConfig(DEFAULT_SITE_BADGE_CONFIG))}
                  className="px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] hover:bg-white dark:hover:bg-slate-800"
                >
                  恢复默认矩阵
                </button>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-[11px] text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="py-2.5 px-3">知乎页面类型</th>
                      <th className="py-2.5 px-2 text-center">总开关</th>
                      <th className="py-2.5 px-2 text-center">AI 判断</th>
                      <th className="py-2.5 px-2 text-center">内容标签</th>
                      <th className="py-2.5 px-2 text-center">作者标签</th>
                      <th className="py-2.5 px-2 text-center">阅读进度</th>
                      <th className="py-2.5 px-2 text-center">一句话总结</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {SITE_SURFACE_LABELS.map((s) => {
                      const opts = badgeConfig.surfaces[s.key];
                      return (
                        <tr key={s.key} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-800 dark:text-slate-100">{s.label}</div>
                            <div className="text-[10px] text-slate-400">{s.desc}</div>
                          </td>
                          {(
                            [
                              'enabled',
                              'showAiVerdict',
                              'showContentTags',
                              'showAuthorTags',
                              'showReadProgress',
                              'showOneLineSummary',
                            ] as const
                          ).map((field) => (
                            <td key={field} className="py-2.5 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={opts[field]}
                                disabled={field !== 'enabled' && !opts.enabled}
                                onChange={(e) => updateSurfaceOption(s.key, field, e.target.checked)}
                                className="rounded text-blue-600 disabled:opacity-30 cursor-pointer"
                              />
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: 数据与存储容量诊断 & AI 预算表 */}
          {activeTab === 'storage' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-center justify-between">
                <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-blue-600" />
                  <span>IndexedDB 与本地存储实时快照</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleClearNonStarredChats()}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300 text-[11px] font-medium"
                  >
                    <Trash2 className="w-3 h-3" /> 清理非星标对话历史
                  </button>
                  <button
                    type="button"
                    onClick={() => void refreshStorageStats()}
                    className="px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px]"
                  >
                    刷新统计
                  </button>
                </div>
              </div>

              {storageSnapshot && (
                <>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-100/70 dark:bg-slate-800 text-[11px]">
                        <tr>
                          <th className="py-2 px-3">数据表 / 模块</th>
                          <th className="py-2 px-3">当前用量</th>
                          <th className="py-2 px-3">上限策略</th>
                          <th className="py-2 px-3">说明</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {storageSnapshot.rows.map((r) => (
                          <tr key={r.label}>
                            <td className="py-2 px-3 font-semibold">{r.label}</td>
                            <td className="py-2 px-3 text-blue-600 dark:text-blue-400 font-medium">{r.used}</td>
                            <td className="py-2 px-3">{r.limit}</td>
                            <td className="py-2 px-3 text-[11px] text-slate-500">{r.note}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="font-bold text-slate-800 dark:text-slate-100 pt-2">
                    AI 上下文预算与正文截断口径
                  </div>
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <table className="w-full text-left border-collapse">
                      <thead className="bg-slate-100/70 dark:bg-slate-800 text-[11px]">
                        <tr>
                          <th className="py-2 px-3">处理阶段</th>
                          <th className="py-2 px-3">上下文输入限制</th>
                          <th className="py-2 px-3">补充规则</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {storageSnapshot.aiBudgets.map((b) => (
                          <tr key={b.stage}>
                            <td className="py-2 px-3 font-semibold">{b.stage}</td>
                            <td className="py-2 px-3 text-indigo-600 dark:text-indigo-400 font-medium">{b.limit}</td>
                            <td className="py-2 px-3 text-[11px] text-slate-500">{b.note}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 5: 数据备份与恢复 */}
          {activeTab === 'backup' && (
            <div className="space-y-4 animate-fade-in">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>本地优先全量数据备份与冷迁移</span>
              </div>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 leading-relaxed">
                所有知乎收藏夹内容、AI 摘读要点、主题标签、摘读记录、关注分组及设置档案均保存在浏览器本地。导出 JSON 时默认脱敏清除 API Key，恢复导入后请按需重填密钥。
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  onClick={handleExportBackup}
                  disabled={backupLoading}
                  className="flex-1 min-w-[160px] flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                >
                  <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>导出全量备份 (.json)</span>
                </button>

                <button
                  onClick={async () => {
                    await exportSettingsOnlyToJson();
                    setBackupMsg('设置迁移文件已导出（不含文章与历史库，API Key 已脱敏置空）');
                  }}
                  disabled={backupLoading}
                  className="flex-1 min-w-[160px] flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                >
                  <Sliders className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>仅导出设置与提示词</span>
                </button>

                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={backupLoading}
                  className="flex-1 min-w-[160px] flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>导入备份 / 设置 (.json)</span>
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>

              {backupMsg && (
                <p className="text-xs text-center font-medium text-blue-600 dark:text-blue-400 animate-fade-in">
                  {backupMsg}
                </p>
              )}
            </div>
          )}
        </div>

        {msg && (
          <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium text-center shrink-0 animate-fade-in">
            {msg}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-200/60 dark:border-slate-800 shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium transition"
          >
            取消
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs bg-blue-600 hover:bg-blue-700 text-white font-medium shadow-md shadow-blue-500/20 disabled:opacity-50 transition"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '保存中...' : '保存全部配置'}
          </button>
        </div>
      </div>
    </div>
  );
};
