import { fetchRecipePage, RecipePageError } from '../fetchRecipePage';
import * as recipeHtml from '../recipeHtml';

const MAX_BYTES = 3_000_000;

const RECIPE_HTML =
  '<html><script type="application/ld+json">' +
  JSON.stringify({
    '@type': 'Recipe',
    name: 'Pasta',
    recipeIngredient: ['200 g Nudeln'],
    recipeInstructions: 'Kochen.',
  }) +
  '</script></html>';

interface FakeOptions {
  status?: number;
  url?: string;
  contentType?: string | null;
  contentLength?: number;
  chunks?: Uint8Array[];
  text?: string;
  hangOnRead?: boolean;
}

function fakeResponse(options: FakeOptions = {}) {
  const { status = 200, url = 'https://example.com/r', contentType = 'text/html; charset=utf-8' } = options;
  const headers: Record<string, string> = {};
  if (contentType !== null) headers['content-type'] = contentType;
  if (options.contentLength !== undefined) headers['content-length'] = String(options.contentLength);

  const cancel = jest.fn().mockResolvedValue(undefined);
  const chunks = [...(options.chunks ?? [])];
  const read = jest.fn(() => {
    if (options.hangOnRead) return new Promise<never>(() => {});
    const next = chunks.shift();
    return Promise.resolve(next ? { done: false, value: next } : { done: true, value: undefined });
  });
  const response = {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    body: options.chunks || options.hangOnRead ? { getReader: () => ({ read, cancel }) } : undefined,
    text: jest.fn().mockResolvedValue(options.text ?? ''),
  };
  return { response, read, cancel };
}

const bytes = (text: string) => new TextEncoder().encode(text);

