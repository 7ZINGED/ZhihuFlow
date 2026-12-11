import { db, updateContentSharedFields, type ChatTurn, type ReadingConversation, type ReadingRecord } from '../db';
import { normalizePageUrl } from './pageExtract';
import { MAX_NON_STARRED_CONVERSATIONS } from './storageStats';
import { downloadZipFile, type ZipEntryInput } from './zipExport';

export function buildRecordId(input: {
  kind: 'zhihu' | 'web';
  contentId?: string;
  url: string;
}): string {
  if (input.kind === 'zhihu' && input.contentId?.trim()) {
    return `zhihu:${input.contentId.trim()}`;
  }
  return `web:${normalizePageUrl(input.url)}`;
}

export async function upsertReadingRecord(
  input: Omit<ReadingRecord, 'id' | 'createdAt' | 'updatedAt' | 'tags'> & {
    id?: string;
    tags?: string[];
  }
): Promise<ReadingRecord> {
  const id =
    input.id ||
    buildRecordId({ kind: input.kind, contentId: input.contentId, url: input.url });
  const existing = await db.readingRecords.get(id);
  const now = Date.now();
  const next: ReadingRecord = {
    ...(existing ?? {
      id,
      kind: input.kind,
      url: normalizePageUrl(input.url),
      title: input.title,
      tags: [],
      createdAt: now,
      updatedAt: now,
    }),
    ...input,
    id,
    url: normalizePageUrl(input.url),
    tags: input.tags ?? existing?.tags ?? [],
    starred: existing?.starred ?? input.starred ?? false,
    userNote: input.userNote ?? existing?.userNote,
    aiSummary: input.aiSummary ?? existing?.aiSummary,
    aiTriageRating: input.aiTriageRating ?? existing?.aiTriageRating,
    updatedAt: now,
  };
  await db.readingRecords.put(next);
  return next;
}

export async function updateRecordNote(recordId: string, userNote: string): Promise<void> {
  const clean = userNote.trim();
  const now = Date.now();
  const rec = await db.readingRecords.get(recordId);
  if (rec) {
    await db.readingRecords.update(recordId, { userNote: clean, updatedAt: now });
    if (rec.contentId) {
      await updateContentSharedFields(rec.contentId, { userNote: clean, userNoteUpdatedAt: now });
    }
  }
}

export async function countNonStarredConversations(): Promise<{
  nonStarred: number;
  starred: number;
}> {
  const [records, conversations] = await Promise.all([
    db.readingRecords.toArray(),
    db.conversations.toArray(),
  ]);
  const starredIds = new Set(records.filter((r) => r.starred).map((r) => r.id));
  let nonStarred = 0;
  let starred = 0;
  for (const conv of conversations) {
    if (starredIds.has(conv.recordId)) starred += 1;
    else nonStarred += 1;
  }
  return { nonStarred, starred };
}

/**
 * 超出上限时按最旧更新时间清理非星标对话；星标记录所属对话永久豁免。
 */
export async function enforceConversationLimit(
  limit: number = MAX_NON_STARRED_CONVERSATIONS
): Promise<number> {
  const [records, conversations] = await Promise.all([
    db.readingRecords.toArray(),
    db.conversations.toArray(),
  ]);
  const starredIds = new Set(records.filter((r) => r.starred).map((r) => r.id));
  const unstarred = conversations
    .filter((c) => !starredIds.has(c.recordId))
    .sort((a, b) => a.updatedAt - b.updatedAt);

  const excess = unstarred.length - Math.max(0, limit);
  if (excess <= 0) return 0;

  const toDelete = unstarred.slice(0, excess).map((c) => c.id);
  await db.conversations.bulkDelete(toDelete);
  return toDelete.length;
}

export async function toggleRecordStar(
  recordId: string,
  limit: number = MAX_NON_STARRED_CONVERSATIONS
): Promise<{ starred: boolean; trimmedCount: number }> {
  const rec = await db.readingRecords.get(recordId);
  if (!rec) return { starred: false, trimmedCount: 0 };
  const nextStarred = !rec.starred;
  await db.readingRecords.update(recordId, { starred: nextStarred, updatedAt: Date.now() });
  const trimmedCount = nextStarred ? 0 : await enforceConversationLimit(limit);
  return { starred: nextStarred, trimmedCount };
}

