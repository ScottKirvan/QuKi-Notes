import * as path from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildContentSecurityPolicy, isPathInside, isTrustedIpcSender } from '../src/security.js';

describe('isPathInside', () => {
  const root = path.resolve('/srv/dist');

  it('accepts the root and files below it', () => {
    expect(isPathInside(root, root)).toBe(true);
    expect(isPathInside(root, path.join(root, 'index.html'))).toBe(true);
    expect(isPathInside(root, path.join(root, 'assets', 'a.js'))).toBe(true);
  });

  it('refuses a sibling folder that merely shares the name prefix', () => {
    expect(isPathInside(root, path.resolve('/srv/dist-secret/key'))).toBe(false);
    expect(isPathInside(root, `${root}-secret`)).toBe(false);
  });

  it('refuses a path that climbs out of the root', () => {
    expect(isPathInside(root, path.join(root, '..', 'other'))).toBe(false);
    expect(isPathInside(root, path.join(root, 'a', '..', '..', 'x'))).toBe(false);
  });

  it('refuses an unrelated absolute path', () => {
    expect(isPathInside(root, path.resolve('/etc/passwd'))).toBe(false);
  });
});

describe('buildContentSecurityPolicy', () => {
  const html = '<html><head><script src="/a.js"></script></head><body><script>apply();</script></body></html>';

  it('allows only own scripts plus a hash for each inline script', () => {
    const csp = buildContentSecurityPolicy(html);
    const scriptSrc = csp.split('; ').find((d) => d.startsWith('script-src'))!;
    expect(scriptSrc).toMatch(/^script-src 'self' 'sha256-[A-Za-z0-9+/=]+'$/);
    expect(scriptSrc).not.toContain('unsafe-inline');
    expect(scriptSrc).not.toContain('unsafe-eval');
  });

  it('hashes a script the same whether the page uses LF or CRLF line endings', () => {
    const lf = '<script>\n  a();\n  b();\n</script>';
    const crlf = '<script>\r\n  a();\r\n  b();\r\n</script>';
    expect(buildContentSecurityPolicy(crlf)).toBe(buildContentSecurityPolicy(lf));
  });

  it('adds no hash for external or empty scripts', () => {
    expect(buildContentSecurityPolicy('<script src="/a.js"></script><script></script>')).toContain("script-src 'self';");
  });

  it('locks down objects, base, framing and connections', () => {
    const csp = buildContentSecurityPolicy(html);
    for (const d of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "connect-src 'self'"]) {
      expect(csp).toContain(d);
    }
  });
});

describe('isTrustedIpcSender', () => {
  const ok = { senderUrl: 'http://127.0.0.1:5000/', ownOrigin: 'http://127.0.0.1:5000', fromMainWindow: true, fromMainFrame: true };

  it('accepts the main frame of the main window on the app origin', () => {
    expect(isTrustedIpcSender(ok)).toBe(true);
    expect(isTrustedIpcSender({ ...ok, senderUrl: 'http://127.0.0.1:5000/some/page?x=1' })).toBe(true);
  });

  it('refuses another origin, port, scheme or an unknown sender', () => {
    expect(isTrustedIpcSender({ ...ok, senderUrl: 'https://example.com/' })).toBe(false);
    expect(isTrustedIpcSender({ ...ok, senderUrl: 'http://127.0.0.1:5001/' })).toBe(false);
    expect(isTrustedIpcSender({ ...ok, senderUrl: 'file:///x.html' })).toBe(false);
    expect(isTrustedIpcSender({ ...ok, senderUrl: null })).toBe(false);
    expect(isTrustedIpcSender({ ...ok, senderUrl: 'garbage' })).toBe(false);
    expect(isTrustedIpcSender({ ...ok, ownOrigin: null })).toBe(false);
  });

  it('refuses another window or a subframe', () => {
    expect(isTrustedIpcSender({ ...ok, fromMainWindow: false })).toBe(false);
    expect(isTrustedIpcSender({ ...ok, fromMainFrame: false })).toBe(false);
  });
});
