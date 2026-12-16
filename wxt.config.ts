import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: '知流 · ZhihuFlow (知乎摘读与分拣台)',
    description: '用 AI 读完并分拣知乎收藏夹、关注与网页摘读：AI 侧边栏问答、卡片流速览、原站标记、批量整理、Markdown & Obsidian 导出',
    version: '1.1.0',
    permissions: [
      'storage',
      'unlimitedStorage',
      'sidePanel',
      'activeTab',
      'tabs',
      'scripting',
      'cookies',
    ],
    host_permissions: [
      '*://*.zhihu.com/*',
      'https://api.deepseek.com/*',
      'https://api.openai.com/*',
      'http://localhost/*',
      'https://localhost/*',
      'http://127.0.0.1/*',
      'https://127.0.0.1/*',
      'https://open.bigmodel.cn/*',
      'https://generativelanguage.googleapis.com/*',
      'https://api.moonshot.cn/*',
    ],
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    side_panel: {
      default_path: 'sidepanel.html',
    },
    action: {
      default_title: '知流 · ZhihuFlow',
    },
  },
});
