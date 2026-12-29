import { expo } from '../../app.json';
import { parseRecipeHtml, RecipeDraft } from './recipeHtml';

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 3_000_000;

const PAGE_HEADERS = {
  Accept: 'text/html',
  'User-Agent': `HealthTracker/${expo.version} (https://github.com/NevinJulian/healthtracker)`,
};

export type RecipePageErrorCode =
  | 'bad-url'
  | 'timeout'
  | 'network'
  | 'http'
  | 'not-html'
  | 'too-large'
  | 'no-recipe'
  | 'aborted';

function messageFor(code: RecipePageErrorCode, status?: number): string {
  switch (code) {
    case 'bad-url':
      return 'Enter a full web address starting with http:// or https://.';
    case 'timeout':
      return 'The page took too long to respond.';
    case 'network':
      return "Couldn't reach that page. Check the address and your connection.";
    case 'http':
      return `The page returned an error (HTTP ${status ?? 0}).`;
    case 'not-html':
      return "That address isn't a web page.";
    case 'too-large':
      return 'That page is too large to import.';
    case 'no-recipe':
      return 'This page has no recipe data the app can read.';
    case 'aborted':
      return 'Request aborted';
  }
}

export class RecipePageError extends Error {
  readonly code: RecipePageErrorCode;
  readonly status?: number;

  constructor(code: RecipePageErrorCode, status?: number) {
    super(messageFor(code, status));
    this.name = 'RecipePageError';
    this.code = code;
    this.status = status;
  }
}

function checkScheme(raw: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (trimmed === '' || /\s/.test(trimmed)) throw new RecipePageError('bad-url');
  let protocol: string;
  try {
    protocol = new URL(trimmed).protocol;
  } catch {
    throw new RecipePageError('bad-url');
  }
  if (protocol !== 'http:' && protocol !== 'https:') throw new RecipePageError('bad-url');
  return trimmed;
}

function overHttps(url: string): string {
  return url.replace(/^http:/i, 'https:');
}

const LATIN_LABELS = ['iso-8859-1', 'latin1', 'iso_8859-1', 'windows-1252'];

// the windows-1252 characters for the bytes 0x80 to 0x9F
const C1 =
  '\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f' +
  '\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178';

// the app's TextDecoder is only relied on for UTF-8
function decodeWindows1252(bytes: Uint8Array): string {
  const parts: string[] = [];
  // in blocks, because one call cannot take millions of arguments
  for (let i = 0; i < bytes.length; i += 8192) {
    const codes = Array.from(bytes.subarray(i, i + 8192), (b) =>
      b >= 0x80 && b <= 0x9f ? C1.charCodeAt(b - 0x80) : b,
    );
    parts.push(String.fromCharCode(...codes));
  }
  return parts.join('');
}

// comments are matched too, so that a tag inside one is skipped
const COMMENT_OR_META = /<!(?=--)[\s\S]*?(?:-->|$)|<meta[\s/](?:[^>"']|"[^"]*"|'[^']*')*>/gi;
const ATTRIBUTE = /([^\s"'=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
const CHARSET = /charset\s*=\s*["']?([^"'\s;,]+)/i;

function metaCharset(head: string): string | undefined {
  for (const tag of head.match(COMMENT_OR_META) ?? []) {
    if (tag.startsWith('<!')) continue;
    const attributes = new Map<string, string>();
    for (const [, name, double, single, bare] of tag.slice(5).replace(/\/?>$/, '').matchAll(ATTRIBUTE)) {
      attributes.set(name.toLowerCase(), (double ?? single ?? bare ?? '').trim());
    }
    const declared =
      attributes.get('http-equiv')?.toLowerCase() === 'content-type'
        ? CHARSET.exec(attributes.get('content') ?? '')?.[1]
        : undefined;
    const charset = attributes.get('charset') ?? declared;
    if (charset) return charset;
  }
  return undefined;
}

function decodePage(bytes: Uint8Array, contentType: string): string {
  const utf8Bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const charset = utf8Bom
    ? 'utf-8'
    : CHARSET.exec(contentType)?.[1] ?? metaCharset(decodeWindows1252(bytes.subarray(0, 1024)));
  return LATIN_LABELS.includes(charset?.toLowerCase() ?? '')
    ? decodeWindows1252(bytes)
    : new TextDecoder('utf-8').decode(bytes);
}

async function readBody(res: Response, contentType: string, aborted: Promise<never>): Promise<string> {
  if (!res.body) {
    const text = await Promise.race([res.text(), aborted]);
    if (text.length > MAX_BYTES) throw new RecipePageError('too-large');
    return text;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted]);
      if (done) {
        finished = true;
        break;
      }
      total += value.byteLength;
      if (total > MAX_BYTES) throw new RecipePageError('too-large');
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return decodePage(bytes, contentType);
  } finally {
    if (!finished) {
      try {
        void Promise.resolve(reader.cancel()).catch(() => undefined);
      } catch {
        // the stream is already unusable
      }
    }
  }
}

export async function fetchRecipePage(rawUrl: string, signal?: AbortSignal): Promise<RecipeDraft> {
  const url = overHttps(checkScheme(rawUrl));
  if (signal?.aborted) throw new RecipePageError('aborted');

  const controller = new AbortController();
  let reason: 'timeout' | 'external' | null = null;
  const onExternalAbort = () => {
    if (reason === null) reason = 'external';
    controller.abort();
  };
  signal?.addEventListener('abort', onExternalAbort);
  const timer = setTimeout(() => {
    if (reason === null) reason = 'timeout';
    controller.abort();
  }, TIMEOUT_MS);

  const aborted = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  aborted.catch(() => undefined);

  try {
    const res = await Promise.race([
      fetch(url, { signal: controller.signal, headers: PAGE_HEADERS, credentials: 'omit' }),
      aborted,
    ]);
    if (res.url) checkScheme(res.url);
    if (!res.ok) throw new RecipePageError('http', res.status);
    const contentType = res.headers.get('content-type');
    if (!contentType || !contentType.toLowerCase().includes('html')) {
      throw new RecipePageError('not-html');
    }
    const length = Number(res.headers.get('content-length'));
    if (Number.isFinite(length) && length > MAX_BYTES) throw new RecipePageError('too-large');

    const html = await readBody(res, contentType, aborted);
    const parsed = parseRecipeHtml(html);
    if (!parsed.ok) throw new RecipePageError('no-recipe');
    return parsed.draft;
  } catch (err) {
    if (reason === 'external') throw new RecipePageError('aborted');
    if (reason === 'timeout') throw new RecipePageError('timeout');
    if (err instanceof RecipePageError) throw err;
    throw new RecipePageError('network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
    controller.abort();
  }
}
