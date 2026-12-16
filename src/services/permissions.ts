/**
 * Chrome 动态主机权限管理（ADR-0008）：
 * - 对接 optional_host_permissions，支持第三方 AI 中转域名与任意网页正文的按需授权；
 * - 测试环境缺少 chrome.permissions 时安全降级。
 */

export const ALL_WEB_ORIGINS = ['http://*/*', 'https://*/*'] as const;

export function toOriginPattern(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return `${parsed.origin}/*`;
  } catch {
    return null;
  }
}

export function isBuiltinLocalOrigin(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

export async function hasOriginPermission(url: string): Promise<boolean> {
  const pattern = toOriginPattern(url);
  if (!pattern) return false;
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) {
    return true;
  }
  try {
    return await chrome.permissions.contains({ origins: [pattern] });
  } catch {
    return false;
  }
}

export async function requestOriginPermission(url: string): Promise<boolean> {
  const pattern = toOriginPattern(url);
  if (!pattern) return false;
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    return true;
  }
  try {
    return await chrome.permissions.request({ origins: [pattern] });
  } catch {
    return false;
  }
}

export async function hasWebReadingPermission(): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.permissions?.contains) {
    return true;
  }
  try {
    return await chrome.permissions.contains({ origins: [...ALL_WEB_ORIGINS] });
  } catch {
    return false;
  }
}

export async function requestWebReadingPermission(): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
    return true;
  }
  try {
    return await chrome.permissions.request({ origins: [...ALL_WEB_ORIGINS] });
  } catch {
    return false;
  }
}
