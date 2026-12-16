import { describe, expect, it } from 'vitest';
import { type EnvVarKey, isSecret, SCHEMA } from '../src/runtime/configSchema';
import { obscureSensitiveInfo, SENSITIVE_KEYS } from '../src/runtime/supportLogger';

describe('support log redaction', () => {
  it('redacts exactly the schema secret keys', () => {
    const secrets = (Object.keys(SCHEMA) as EnvVarKey[]).filter(isSecret).sort();
    expect([...SENSITIVE_KEYS].sort()).toEqual(secrets);
  });
  for (const key of [
    'CAMUNDA_CLIENT_SECRET',
    'CAMUNDA_CONSOLE_CLIENT_SECRET',
    'CAMUNDA_MTLS_KEY_PASSPHRASE',
    'CAMUNDA_MTLS_KEY',
  ]) {
    it(`fully masks short ${key}`, () => {
      for (const v of ['a', 'abcd', 'abcdefgh', 'abcdefghi', 'abcdefghijk']) {
        const out = obscureSensitiveInfo({ [key]: v })[key]!;
        expect(out).toBe('*'.repeat(v.length));
        expect(out).not.toContain(v);
      }
    });
    it(`keeps only a 4-char prefix of long ${key}`, () => {
      expect(obscureSensitiveInfo({ [key]: 'abcdefghijkl' })[key]).toBe('abcd...[8 chars omitted]');
    });
  }
  it('leaves non-sensitive keys alone', () => {
    expect(obscureSensitiveInfo({ CAMUNDA_CLIENT_ID: 'id' }).CAMUNDA_CLIENT_ID).toBe('id');
  });
});
