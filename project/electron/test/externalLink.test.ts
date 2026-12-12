import { describe, expect, it } from 'vitest';

import { openableExternalUrl } from '../src/externalLink.js';

describe('openableExternalUrl', () => {
  it.each([
    ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
    ['http://example.com/', 'http://example.com/'],
    ['mailto:someone@example.com', 'mailto:someone@example.com'],
    ['HTTPS://Example.com/', 'https://example.com/'],
    ['MailTo:a@b.c', 'mailto:a@b.c'],
    ['  https://example.com/  ', 'https://example.com/'],
  ])('opens %s', (input, expected) => {
    expect(openableExternalUrl(input)).toBe(expected);
  });

  it.each([
    'file:///C:/Windows/System32/calc.exe',
    'file://server/share/a.exe',
    'smb://server/share',
    '\\\\server\\share\\a.exe',
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'java\nscript:alert(1)',
    'java\tscript:alert(1)',
    '\nfile:///etc/passwd',
    'data:text/html,hi',
    'vbscript:x',
    'ms-msdt:/id',
    'custom-app://open?x=1',
    'ftp://example.com/',
    'about:blank',
    'blob:https://example.com/id',
    'not a url',
    '',
    '//example.com/',
    '/relative/path',
  ])('refuses %j', (input) => {
    expect(openableExternalUrl(input)).toBeNull();
  });
});
