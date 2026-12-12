const OPENABLE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** The normalised URL when it may be handed to the OS, otherwise null. Only http, https and mailto are opened outside the app. */
export function openableExternalUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  return OPENABLE_PROTOCOLS.has(parsed.protocol.toLowerCase()) ? parsed.href : null;
}