export async function saveConversation(params: {
  conversationId?: string;
  recordId: string;
  title: string;
  url: string;
  messages: ChatTurn[];
  profileId?: string;
  limit?: number;
}): Promise<ReadingConversation> {
  const now = Date.now();
  const id =
    params.conversationId ||
    `conv-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const existing = await db.conversations.get(id);
  const conv: ReadingConversation = {
    id,
    recordId: params.recordId,
    title: params.title,
    url: normalizePageUrl(params.url),
    messages: params.messages,
    profileId: params.profileId ?? existing?.profileId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await db.conversations.put(conv);
  await enforceConversationLimit(params.limit ?? MAX_NON_STARRED_CONVERSATIONS);
  return conv;
}

export async function deleteConversation(conversationId: string): Promise<void> {
  await db.conversations.delete(conversationId);
}

export async function clearNonStarredConversations(): Promise<{
  deleted: number;
  keptStarred: number;
}> {
  const [records, conversations] = await Promise.all([
    db.readingRecords.toArray(),
    db.conversations.toArray(),
  ]);
  const starredIds = new Set(records.filter((r) => r.starred).map((r) => r.id));
  const toDelete = conversations.filter((c) => !starredIds.has(c.recordId)).map((c) => c.id);
  const keptStarred = conversations.length - toDelete.length;
  if (toDelete.length > 0) {
    await db.conversations.bulkDelete(toDelete);
  }
  return { deleted: toDelete.length, keptStarred };
}

export function formatRecordToMarkdown(
  record: ReadingRecord,
  conversations: readonly ReadingConversation[]
): string {
  const dateStr = new Date(record.updatedAt).toISOString().slice(0, 10);
  const tagLines = record.tags.map((t) => `  - ${t}`).join('\n');
  const convText = conversations
    .map((conv, idx) => {
      const turns = conv.messages
        .map((m) => `**${m.role === 'user' ? '提问' : 'AI'}**：\n${m.content}`)
        .join('\n\n');
      return `### 对话 ${idx + 1}\n\n${turns}`;
    })
    .join('\n\n---\n\n');

  return `---
title: "${record.title.replace(/"/g, '\\"')}"
source: "${record.url}"
kind: "${record.kind}"
author: "${record.author || '未知'}"
date: "${dateStr}"
${record.starred ? 'starred: true\n' : ''}tags:
${tagLines || '  - 摘读记录'}
---

# ${record.title}

> 来源: [${record.url}](${record.url}) | 作者: **${record.author || '未知'}**

${record.userNote ? `## 📝 个人备注\n${record.userNote}\n` : ''}
${record.aiSummary ? `## 💡 AI 摘要\n${record.aiSummary}\n` : ''}
${convText ? `## 💬 AI 问答记录\n\n${convText}\n` : ''}
${record.pageMarkdown ? `## 📖 原文正文\n\n${record.pageMarkdown}\n` : ''}`;
}

export function buildRecordsZipEntries(
  records: readonly ReadingRecord[],
  conversationsByRecordId: Map<string, ReadingConversation[]>
): ZipEntryInput[] {
  return records.map((rec) => {
    const safeTitle = rec.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 50) || '未命名笔记';
    const convs = conversationsByRecordId.get(rec.id) ?? [];
    return {
      name: `${safeTitle}.md`,
      content: formatRecordToMarkdown(rec, convs),
    };
  });
}

export function exportRecordsAsZip(
  records: readonly ReadingRecord[],
  conversationsByRecordId: Map<string, ReadingConversation[]>
): void {
  const dateStr = new Date().toISOString().slice(0, 10);
  const entries = buildRecordsZipEntries(records, conversationsByRecordId);
  downloadZipFile(`ZhihuFlow_Notes_${dateStr}.zip`, entries);
}
