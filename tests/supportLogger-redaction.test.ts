import { describe, expect, it } from 'vitest';
import { obscureSensitiveInfo } from '../src/runtime/supportLogger';

describe('support log redaction', () => {
  for (const key of [
    'CAMUNDA_CLIENT_SECRET',
    'CAMUNDA_CONSOLE_CLIENT_SECRET',
    'CAMUNDA_MTLS_KEY_PASSPHRASE',
  ]) {
    it(`fully masks short ${key}`, () => {
      for (const v of ['a', 'abcd', 'abcdefgh']) {
        const out = obscureSensitiveInfo({ [key]: v })[key]!;
        expect(out).toBe('*'.repeat(v.length));
        expect(out).not.toContain(v);
      }
    });
    it(`keeps only a 4-char prefix of long ${key}`, () => {
      expect(obscureSensitiveInfo({ [key]: 'abcdefghij' })[key]).toBe('abcd...[6 chars omitted]');
    });
  }
  it('leaves non-sensitive keys alone', () => {
    expect(obscureSensitiveInfo({ CAMUNDA_CLIENT_ID: 'id' }).CAMUNDA_CLIENT_ID).toBe('id');
  });
});
