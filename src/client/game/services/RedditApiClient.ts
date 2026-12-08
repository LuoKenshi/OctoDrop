import type {
  ApiErrorResponse,
  DailyChallengeConfig,
  DailyInitResponse,
  DailyLeaderboardResponse,
  FinalizeRunRequest,
  FinalizeRunResponse,
  ReefProgressSnapshot,
  ShareRunResponse,
  StartRunResponse,
} from '../../../shared/api';
import {
  mapLeaderboardResponseToSnapshot,
  type LeaderboardProvider,
  type LeaderboardSnapshot,
} from '../contracts/attemptPolicy';

function isErrorPayload(data: unknown): data is ApiErrorResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'status' in data &&
    data.status === 'error' &&
    'message' in data &&
    typeof data.message === 'string'
  );
}

async function fetchJson<T>(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000,
): Promise<T> {
  const controller = new AbortController();
  const timerId = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });
    const parsed: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const msg = isErrorPayload(parsed)
        ? parsed.message
        : `Request failed with status ${response.status}`;
      throw new Error(msg);
    }
    if (parsed === null) {
      throw new Error('Empty response from server.');
    }
    // Runtime validation ensures caller receives JSON object from trusted server endpoint.
    const typed: T = JSON.parse(JSON.stringify(parsed));
    return typed;
  } finally {
    window.clearTimeout(timerId);
  }
}

export type StartRunOutcome =
  | {
      readonly tracked: true;
      readonly multiplier: number;
      readonly runId: string;
      readonly challenge: DailyChallengeConfig;
    }
  | {
      readonly tracked: false;
      readonly reason: string;
    };

export class DevvitApiClient implements LeaderboardProvider {
  async recoverPendingRuns(): Promise<void> {
    try {
      for (const key of Object.keys(localStorage).filter(key => key.startsWith('octodrop:pending:'))) {
        const body = localStorage.getItem(key);
        if (!body) continue;
        const response = await fetch('/api/run/finalize', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        });
        if (response.ok || [400, 404].includes(response.status)) localStorage.removeItem(key);
      }
    } catch { /* Retry on the next visit. */ }
  }

  async fetchDailyInit(): Promise<DailyInitResponse> {
    return fetchJson<DailyInitResponse>('/api/daily', { method: 'GET' });
  }

  async fetchReefProgress(date?: string): Promise<ReefProgressSnapshot> {
    const query = date ? `?date=${encodeURIComponent(date)}` : '';
    return fetchJson<ReefProgressSnapshot>(`/api/reef${query}`, {
      method: 'GET',
    });
  }

  async fetchDailyLeaderboard(
    _dailySeed: string,
    challengeDate?: string,
  ): Promise<LeaderboardSnapshot> {
    const query = challengeDate
      ? `?date=${encodeURIComponent(challengeDate)}`
      : '';
    const response = await fetchJson<DailyLeaderboardResponse>(
      `/api/leaderboard${query}`,
      { method: 'GET' },
    );
    return mapLeaderboardResponseToSnapshot(response);
  }

  async startDailyRun(requestedDate?: string): Promise<StartRunOutcome> {
    try {
      const started = await fetchJson<StartRunResponse>('/api/run/start', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'DAILY_CHALLENGE',
          ...(requestedDate ? { requestedDate } : {}),
        }),
      });
      return {
        tracked: true,
        multiplier: started.multiplier ?? 1,
        runId: started.runId,
        challenge: started.challenge,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to reach daily server.';
      return {
        tracked: false,
        reason: message,
      };
    }
  }

  async finalizeDailyRun(
    payload: FinalizeRunRequest,
  ): Promise<FinalizeRunResponse> {
    // Keep one receipt request per run until the server acknowledges its atomic commit.
    const key = 'octodrop:pending:' + payload.runId;
    try { localStorage.setItem(key, JSON.stringify(payload)); } catch { /* iframe storage unavailable */ }
    const result = await fetchJson<FinalizeRunResponse>('/api/run/finalize', {
      method: 'POST', body: JSON.stringify(payload),
    });
    try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
    return result;
  }

  async shareRunToComments(runId: string): Promise<ShareRunResponse> {
    return fetchJson<ShareRunResponse>('/api/share', {
      method: 'POST',
      body: JSON.stringify({ runId }),
    });
  }
}
