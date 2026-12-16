import { describe, expect, it } from 'vitest';
import { writeSupportLogPreamble } from '../src/runtime/supportLogger';
import { CamundaConfigurationError, hydrateConfig } from '../src/runtime/unifiedConfiguration';

const CONSOLE = {
  CAMUNDA_CONSOLE_CLIENT_ID: 'console-id',
  CAMUNDA_CONSOLE_CLIENT_SECRET: 'console-secret-value',
};
const CLUSTER = {
  CAMUNDA_CLIENT_ID: 'cluster-id',
  CAMUNDA_CLIENT_SECRET: 'cluster-secret-value',
};

describe('Console credential set (CAMUNDA_CONSOLE_CLIENT_*)', () => {
  it('uses the Console set when only it is set (env), inferring OAUTH', () => {
    const { config } = hydrateConfig({ env: { ...CONSOLE } });
    expect(config.oauth.credentialSet).toBe('console');
    expect(config.oauth.clientId).toBe('console-id');
    expect(config.oauth.clientSecret).toBe('console-secret-value');
    expect(config.auth.strategy).toBe('OAUTH');
    expect(config.tokenAudience).toBe('api.cloud.camunda.io');
  });

  it('accepts the Console set with an explicit OAUTH strategy (no missing CAMUNDA_CLIENT_* error)', () => {
    const { config } = hydrateConfig({
      env: {},
      overrides: { ...CONSOLE, CAMUNDA_AUTH_STRATEGY: 'OAUTH' },
    });
    expect(config.oauth.credentialSet).toBe('console');
    expect(config.oauth.clientId).toBe('console-id');
  });

  it('uses the cluster names exactly as before when no Console set is present', () => {
    const { config } = hydrateConfig({ env: { ...CLUSTER } });
    expect(config.oauth.credentialSet).toBe('cluster');
    expect(config.oauth.clientId).toBe('cluster-id');
    expect(config.oauth.clientSecret).toBe('cluster-secret-value');
    expect(config.auth.strategy).toBe('OAUTH');
    expect(config.tokenAudience).toBe('api.cloud.camunda.io');
  });

  it('still requires CAMUNDA_CLIENT_* for OAUTH when no Console set is present', () => {
    expect(() => hydrateConfig({ env: { CAMUNDA_AUTH_STRATEGY: 'OAUTH' } })).toThrow(
      /CAMUNDA_CLIENT_ID, CAMUNDA_CLIENT_SECRET/
    );
  });

  it('prefers the Console set when both sets are set, without error and without mixing', () => {
    const { config } = hydrateConfig({ env: { ...CLUSTER, ...CONSOLE } });
    expect(config.oauth.credentialSet).toBe('console');
    expect(config.oauth.clientId).toBe('console-id');
    expect(config.oauth.clientSecret).toBe('console-secret-value');
  });

  it('works the same when both sets come from constructor overrides', () => {
    const { config } = hydrateConfig({
      env: {},
      overrides: { ...CLUSTER, ...CONSOLE },
    });
    expect(config.oauth.credentialSet).toBe('console');
    expect(config.oauth.clientId).toBe('console-id');
  });

  it.each([
    ['CAMUNDA_CONSOLE_CLIENT_ID', 'CAMUNDA_CONSOLE_CLIENT_SECRET'],
    ['CAMUNDA_CONSOLE_CLIENT_SECRET', 'CAMUNDA_CONSOLE_CLIENT_ID'],
  ])('fails when only %s is set, naming %s', (present, missing) => {
    let err: unknown;
    try {
      hydrateConfig({ env: { ...CLUSTER, [present]: 'x' } });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(CamundaConfigurationError);
    const e = err as CamundaConfigurationError;
    expect(e.message).toContain(missing);
    expect(e.errors.some((d) => d.key === missing)).toBe(true);
  });

  describe('audience precedence', () => {
    it('uses CAMUNDA_CONSOLE_OAUTH_AUDIENCE with the Console set', () => {
      const { config } = hydrateConfig({
        env: { ...CONSOLE, CAMUNDA_CONSOLE_OAUTH_AUDIENCE: 'console-aud' },
      });
      expect(config.tokenAudience).toBe('console-aud');
    });

    it('reflects the resolved Console audience in effective/__raw and survives rehydration', () => {
      const { config, effective } = hydrateConfig({
        env: { ...CONSOLE, CAMUNDA_CONSOLE_OAUTH_AUDIENCE: 'console-aud' },
      });
      expect(effective.CAMUNDA_HUB_TOKEN_AUDIENCE).toBe('console-aud');
      expect(config.__raw.CAMUNDA_HUB_TOKEN_AUDIENCE).toBe('console-aud');
      const again = hydrateConfig({ env: {}, overrides: { ...effective } });
      expect(again.config.tokenAudience).toBe('console-aud');
    });

    it('ignores CAMUNDA_CONSOLE_OAUTH_AUDIENCE with the cluster set', () => {
      const { config } = hydrateConfig({
        env: { ...CLUSTER, CAMUNDA_CONSOLE_OAUTH_AUDIENCE: 'console-aud' },
      });
      expect(config.tokenAudience).toBe('api.cloud.camunda.io');
    });

    it('lets an explicit CAMUNDA_HUB_TOKEN_AUDIENCE win over the Console audience', () => {
      const { config } = hydrateConfig({
        env: {
          ...CONSOLE,
          CAMUNDA_CONSOLE_OAUTH_AUDIENCE: 'console-aud',
          CAMUNDA_HUB_TOKEN_AUDIENCE: 'web-modeler-public-api',
        },
      });
      expect(config.tokenAudience).toBe('web-modeler-public-api');
    });

    it('lets an explicit CAMUNDA_HUB_TOKEN_AUDIENCE override win over the env Console audience', () => {
      const { config } = hydrateConfig({
        env: { ...CONSOLE, CAMUNDA_CONSOLE_OAUTH_AUDIENCE: 'console-aud' },
        overrides: { CAMUNDA_HUB_TOKEN_AUDIENCE: 'override-aud' },
      });
      expect(config.tokenAudience).toBe('override-aud');
    });
  });

  it('never uses CAMUNDA_CONSOLE_BASE_URL as the Hub address', () => {
    const { config } = hydrateConfig({
      env: {
        ...CONSOLE,
        CAMUNDA_CONSOLE_BASE_URL: 'https://api.cloud.camunda.io',
      },
    });
    expect(config.restAddress).toBe('http://localhost:8088/api/v2');
  });

  describe('redaction of CAMUNDA_CONSOLE_CLIENT_SECRET', () => {
    it('is redacted in the config dump', () => {
      const h = hydrateConfig({ env: { ...CONSOLE } });
      const redacted = h.toRedactedObject();
      expect(redacted.CAMUNDA_CONSOLE_CLIENT_SECRET).not.toContain('console-secret');
      expect(h.toDisplayString()).not.toContain('console-secret');
      expect(redacted.CAMUNDA_CONSOLE_CLIENT_ID).toBe('console-id');
    });

    it('is redacted in the support log', () => {
      const lines: string[] = [];
      const logger = { log: (m: unknown) => lines.push(String(m)) } as any;
      const { config } = hydrateConfig({ env: { ...CONSOLE } });
      writeSupportLogPreamble(logger, config);
      const out = lines.join('\n');
      expect(out).not.toContain('console-secret-value');
      expect(out).toContain('OAuth credential set: console');
    });

    it('is not echoed in the half-pair configuration error', () => {
      let caught: unknown;
      try {
        hydrateConfig({
          env: { CAMUNDA_CONSOLE_CLIENT_SECRET: 'console-secret-value' },
        });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(CamundaConfigurationError);
      expect(String((caught as Error).message)).not.toContain('console-secret-value');
    });
  });
});
