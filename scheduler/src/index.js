const DISPATCH_PATH = '/api/cron/dispatch-due';
const RETRY_DELAY_MS = 2000;

function log(level, message, details) {
  const line = `[scheduler] ${message}`;
  if (details === undefined) {
    console[level](line);
  } else {
    console[level](line, details);
  }
}

async function readBody(response) {
  try {
    return await response.text();
  } catch {
    return '';
  }
}

/**
 * POST to the Laravel reminder dispatcher with the shared cron secret.
 * Retries once on a network error or a 5xx response; never retries auth or
 * other 4xx responses.
 */
export async function runScheduler(
  env,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const baseUrl = String(env?.API_BASE_URL ?? '').trim().replace(/\/+$/, '');
  const secret = String(env?.CRON_SECRET ?? '').trim();

  if (!baseUrl || !secret) {
    log('error', 'Missing configuration: API_BASE_URL and CRON_SECRET are required');
    return { ok: false, error: 'Missing configuration' };
  }

  const url = `${baseUrl}${DISPATCH_PATH}`;
  let lastError = 'Request failed';
  let lastStatus;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'X-Cron-Secret': secret,
          Accept: 'application/json',
        },
      });
    } catch (error) {
      lastStatus = undefined;
      lastError = `Network error: ${error instanceof Error ? error.message : String(error)}`;
      if (attempt === 1) {
        log('warn', `${lastError}; retrying once`);
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      log('error', lastError);
      return { ok: false, error: lastError };
    }

    const { status } = response;

    if (status >= 200 && status < 300) {
      let summary;
      try {
        const text = await response.text();
        summary = text ? JSON.parse(text) : null;
      } catch {
        const error = 'Invalid JSON response from dispatcher';
        log('error', error, { status });
        return { ok: false, status, error };
      }
      log('log', 'Reminder dispatch finished', { status, summary });
      return { ok: true, status, summary };
    }

    const body = (await readBody(response)).slice(0, 500);
    lastStatus = status;

    if (status === 401) {
      const error = 'Invalid CRON_SECRET';
      log('error', error, { status });
      return { ok: false, status, error };
    }

    if (status >= 500) {
      lastError = `Dispatcher returned HTTP ${status}${body ? `: ${body}` : ''}`;
      if (attempt === 1) {
        log('warn', `${lastError}; retrying once`);
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      log('error', lastError);
      return { ok: false, status, error: lastError };
    }

    const error = `Dispatcher returned HTTP ${status}${body ? `: ${body}` : ''}`;
    log('error', error);
    return { ok: false, status, error };
  }

  log('error', lastError);
  return { ok: false, status: lastStatus, error: lastError };
}

export default {
  async scheduled(controller, env, ctx) {
    const work = runScheduler(env);
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(work);
      return;
    }
    await work;
  },
};
