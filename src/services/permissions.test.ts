import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  hasOriginPermission,
  hasWebReadingPermission,
  requestOriginPermission,
  requestWebReadingPermission,
  toOriginPattern,
} from './permissions';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('permissions', () => {
  it('把 HTTP/HTTPS 地址规范化为 origin 通配模式，拒绝非法或内置协议', () => {
    expect(toOriginPattern('https://api.relay.example.com/v1/chat/completions')).toBe(
      'https://api.relay.example.com/*'
    );
    expect(toOriginPattern('http://127.0.0.1:11434/v1')).toBe('http://127.0.0.1:11434/*');
    expect(toOriginPattern('chrome://extensions')).toBeNull();
    expect(toOriginPattern('not-a-url')).toBeNull();
  });

  it('查询与申请第三方域名权限', async () => {
    const contains = vi.fn(async () => false);
    const request = vi.fn(async () => true);
    vi.stubGlobal('chrome', { permissions: { contains, request } });

    expect(await hasOriginPermission('https://openrouter.ai/api/v1')).toBe(false);
    expect(contains).toHaveBeenCalledWith({ origins: ['https://openrouter.ai/*'] });

    expect(await requestOriginPermission('https://openrouter.ai/api/v1')).toBe(true);
    expect(request).toHaveBeenCalledWith({ origins: ['https://openrouter.ai/*'] });
  });

  it('查询与申请任意网页读取权限', async () => {
    const contains = vi.fn(async () => true);
    const request = vi.fn(async () => true);
    vi.stubGlobal('chrome', { permissions: { contains, request } });

    expect(await hasWebReadingPermission()).toBe(true);
    expect(contains).toHaveBeenCalledWith({ origins: ['http://*/*', 'https://*/*'] });

    expect(await requestWebReadingPermission()).toBe(true);
    expect(request).toHaveBeenCalledWith({ origins: ['http://*/*', 'https://*/*'] });
  });
});
