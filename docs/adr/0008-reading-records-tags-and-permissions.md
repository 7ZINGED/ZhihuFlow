# ADR-0008：摘读记录、结构化标签与按需域名权限架构

- **状态**：已接受
- **日期**：2026-12-11
- **相关规格**：[moondigest-parity spec](../../.scratch/moondigest-parity/spec.md)

## 背景

ZhihuFlow 原先只有全屏分拣台与扁平字符串标签，缺少单篇阅读/追问侧边栏、跨页面摘读记录中心、原站页面标记注入、创作者关注整理以及自定义域名按需授权机制。

## 决策

1. **IndexedDB v3 扩展表结构**：保留原有 `collections` 与 `articles` 表并升级至 v3，新增 `tags`（结构化标签定义，含作用域、色板、AI 规则说明）、`readingRecords`（知乎与网页统一摘读记录与星标）、`conversations`（多轮 AI 对话与 500 条非星标上限）、`followees` / `followGroups`（关注创作者与本地分组）、`readingQueue`（跨收藏夹待读清单）。
2. **后台跨上下文通信桥梁**：因浏览器页面内容脚本（`zhihu.com` 域）无法直接读取扩展源（`chrome-extension://`）的 IndexedDB，`entrypoints/background.ts` 承担扩展本地库与原站内容脚本之间的数据查询与快捷写入代理。
3. **人工「已保留」与 AI 评级解耦**：新增 `userKept` 标记表示用户的最终保留决策，与 `aiTriageRating`（AI 建议）分离；`userKept` 内容默认跳过批量细读与 AI 清理动作。
4. **按需域名授权**：`wxt.config.ts` 声明 `optional_host_permissions`（`http://*/*`, `https://*/*`），第三方 AI 中转站及任意网页正文提取在用户点击时动态申请权限，未授权前明确提示，不静默越权请求。
5. **AI 调用继续唯一收口在 `src/services/ai.ts`**：流式对话、Thinking 参数与联网核实能力均通过 `ai.ts` 与 `aiPrompts.ts` 发出，保持既有三阶段提示词快照不变。

## 后果

- 存量用户从 v2 升级到 v3 时平滑迁移，现有文章与 AI 产物无损保留。
- 知乎原站标记通过 background RPC 异步水合，不阻塞知乎页面首屏渲染。
- 非星标 AI 对话达 500 条上限时自动清理最旧非星标记录，星标记录及其对话永久豁免。
