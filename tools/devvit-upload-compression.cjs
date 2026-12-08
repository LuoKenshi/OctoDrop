const { gzipSync } = require('node:zlib');
const originalFetch = globalThis.fetch;
globalThis.fetch = async function(input, init) {
  const url = typeof input === 'string' ? input : input.url ?? String(input);
  if (url === 'https://developers.reddit.com/api/appVersion/devvit.dev_portal.AppVersion/Create' &&
      init?.method === 'POST' && typeof init.body === 'string') {
    const headers = new Headers(init.headers);
    if (!headers.has('content-encoding')) {
      const body = gzipSync(Buffer.from(init.body));
      console.log('[upload] gzip', Buffer.byteLength(init.body), '->', body.length, 'bytes');
      headers.set('content-encoding', 'gzip');
      headers.delete('content-length');
      return originalFetch(input, { ...init, headers, body });
    }
  }
  return originalFetch(input, init);
};
