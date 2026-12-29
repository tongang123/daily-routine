import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import worker, { runScheduler } from '../src/index.js';

const ENV = {
  API_BASE_URL: 'https://daily-routine-api.onrender.com',
  CRON_SECRET: 'super-secret-value',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function recordingFetch(responses) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const next = responses[Math.min(calls.length - 1, responses.length - 1)];
    if (next instanceof Error) {
      throw next;
    }
    return next;
  };
  return { fetchImpl, calls };
}

function silentConsole() {
  const original = {
    log: console.log,
    warn: console.warn,
    error: console.error,
  };
  const lines = [];
  for (const level of Object.keys(original)) {
    console[level] = (...args) => lines.push({ level, args });
  }
  return {
    lines,
    restore() {
      Object.assign(console, original);
    },
  };
}

describe('runScheduler', () => {
  it('POSTs to the dispatcher with the secret and returns the summary', async () => {
    const silent = silentConsole();
    try {
      const { fetchImpl, calls } = recordingFetch([jsonResponse({ sent: 2, failed: 0, skipped: 1 })]);
      const result = await runScheduler(ENV, fetchImpl, async () => {});

      assert.deepEqual(result, { ok: true, status: 200, summary: { sent: 2, failed: 0, skipped: 1 } });
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, 'https://daily-routine-api.onrender.com/api/cron/dispatch-due');
      assert.equal(calls[0].init.method, 'POST');
      assert.equal(calls[0].init.headers['X-Cron-Secret'], 'super-secret-value');
      assert.equal(calls[0].init.headers.Accept, 'application/json');
      // The secret must never be logged.
      assert.equal(JSON.stringify(silent.lines).includes('super-secret-value'), false);
    } finally {
      silent.restore();
    }
  });

  it('normalizes a trailing slash on the base URL', async () => {
    const silent = silentConsole();
    try {
      const { fetchImpl, calls } = recordingFetch([jsonResponse({ sent: 0 })]);
      const result = await runScheduler(
        { ...ENV, API_BASE_URL: 'https://daily-routine-api.onrender.com///' },
        fetchImpl,
        async () => {},
      );

      assert.equal(result.ok, true);
      assert.equal(calls[0].url, 'https://daily-routine-api.onrender.com/api/cron/dispatch-due');
    } finally {
      silent.restore();
    }
  });

  it('retries once after a 500 and succeeds', async () => {
    const silent = silentConsole();
    try {
      const sleeps = [];
      const { fetchImpl, calls } = recordingFetch([
        new Response('Internal Server Error', { status: 500 }),
        jsonResponse({ sent: 1, failed: 0, skipped: 0 }),
      ]);

      const result = await runScheduler(ENV, fetchImpl, async (ms) => {
        sleeps.push(ms);
      });

      assert.deepEqual(result, { ok: true, status: 200, summary: { sent: 1, failed: 0, skipped: 0 } });
      assert.equal(calls.length, 2);
      assert.deepEqual(sleeps, [2000]);
    } finally {
      silent.restore();
    }
  });

  it('retries once after a network error and succeeds', async () => {
    const silent = silentConsole();
    try {
      const sleeps = [];
      const { fetchImpl, calls } = recordingFetch([
        new TypeError('fetch failed'),
        jsonResponse({ sent: 3, failed: 0, skipped: 2 }),
      ]);

      const result = await runScheduler(ENV, fetchImpl, async (ms) => {
        sleeps.push(ms);
      });

      assert.deepEqual(result, { ok: true, status: 200, summary: { sent: 3, failed: 0, skipped: 2 } });
      assert.equal(calls.length, 2);
      assert.deepEqual(sleeps, [2000]);
    } finally {
      silent.restore();
    }
  });

  it('gives up after a second 5xx without a third attempt', async () => {
    const silent = silentConsole();
    try {
      const sleeps = [];
      const { fetchImpl, calls } = recordingFetch([new Response('down', { status: 503 })]);

      const result = await runScheduler(ENV, fetchImpl, async (ms) => {
        sleeps.push(ms);
      });

      assert.equal(result.ok, false);
      assert.equal(result.status, 503);
      assert.match(result.error, /HTTP 503/);
      assert.equal(calls.length, 2);
      assert.deepEqual(sleeps, [2000]);
    } finally {
      silent.restore();
    }
  });

  it('gives up after a second network error', async () => {
    const silent = silentConsole();
    try {
      const { fetchImpl, calls } = recordingFetch([new TypeError('fetch failed')]);
      const result = await runScheduler(ENV, fetchImpl, async () => {});

      assert.equal(result.ok, false);
      assert.match(result.error, /Network error: fetch failed/);
      assert.equal(calls.length, 2);
    } finally {
      silent.restore();
    }
  });

  it('does not retry a 401 and reports an invalid secret', async () => {
    const silent = silentConsole();
    try {
      let slept = false;
      const { fetchImpl, calls } = recordingFetch([jsonResponse({ message: 'Unauthorized' }, 401)]);

      const result = await runScheduler(ENV, fetchImpl, async () => {
        slept = true;
      });

      assert.deepEqual(result, { ok: false, status: 401, error: 'Invalid CRON_SECRET' });
      assert.equal(calls.length, 1);
      assert.equal(slept, false);
    } finally {
      silent.restore();
    }
  });

  it('does not retry other 4xx responses', async () => {
    const silent = silentConsole();
    try {
      const { fetchImpl, calls } = recordingFetch([jsonResponse({ message: 'Not Found' }, 404)]);
      const result = await runScheduler(ENV, fetchImpl, async () => {});

      assert.equal(result.ok, false);
      assert.equal(result.status, 404);
      assert.equal(calls.length, 1);
    } finally {
      silent.restore();
    }
  });

  it('returns an error without calling fetch when configuration is missing', async () => {
    const silent = silentConsole();
    try {
      let called = false;
      const fetchImpl = async () => {
        called = true;
        return jsonResponse({});
      };

      const noUrl = await runScheduler({ CRON_SECRET: 'x' }, fetchImpl, async () => {});
      const noSecret = await runScheduler({ API_BASE_URL: 'https://example.com' }, fetchImpl, async () => {});

      assert.deepEqual(noUrl, { ok: false, error: 'Missing configuration' });
      assert.deepEqual(noSecret, { ok: false, error: 'Missing configuration' });
      assert.equal(called, false);
    } finally {
      silent.restore();
    }
  });

  it('reports a non-JSON 2xx response as a failure', async () => {
    const silent = silentConsole();
    try {
      const { fetchImpl } = recordingFetch([new Response('<html>ok</html>', { status: 200 })]);
      const result = await runScheduler(ENV, fetchImpl, async () => {});

      assert.equal(result.ok, false);
      assert.equal(result.status, 200);
      assert.match(result.error, /Invalid JSON/);
    } finally {
      silent.restore();
    }
  });
});

describe('scheduled handler', () => {
  it('hands the dispatch work to ctx.waitUntil', async () => {
    const silent = silentConsole();
    const originalFetch = globalThis.fetch;
    try {
      const calls = [];
      globalThis.fetch = async (url, init) => {
        calls.push({ url, init });
        return jsonResponse({ sent: 0, failed: 0, skipped: 0 });
      };
      const pending = [];
      await worker.scheduled({ cron: '*/6 * * * *', scheduledTime: Date.now() }, ENV, {
        waitUntil(promise) {
          pending.push(promise);
        },
      });

      assert.equal(pending.length, 1);
      const result = await pending[0];
      assert.equal(result.ok, true);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, 'https://daily-routine-api.onrender.com/api/cron/dispatch-due');
    } finally {
      globalThis.fetch = originalFetch;
      silent.restore();
    }
  });
});
