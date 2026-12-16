import {
  db,
  type FollowGroup,
  type ReadingConversation,
  type ReadingQueueItem,
  type ReadingRecord,
  type TagDefinition,
  type ZhihuArticleItem,
  type ZhihuCollection,
  type ZhihuFollowee,
} from '../db';
import {
  getActiveSettings,
  loadProfileStore,
  redactProfilesForBackup,
  restoreProfilesFromBackup,
  type ApiProfile,
} from './apiProfiles';
import {
  loadSiteBadgeConfig,
  saveSiteBadgeConfig,
  type SiteBadgeConfig,
} from './siteBadges';

export interface ZhihuFlowBackupData {
  version: number;
  appName: string;
  exportedAt: string;
  settingsOnly?: boolean;
  collections: ZhihuCollection[];
  articles: ZhihuArticleItem[];
  tags?: TagDefinition[];
  readingRecords?: ReadingRecord[];
  conversations?: ReadingConversation[];
  followees?: ZhihuFollowee[];
  followGroups?: FollowGroup[];
  readingQueue?: ReadingQueueItem[];
  siteBadgeConfig?: SiteBadgeConfig;
  /** 新格式：完整档案，但 Key 已置空。 */
  profiles?: ApiProfile[];
  activeProfileId?: string;
  /** 旧格式兼容字段；导出时 Key 同样置空。 */
  settings?: any;
}

export interface BackupExportResult {
  collectionsCount: number;
  articlesCount: number;
}

export interface BackupImportResult {
  collectionsCount: number;
  articlesCount: number;
  /** 备份中的 Key 已按 ADR-0007 置空，用户需要重新填写。 */
  keyRequiresRefill: boolean;
}

/** 统一导出成功提示，确保设置面板与侧边栏出口都声明 Key 未写入备份。 */
export function formatBackupExportMessage(res: BackupExportResult): string {
  return `备份成功！已导出 ${res.collectionsCount} 个收藏夹与 ${res.articlesCount} 篇内容；API Key 未写入备份。`;
}

/** 统一导入成功提示，含 API 配置时明确提醒用户重填 Key。 */
export function formatBackupImportMessage(res: BackupImportResult): string {
  const keyHint = res.keyRequiresRefill ? ' API Key 已按安全策略置空，请重新填写后再测试连通性。' : '';
  return `🎉 导入成功！已还原 ${res.collectionsCount} 个收藏夹与 ${res.articlesCount} 篇内容。${keyHint}`;
}

function triggerJsonDownload(filename: string, data: unknown): void {
  const jsonString = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * 导出全量本地数据（收藏夹、文章、摘读记录、问答历史、关注、标签与配置档案）为 JSON 文件
 */
export async function exportAllDataToJson(): Promise<BackupExportResult> {
  const [
    collections,
    articles,
    tags,
    readingRecords,
    conversations,
    followees,
    followGroups,
    readingQueue,
    siteBadgeConfig,
    store,
  ] = await Promise.all([
    db.collections.toArray(),
    db.articles.toArray(),
    db.tags.toArray(),
    db.readingRecords.toArray(),
    db.conversations.toArray(),
    db.followees.toArray(),
    db.followGroups.toArray(),
    db.readingQueue.toArray(),
    loadSiteBadgeConfig(),
    loadProfileStore(),
  ]);
  const settings = getActiveSettings(store);

  const backupData: ZhihuFlowBackupData = {
    version: 2,
    appName: 'ZhihuFlow',
    exportedAt: new Date().toISOString(),
    collections,
    articles,
    tags,
    readingRecords,
    conversations,
    followees,
    followGroups,
    readingQueue,
    siteBadgeConfig,
    profiles: redactProfilesForBackup(store),
    activeProfileId: store.activeProfileId,
    settings: settings ? { ...settings, apiKey: '' } : undefined,
  };

  const dateStr = new Date().toISOString().slice(0, 10);
  triggerJsonDownload(`ZhihuFlow_Backup_${dateStr}_(${articles.length}篇).json`, backupData);

  return { collectionsCount: collections.length, articlesCount: articles.length };
}

/**
 * 仅导出纯配置与提示词（不含文章与历史库），用于快速迁移模型档案、提示词和页面角标开关
 */
export async function exportSettingsOnlyToJson(): Promise<void> {
  const [store, siteBadgeConfig] = await Promise.all([
    loadProfileStore(),
    loadSiteBadgeConfig(),
  ]);
  const settings = getActiveSettings(store);

  const payload: ZhihuFlowBackupData = {
    version: 2,
    appName: 'ZhihuFlow',
    exportedAt: new Date().toISOString(),
    settingsOnly: true,
    collections: [],
    articles: [],
    siteBadgeConfig,
    profiles: redactProfilesForBackup(store),
    activeProfileId: store.activeProfileId,
    settings: settings ? { ...settings, apiKey: '' } : undefined,
  };

  const dateStr = new Date().toISOString().slice(0, 10);
  triggerJsonDownload(`ZhihuFlow_Settings_${dateStr}.json`, payload);
}

/**
 * 从 JSON 文件解析并导入数据到本地 IndexedDB
 */
export async function importDataFromJsonFile(file: File): Promise<BackupImportResult> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const text = e.target?.result as string;
        if (!text) throw new Error('文件内容为空！');
        const data = JSON.parse(text) as Partial<ZhihuFlowBackupData>;

        const isSettingsOnly = Boolean(data.settingsOnly);
        if (!isSettingsOnly && (!Array.isArray(data.collections) || !Array.isArray(data.articles))) {
          throw new Error('无效的备份文件：未包含有效的收藏夹或文章数据');
        }

        const collections = Array.isArray(data.collections) ? data.collections : [];
        const articles = Array.isArray(data.articles) ? data.articles : [];

        if (collections.length > 0) await db.collections.bulkPut(collections);
        if (articles.length > 0) await db.articles.bulkPut(articles);
        if (Array.isArray(data.tags) && data.tags.length > 0) await db.tags.bulkPut(data.tags);
        if (Array.isArray(data.readingRecords) && data.readingRecords.length > 0) {
          await db.readingRecords.bulkPut(data.readingRecords);
        }
        if (Array.isArray(data.conversations) && data.conversations.length > 0) {
          await db.conversations.bulkPut(data.conversations);
        }
        if (Array.isArray(data.followees) && data.followees.length > 0) {
          await db.followees.bulkPut(data.followees);
        }
        if (Array.isArray(data.followGroups) && data.followGroups.length > 0) {
          await db.followGroups.bulkPut(data.followGroups);
        }
        if (Array.isArray(data.readingQueue) && data.readingQueue.length > 0) {
          await db.readingQueue.bulkPut(data.readingQueue);
        }
        if (data.siteBadgeConfig) {
          await saveSiteBadgeConfig(data.siteBadgeConfig);
        }

        const hasApiBackup = Array.isArray(data.profiles) || Boolean(data.settings?.endpoint);
        if (hasApiBackup) {
          await restoreProfilesFromBackup({
            profiles: data.profiles,
            activeProfileId: data.activeProfileId,
            settings: data.settings,
          });
        }

        resolve({
          collectionsCount: collections.length,
          articlesCount: articles.length,
          keyRequiresRefill: hasApiBackup,
        });
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => reject(new Error('读取备份文件失败'));
    reader.readAsText(file);
  });
}
