import { describe, expect, it, vi } from 'vitest';
import { createHubClient } from '../src';
import { CamundaAuthError } from '../src/runtime/auth';

// camunda/camunda-hub-api-js#11: a failed token fetch must reject the operation
// instead of sending the Hub request without an Authorization header.
describe('auth interceptor fails closed', () => {
  it('rejects with AuthSdkError (cause CamundaAuthError) (with token status) and never calls Hub', async () => {
    const hubCalls: string[] = [];
    const fetch = vi.fn(async (input: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.startsWith('https://auth.example.com')) {
        return new Response('unauthorized', { status: 401 });
      }
      hubCalls.push(url);
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const client = createHubClient({
      config: {
        CAMUNDA_HUB_ADDRESS: 'https://hub.example.com',
        CAMUNDA_AUTH_STRATEGY: 'OAUTH',
        CAMUNDA_OAUTH_URL: 'https://auth.example.com/token',
        CAMUNDA_CLIENT_ID: 'id',
        CAMUNDA_CLIENT_SECRET: 'wrong',
        CAMUNDA_OAUTH_RETRY_MAX: 1,
      } as any,
      fetch: fetch as any,
    });
    const err = await client.getInfo().then(
      () => undefined,
      (e) => e
    );
    expect(err.name).toBe('AuthSdkError');
    expect(err.cause).toBeInstanceOf(CamundaAuthError);
    expect(err.cause.status).toBe(401);
    expect(err.code).toBe('TOKEN_FETCH_FAILED');
    expect(err.status).toBe(401);
    expect(hubCalls).toEqual([]);
  });
});

describe('auth error classification', () => {
  it('keeps a token timeout (abort message) as AuthSdkError, not CancelSdkError', async () => {
    const { normalizeError } = await import('../src/runtime/errors');
    const { CamundaAuthErrorCode } = await import('../src/runtime/auth');
    const e = new CamundaAuthError(
      CamundaAuthErrorCode.TOKEN_FETCH_FAILED,
      'Failed to fetch token after 1 attempts: This operation was aborted',
      new Error('This operation was aborted')
    );
    const n: any = normalizeError(e);
    expect(n.name).toBe('AuthSdkError');
    expect(n.code).toBe('TOKEN_FETCH_FAILED');
    expect(n.cause).toBe(e);
  });

  it.each([429, 503])(
    'does not let the HTTP loop retry an exhausted auth failure (%i)',
    async (status) => {
      const { defaultHttpClassifier } = await import('../src/runtime/retry');
      const { CamundaAuthErrorCode } = await import('../src/runtime/auth');
      const e = new CamundaAuthError(
        CamundaAuthErrorCode.TOKEN_FETCH_FAILED,
        'x',
        undefined,
        status
      );
      expect(defaultHttpClassifier(e).retryable).toBe(false);
      expect(defaultHttpClassifier({ name: 'AuthSdkError', status }).retryable).toBe(false);
    }
  );

  it('sends only the OAuth retry budget of token requests on a persistent 503', async () => {
    let tokenCalls = 0;
    const fetch = vi.fn(async (input: any) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.startsWith('https://auth.example.com')) {
        tokenCalls++;
        return new Response('down', { status: 503 });
      }
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const client = createHubClient({
      config: {
        CAMUNDA_HUB_ADDRESS: 'https://hub.example.com',
        CAMUNDA_AUTH_STRATEGY: 'OAUTH',
        CAMUNDA_OAUTH_URL: 'https://auth.example.com/token',
        CAMUNDA_CLIENT_ID: 'id',
        CAMUNDA_CLIENT_SECRET: 's',
        CAMUNDA_OAUTH_RETRY_MAX: 1,
      } as any,
      fetch: fetch as any,
    });
    const err: any = await client.getInfo().then(
      () => undefined,
      (e) => e
    );
    expect(err.name).toBe('AuthSdkError');
    expect(tokenCalls).toBe(1);
  });
});
