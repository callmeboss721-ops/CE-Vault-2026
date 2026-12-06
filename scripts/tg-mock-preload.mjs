// Preload hook used ONLY by scripts/test-all-replies.mjs when CE_MOCK_TG_ORIGIN is set.
// Redirects https://api.telegram.org/* to the local strict Mock Telegram Bot API validator.
const mockOrigin = process.env.CE_MOCK_TG_ORIGIN;
if (mockOrigin && typeof globalThis.fetch === 'function') {
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = function patchedFetch(input, init) {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input?.url || '';
    if (rawUrl.startsWith('https://api.telegram.org/')) {
      const redirected = rawUrl.replace('https://api.telegram.org', mockOrigin);
      return realFetch(redirected, init);
    }
    return realFetch(input, init);
  };
}
