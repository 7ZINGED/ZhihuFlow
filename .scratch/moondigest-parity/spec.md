# 补充功能对齐规格（MoonDigest Parity: 1, 2, 4, 5, 6, 8）

## Scope

在 `feat/ai-profiles-connectivity` 合并至 `main` 的基础上，补齐与 MoonDigest 相比缺失的 6 大功能板块（不包含第 3 项 MCP/Agent 桥接 与第 7 项 Obsidian Local REST API 改造）：

1. **AI 侧边栏对话、Popup 速览、任意网页摘读与页内专注阅读**（#1）
   - `entrypoints/sidepanel/` 升级为交互式 AI 侧边栏：自动感知当前标签页（知乎内容或任意授权网页）、流式总结与多轮追问、快捷追问管理（≤12 条，知乎/网页双套提示词）、内嵌个人备注、历史对话切换、LaTeX/Markdown 渲染、对话导出。
   - `entrypoints/popup/` 新增 Popup 速览面板：展示当前页面信息、一键「✦ AI 总结」、专注阅读、Markdown 复制/下载、快捷进入分拣台/摘读记录/设置。
   - `src/services/pageExtract.ts` 支持本地提取任意网页正文与元数据；`entrypoints/content.ts` 增加知乎页内「✦ AI 总结」悬浮入口与专注阅读覆盖层。
2. **「摘读记录」中心与永久星标保护**（#2）
   - `entrypoints/records/` 独立摘读记录页：汇总所有知乎与网页的 AI 对话、AI 总结、分拣状态与个人备注。
   - ★ 星标永久保护：星标记录与对话不受 500 条非星标上限清理影响，导出含 `starred: true`。
   - 独立标签体系 + `✦ AI 打标签` + 多选打包 `.zip` 批量导出（`src/services/zipExport.ts`）。
3. **知乎原站页面原生标记注入**（#4）
   - `entrypoints/content.ts` + `entrypoints/background.ts` + `src/services/siteBadges.ts`：在知乎首页/搜索、收藏夹、问答、专栏、个人主页注入 AI 判断、一句话总结、文章标签、作者标签（含原站快捷打标）与阅读进度；设置页提供按页面维度的精细矩阵开关。
4. **分拣台交互深度增强**（#5）
   - 远程收藏夹 CRUD（新建/改名/删除/私密）；勾选参与分拣的收藏夹；按收藏夹配置独立「判断标准」、指定 AI 配置档案、开启思考与联网核实。
   - 标签体系升级（11 色标签色板 + ≤80 字 AI 标签说明 + 标签管理弹窗 + 三列键盘快速打标面板 + `✦ AI 打标签` 预览确认与撤销）。
   - 分拣台内置右侧阅读预览框（正文 + 热评 + 备注 + 标签）、个人备注（`userNote`）、跨收藏夹「待读清单」（`E`）、人工「已保留 (`userKept`)」锁定态、「已出分拣范围」分类溯源、流程页签、多维排序、全局键盘快捷键（`J/K/X/S/D/T/I/E/Q/O///U/?`）及持久撤销日志、批量导出（摘要合集 / `.zip` / `.csv`）。
5. **「关注的人 / 创作者」维度整理**（#6）
   - 分拣台顶栏切换「收藏夹 | 关注」，支持同步关注答主与最近动态、活跃/慢更/断更/已注销/未发文检测、作者标签与 AI 打标、本地分组管理（含特别关注）、批量取关/回关与撤销。
6. **AI 平台权限、能力开关、限流治理与存储透明化**（#8）
   - `optional_host_permissions` 按需域名授权（新 AI 中转域名与网页正文读取均按需授权）；平台能力识别（Thinking / 联网核实）、请求间隔与输出上限控制、429/风控倒计时退避重试；设置页新增「数据与存储」容量与预算监控面板。

## Out of Scope

- 本地 MCP Server / Agent WebSocket 桥接（第 3 项）
- Obsidian Local REST API 插件直写协议（第 7 项，仍保留现有 `obsidian://` 导出路径）
