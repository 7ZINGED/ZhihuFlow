import { db, type TagDefinition } from '../db';

/**
 * 11 色高对比度标签色板（避开功能语义色）。
 */
export const TAG_COLORS: readonly string[] = [
  '#2563EB', // 蓝
  '#7C3AED', // 紫
  '#DB2777', // 玫红
  '#0D9488', // 青绿
  '#D97706', // 琥珀
  '#4F46E5', // 靛蓝
  '#059669', // 翠绿
  '#EA580C', // 橙
  '#0284C7', // 天蓝
  '#9333EA', // 紫罗兰
  '#7A9C1C', // 橄榄绿
];

export const MAX_TAG_NAME_LENGTH = 15;
export const MAX_TAG_RULE_LENGTH = 80;

export function collectionTagScope(collectionId: string): string {
  return collectionId === 'all' ? 'global' : `collection:${collectionId}`;
}

export function normalizeTagName(raw: string): string {
  return raw.trim().replace(/^#+/, '').slice(0, MAX_TAG_NAME_LENGTH);
}

export function pickNextTagColor(existing: readonly Pick<TagDefinition, 'color'>[]): string {
  const used = new Set(existing.map((t) => t.color.toUpperCase()));
  for (const color of TAG_COLORS) {
    if (!used.has(color.toUpperCase())) return color;
  }
  return TAG_COLORS[existing.length % TAG_COLORS.length] ?? '#2563EB';
}

export function buildTagId(scope: string, name: string): string {
  return `${scope}::${name}`;
}

export async function listTagsByScope(scope: string): Promise<TagDefinition[]> {
  return db.tags.where('scope').equals(scope).sortBy('updatedAt');
}

export async function upsertTagDefinition(params: {
  scope: string;
  name: string;
  color?: string;
  description?: string;
}): Promise<TagDefinition> {
  const cleanName = normalizeTagName(params.name);
  if (!cleanName) throw new Error('标签名称不能为空');
  const existingAll = await listTagsByScope(params.scope);
  const existing = existingAll.find((t) => t.name === cleanName);
  const def: TagDefinition = {
    id: existing?.id ?? buildTagId(params.scope, cleanName),
    scope: params.scope,
    name: cleanName,
    color: params.color ?? existing?.color ?? pickNextTagColor(existingAll),
    description:
      params.description !== undefined
        ? params.description.trim().slice(0, MAX_TAG_RULE_LENGTH)
        : existing?.description,
    updatedAt: Date.now(),
  };
  await db.tags.put(def);
  return def;
}

export async function renameTagDefinition(params: {
  scope: string;
  oldName: string;
  newName: string;
}): Promise<void> {
  const oldClean = normalizeTagName(params.oldName);
  const newClean = normalizeTagName(params.newName);
  if (!oldClean || !newClean || oldClean === newClean) return;

  const oldId = buildTagId(params.scope, oldClean);
  const newId = buildTagId(params.scope, newClean);
  const oldDef = await db.tags.get(oldId);
  const existingNew = await db.tags.get(newId);

  if (oldDef) {
    await db.tags.delete(oldId);
    if (!existingNew) {
      await db.tags.put({ ...oldDef, id: newId, name: newClean, updatedAt: Date.now() });
    }
  }

  const replaceInList = (tags?: string[]) => {
    if (!tags || !tags.includes(oldClean)) return null;
    return Array.from(new Set(tags.map((t) => (t === oldClean ? newClean : t))));
  };

  if (params.scope.startsWith('collection:') || params.scope === 'global') {
    const colId = params.scope.startsWith('collection:')
      ? params.scope.slice('collection:'.length)
      : null;
    const rows = colId
      ? await db.articles.where('collectionId').equals(colId).toArray()
      : await db.articles.toArray();
    for (const row of rows) {
      const nextTags = replaceInList(row.tags);
      if (nextTags) await db.articles.update(row.id, { tags: nextTags });
    }
  } else if (params.scope === 'history') {
    const records = await db.readingRecords.toArray();
    for (const rec of records) {
      const nextTags = replaceInList(rec.tags);
      if (nextTags) await db.readingRecords.update(rec.id, { tags: nextTags });
    }
  } else if (params.scope === 'follows') {
    const followees = await db.followees.toArray();
    for (const f of followees) {
      const nextTags = replaceInList(f.tags);
      if (nextTags) await db.followees.update(f.id, { tags: nextTags });
    }
  }
}

export async function deleteTagDefinition(scope: string, name: string): Promise<void> {
  const clean = normalizeTagName(name);
  if (!clean) return;
  await db.tags.delete(buildTagId(scope, clean));

  const stripTag = (tags?: string[]) => (tags?.includes(clean) ? tags.filter((t) => t !== clean) : null);

  if (scope.startsWith('collection:') || scope === 'global') {
    const colId = scope.startsWith('collection:') ? scope.slice('collection:'.length) : null;
    const rows = colId
      ? await db.articles.where('collectionId').equals(colId).toArray()
      : await db.articles.toArray();
    for (const row of rows) {
      const next = stripTag(row.tags);
      if (next) await db.articles.update(row.id, { tags: next });
    }
  } else if (scope === 'history') {
    const records = await db.readingRecords.toArray();
    for (const rec of records) {
      const next = stripTag(rec.tags);
      if (next) await db.readingRecords.update(rec.id, { tags: next });
    }
  } else if (scope === 'follows') {
    const followees = await db.followees.toArray();
    for (const f of followees) {
      const next = stripTag(f.tags);
      if (next) await db.followees.update(f.id, { tags: next });
    }
  }
}
