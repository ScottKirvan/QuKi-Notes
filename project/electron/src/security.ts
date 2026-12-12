import { createHash } from 'node:crypto';
import * as path from 'node:path';

/** True when `target` is `root` itself or lies inside it (a path-separator-aware check, so `/dist-x` is not inside `/dist`). */
export function isPathInside(root: string, target: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

const INLINE_SCRIPT = /<script(?![^>]*\bsrc\s*=)([^>]*)>([\s\S]*?)<\/script>/gi;

/** `'sha256-...'` sources for each inline script in the page, so inline scripts need no blanket allowance. */
function inlineScriptHashes(indexHtml: string): string[] {
  const hashes: string[] = [];
  for (const match of indexHtml.matchAll(INLINE_SCRIPT)) {
    // The HTML parser turns CR and CRLF into LF before a script is hashed.
    const body = (match[2] ?? '').replace(/\r\n?/g, '\n');
    if (body.trim() === '') continue;
    hashes.push(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  }
  return hashes;
}

/**
 * The Content-Security-Policy the local renderer server sends. Images may
 * come from the app, data:, blob: and any https page a user links to;
 * styles allow inline because CodeMirror writes style attributes.
 */
export function buildContentSecurityPolicy(indexHtml: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' ${inlineScriptHashes(indexHtml).join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export interface IpcSenderFacts {
  /** URL of the frame that sent the message, or null when Electron could not say. */
  senderUrl: string | null;
  /** The origin of the page the app itself loaded. */
  ownOrigin: string | null;
  /** The sender is the main window's web contents. */
  fromMainWindow: boolean;
  /** The sender is that window's top-level frame. */
  fromMainFrame: boolean;
}

export function isTrustedIpcSender(facts: IpcSenderFacts): boolean {
  if (facts.senderUrl === null || facts.ownOrigin === null) return false;
  if (!facts.fromMainWindow || !facts.fromMainFrame) return false;
  try {
    return new URL(facts.senderUrl).origin === facts.ownOrigin;
  } catch {
    return false;
  }
}