describe('fetchRecipePage', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  async function failure(promise: Promise<unknown>): Promise<RecipePageError> {
    try {
      await promise;
    } catch (err) {
      expect(err).toBeInstanceOf(RecipePageError);
      return err as RecipePageError;
    }
    throw new Error('expected a RecipePageError');
  }

  describe('the address', () => {
    it.each([
      ['ftp://example.com/r'],
      [''],
      ['   '],
      ['example.com/recipe'],
      ['localhost:3000/r'],
      ['javascript:alert(1)'],
      ['file:///etc/passwd'],
      ['https://exa mple.com/r'],
      ['not a url'],
    ])('rejects %j before any request', async (input) => {
      const err = await failure(fetchRecipePage(input));
      expect(err.code).toBe('bad-url');
      expect(err.message).toBe('Enter a full web address starting with http:// or https://.');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('trims the address and requests it with the page headers', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ chunks: [bytes(RECIPE_HTML)] }).response);
      await fetchRecipePage('  https://example.com/r  ');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://example.com/r');
      expect(init.headers.Accept).toBe('text/html');
      expect(init.headers['User-Agent']).toMatch(/^HealthTracker\//);
      expect(init.signal).toBeDefined();
    });

    it.each([
      ['http://example.com/soup', 'https://example.com/soup'],
      ['HTTP://example.com/soup?serves=4', 'https://example.com/soup?serves=4'],
    ])('requests %j over https', async (input, expected) => {
      fetchMock.mockResolvedValue(fakeResponse({ chunks: [bytes(RECIPE_HTML)] }).response);
      await fetchRecipePage(input);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe(expected);
    });

    it('does not send stored cookies or credentials', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ chunks: [bytes(RECIPE_HTML)] }).response);
      await fetchRecipePage('https://example.com/r');
      expect(fetchMock.mock.calls[0][1].credentials).toBe('omit');
    });

    it('rejects a redirect that ends on another scheme', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ url: 'ftp://example.com/r', chunks: [bytes(RECIPE_HTML)] }).response);
      const err = await failure(fetchRecipePage('https://example.com/r'));
      expect(err.code).toBe('bad-url');
    });
  });

  describe('the response', () => {
    it('returns the draft of a page with a recipe', async () => {
      const { response } = fakeResponse({ chunks: [bytes(RECIPE_HTML.slice(0, 40)), bytes(RECIPE_HTML.slice(40))] });
      fetchMock.mockResolvedValue(response);
      const draft = await fetchRecipePage('https://example.com/r');
      expect(draft.title).toBe('Pasta');
      expect(draft.ingredients).toEqual([{ name: 'Nudeln', quantity: 200, unit: 'g' }]);
    });

    it('keeps a multi-byte character split across two chunks', async () => {
      const html = RECIPE_HTML.replace('Pasta', 'Käse');
      const all = bytes(html);
      const cut = all.indexOf(0xc3) + 1;
      fetchMock.mockResolvedValue(fakeResponse({ chunks: [all.slice(0, cut), all.slice(cut)] }).response);
      expect((await fetchRecipePage('https://example.com/r')).title).toBe('Käse');
    });

    it('reads text() when the response has no body stream', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ text: RECIPE_HTML }).response);
      expect((await fetchRecipePage('https://example.com/r')).title).toBe('Pasta');
    });

    it('rejects text() longer than the limit when there is no body stream', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ text: 'a'.repeat(MAX_BYTES + 1) }).response);
      expect((await failure(fetchRecipePage('https://example.com/r'))).code).toBe('too-large');
    });

    it('reports the real status for a non-2xx response', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ status: 404, chunks: [bytes(RECIPE_HTML)] }).response);
      const err = await failure(fetchRecipePage('https://example.com/r'));
      expect(err.code).toBe('http');
      expect(err.message).toBe('The page returned an error (HTTP 404).');
    });

    it.each([['text/plain'], ['application/json'], [null]])('rejects content type %j', async (contentType) => {
      fetchMock.mockResolvedValue(fakeResponse({ contentType, chunks: [bytes(RECIPE_HTML)] }).response);
      const err = await failure(fetchRecipePage('https://example.com/r'));
      expect(err.code).toBe('not-html');
      expect(err.message).toBe("That address isn't a web page.");
    });

    it('accepts application/xhtml+xml', async () => {
      fetchMock.mockResolvedValue(
        fakeResponse({ contentType: 'application/xhtml+xml', chunks: [bytes(RECIPE_HTML)] }).response,
      );
      expect((await fetchRecipePage('https://example.com/r')).title).toBe('Pasta');
    });

    it('rejects a 4 MB Content-Length without reading the body', async () => {
      const { response, read } = fakeResponse({ contentLength: 4_000_000, chunks: [bytes(RECIPE_HTML)] });
      fetchMock.mockResolvedValue(response);
      const err = await failure(fetchRecipePage('https://example.com/r'));
      expect(err.code).toBe('too-large');
      expect(err.message).toBe('That page is too large to import.');
      expect(read).not.toHaveBeenCalled();
    });

    it('stops and cancels the reader once a streamed body passes the limit', async () => {
      const chunk = new Uint8Array(1_000_000).fill(97);
      const { response, read, cancel } = fakeResponse({ chunks: [chunk, chunk, chunk, chunk, chunk] });
      fetchMock.mockResolvedValue(response);
      const err = await failure(fetchRecipePage('https://example.com/r'));
      expect(err.code).toBe('too-large');
      expect(cancel).toHaveBeenCalled();
      expect(read.mock.calls.length).toBeLessThanOrEqual(4);
    });

    it('reports no-recipe for a page without recipe data', async () => {
      fetchMock.mockResolvedValue(fakeResponse({ chunks: [bytes('<html><body>news</body></html>')] }).response);
      const err = await failure(fetchRecipePage('https://example.com/r'));
      expect(err.code).toBe('no-recipe');
      expect(err.message).toBe('This page has no recipe data the app can read.');
    });
  });

  describe('failures on the way', () => {
    it('maps a thrown fetch error to network without retrying', async () => {
      fetchMock.mockRejectedValue(new TypeError('Network request failed'));
      const err = await failure(fetchRecipePage('https://example.com/r'));
      expect(err.code).toBe('network');
      expect(err.message).toBe("Couldn't reach that page. Check the address and your connection.");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('times out after 15 seconds while waiting for the response', async () => {
      jest.useFakeTimers();
      let signal: AbortSignal | undefined;
      fetchMock.mockImplementation((_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        });
      });
      const pending = failure(fetchRecipePage('https://example.com/r'));
      await jest.advanceTimersByTimeAsync(14_999);
      expect(signal?.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      const err = await pending;
      expect(err.code).toBe('timeout');
      expect(err.message).toBe('The page took too long to respond.');
      expect(signal?.aborted).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('times out while the body never arrives', async () => {
      jest.useFakeTimers();
      const { response, cancel } = fakeResponse({ hangOnRead: true });
      fetchMock.mockResolvedValue(response);
      const pending = failure(fetchRecipePage('https://example.com/r'));
      await jest.advanceTimersByTimeAsync(15_000);
      expect((await pending).code).toBe('timeout');
      expect(cancel).toHaveBeenCalled();
    });

    it('aborts on the caller signal with a single request', async () => {
      let signal: AbortSignal | undefined;
      fetchMock.mockImplementation((_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
        });
      });
      const controller = new AbortController();
      const pending = failure(fetchRecipePage('https://example.com/r', controller.signal));
      await Promise.resolve();
      controller.abort();
      const err = await pending;
      expect(err.code).toBe('aborted');
      expect(signal?.aborted).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not request anything for an already-aborted signal', async () => {
      const controller = new AbortController();
      controller.abort();
      const err = await failure(fetchRecipePage('https://example.com/r', controller.signal));
      expect(err.code).toBe('aborted');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('aborts while the body is being read', async () => {
      const { response, cancel } = fakeResponse({ hangOnRead: true });
      fetchMock.mockResolvedValue(response);
      const controller = new AbortController();
      const pending = failure(fetchRecipePage('https://example.com/r', controller.signal));
      await new Promise((resolve) => setImmediate(resolve));
      controller.abort();
      expect((await pending).code).toBe('aborted');
      expect(cancel).toHaveBeenCalled();
    });
  });

  describe('the page charset', () => {
    const RealTextDecoder = global.TextDecoder;

    // the app's engine is only relied on for UTF-8
    beforeEach(() => {
      global.TextDecoder = class extends RealTextDecoder {
        constructor(label = 'utf-8', options?: ConstructorParameters<typeof RealTextDecoder>[1]) {
          if (label.toLowerCase() !== 'utf-8') throw new RangeError(label);
          super(label, options);
        }
      };
    });

    afterEach(() => {
      global.TextDecoder = RealTextDecoder;
    });

    const page = (head: string, name = 'Käse') =>
      '<html><head>' +
      head +
      '<script type="application/ld+json">' +
      JSON.stringify({
        '@type': 'Recipe',
        name,
        recipeIngredient: ['1 Päckchen Vanillezucker'],
        recipeInstructions: 'Backen.',
      }) +
      '</script></head></html>';
    const latin1 = (text: string) => Buffer.from(text, 'latin1');

    function load(body: Uint8Array, contentType = 'text/html') {
      const cut = Math.floor(body.length / 2);
      const chunks = [body.subarray(0, cut), body.subarray(cut)];
      fetchMock.mockResolvedValue(fakeResponse({ contentType, chunks }).response);
      return fetchRecipePage('https://example.com/r');
    }

    async function expectIntact(head: string, contentType?: string) {
      const draft = await load(latin1(page(head)), contentType);
      expect(draft.title).toBe('Käse');
      expect(draft.ingredients).toEqual([{ name: 'Vanillezucker', quantity: 1, unit: 'whole' }]);
    }

    it.each([
      ['ISO-8859-1'],
      ['iso_8859-1'],
      ['Latin1'],
      ['"windows-1252"'],
      ["'iso-8859-1'"],
    ])('decodes a page whose header says charset=%s', async (label) => {
      await expectIntact('', `text/html; charset=${label}`);
    });

    it.each([
      ['<meta charset="ISO-8859-1">'],
      ['<meta charset=windows-1252 />'],
      ['<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=iso-8859-1">'],
      ["<meta content='text/html;charset=latin1' http-equiv='content-type'>"],
    ])('takes the charset from %s', async (meta) => {
      await expectIntact(meta);
    });

    it.each([['utf-8'], ['UTF8']])('lets the header charset=%s beat a meta tag', async (label) => {
      const body = bytes(page('<meta charset="iso-8859-1">'));
      expect((await load(body, `text/html; charset=${label}`)).title).toBe('Käse');
    });

    it('lets a latin-1 header beat a meta tag saying UTF-8', async () => {
      await expectIntact('<meta charset="utf-8">', 'text/html; charset=iso-8859-1');
    });

    it('maps the windows-1252 bytes between 0x80 and 0x9F', async () => {
      // the recipe parser drops control characters, so look at the HTML it is given
      const parse = jest.spyOn(recipeHtml, 'parseRecipeHtml');
      const body = latin1(page('<!--\x80\x81\x8d\x8f\x90\x9d\x9f-->', '\x93Käse\x94 \x80'));
      const draft = await load(body, 'text/html; charset=windows-1252');
      expect(draft.title).toBe('\u201cKäse\u201d \u20ac');
      expect(parse.mock.calls[0][0]).toContain('<!--\u20ac\x81\x8d\x8f\x90\x9d\u0178-->');
      parse.mockRestore();
    });

    it.each([
      ['', 'text/html; charset=shift_jis'],
      ['<meta charset="shift_jis">', 'text/html'],
      ['<meta charset="iso-8859-1">', 'text/html; charset=x-unknown'],
      ['', 'text/html'],
    ])('decodes as UTF-8 with head %j and %s', async (head, contentType) => {
      expect((await load(bytes(page(head)), contentType)).title).toBe('Käse');
    });

    it.each([
      ['<!-- <meta charset="iso-8859-1"> --><meta charset="utf-8">'],
      ['<!-- <meta charset="iso-8859-1"> -->'],
      ['<!-- <meta charset="iso-8859-1">'],
    ])('reads no meta tag inside a comment: %s', async (head) => {
      // closes an unclosed comment past the first 1024 bytes
      const tail = `<!--${' '.repeat(1100)}-->`;
      expect((await load(bytes(page(head + tail)), 'text/html')).title).toBe('Käse');
    });

    it.each([
      ['<!-- <meta charset="utf-8"> --><meta charset="iso-8859-1">'],
      ['<!--><meta charset="iso-8859-1">'],
    ])('reads the meta tag after a closed comment: %s', async (head) => {
      await expectIntact(head);
    });

    it.each([['text/html'], ['text/html; charset=iso-8859-1']])(
      'lets a UTF-8 byte order mark win with %s',
      async (contentType) => {
        const body = bytes('\ufeff' + page('<meta charset="iso-8859-1">'));
        expect((await load(body, contentType)).title).toBe('Käse');
      },
    );

    it.each([
      ['<meta name="description" content="Fix for charset=latin1 bugs">'],
      ['<meta content="a > b, charset=latin1">'],
      ['<meta data-charset="latin1">'],
      ['<meta http-equiv="refresh" content="0; charset=latin1">'],
    ])('takes no charset from %s', async (meta) => {
      expect((await load(bytes(page(meta)), 'text/html')).title).toBe('Käse');
    });

    it('reads the first of a doubled header charset', async () => {
      const header = 'text/html; charset=iso-8859-1, text/html; charset=iso-8859-1';
      await expectIntact('', header);
    });

    it('ignores a meta tag beyond the first 1024 bytes', async () => {
      const head = `<!--${' '.repeat(1100)}--><meta charset="iso-8859-1">`;
      expect((await load(bytes(page(head)), 'text/html')).title).toBe('Käse');
    });

    it('decodes a latin-1 page near the size limit', async () => {
      await expectIntact(`<!--${'ä'.repeat(MAX_BYTES - 1000)}-->`, 'text/html; charset=iso-8859-1');
    });
  });
});
