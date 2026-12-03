// Classification of public API changes by scripts/api-compat.ts, on minimal declaration
// builds shaped like the real one (index / logger / fn entry points, a nominal HubCore class,
// HubClient methods built from request and response models).
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { compareApis } from '../scripts/api-compat';

const root = fs.mkdtempSync(path.join(__dirname, '.api-compat-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

interface Shape {
  request?: string;
  response?: string;
  extraMethods?: string;
  extraExports?: string;
  fnExtra?: string;
  operationsExtra?: string;
  specMetadataExtra?: string;
}

const base: Required<Shape> = {
  request: 'name: string; description?: string;',
  response: 'projectKey: string; name: string;',
  extraMethods: 'getInfo(): Promise<{ version: string }>;',
  extraExports: '',
  fnExtra: '',
  operationsExtra: '',
  specMetadataExtra: '',
};

let n = 0;
function build(shape: Shape = {}): string {
  const s = { ...base, ...shape };
  const dir = path.join(root, `b${n++}`);
  fs.mkdirSync(path.join(dir, 'fn'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'index.d.ts'),
    `declare class HubCore { private readonly secret; configure(): void; }
export interface ProjectCreateRequest { ${s.request} }
export interface ProjectResult { ${s.response} }
declare class HubClientBase extends HubCore {
  createProject(input: ProjectCreateRequest): Promise<ProjectResult>;
  ${s.extraMethods}
}
export type HubClient = HubClientBase;
export declare function createHubClient(): HubClient;
${s.extraExports}
export { HubCore, HubClientBase };
`
  );
  fs.writeFileSync(
    path.join(dir, 'logger.d.ts'),
    'export declare function createLogger(): void;\n'
  );
  fs.writeFileSync(
    path.join(dir, 'fn', 'index.d.ts'),
    `import type { HubCore, ProjectCreateRequest, ProjectResult } from '../index';
export declare function createProject(core: HubCore, input: ProjectCreateRequest): Promise<ProjectResult>;
${s.fnExtra}
`
  );
  fs.writeFileSync(
    path.join(dir, 'operations.d.ts'),
    `export interface OperationMeta { method: string; path: string; }
export declare const operations: Record<string, OperationMeta>;
${s.operationsExtra}
`
  );
  fs.writeFileSync(
    path.join(dir, 'spec-metadata.d.ts'),
    `export interface SpecOperationCli { resource: string; verb: string; }
export declare function getOperationMetadata(operationId: string): { cli: SpecOperationCli | null } | undefined;
${s.specMetadataExtra}
`
  );
  return dir;
}

const compare = (oldShape: Shape, newShape: Shape) => compareApis(build(oldShape), build(newShape));

// Each case type-checks two declaration builds; the union-branch matching makes this
// compiler-heavy, so allow headroom on a contended host.
describe('api-compat', { timeout: 180_000 }, () => {
  it('reports no change for identical builds, despite nominal runtime classes', () => {
    const r = compare({}, {});
    expect(r.decision).toBe('none');
    expect(r).toMatchObject({
      breakingSignatures: [],
      changedTypes: [],
      compatibleSignatures: [],
    });
  });

  it('adding a required request property is breaking', () => {
    const r = compare({}, { request: `${base.request} workspaceKey: string;` });
    expect(r.decision).toBe('breaking');
    expect(r.breakingSignatures).toEqual(
      expect.arrayContaining([
        'HubClient.createProject (parameters)',
        './fn createProject (parameters)',
      ])
    );
  });

  it('adding an optional request property is additive', () => {
    const r = compare({}, { request: `${base.request} tags?: string[];` });
    expect(r.decision).toBe('additive');
    expect(r.compatibleSignatures).toContain('HubClient.createProject (parameters)');
  });

  it('making a required request property optional is additive', () => {
    const r = compare({}, { request: 'name?: string; description?: string;' });
    expect(r.decision).toBe('additive');
  });

  it('removing a response property is breaking', () => {
    const r = compare({}, { response: 'projectKey: string;' });
    expect(r.decision).toBe('breaking');
    expect(r.breakingSignatures).toContain('HubClient.createProject (result)');
  });

  it('a response property becoming nullable is breaking', () => {
    const r = compare({}, { response: 'projectKey: string; name: string | null;' });
    expect(r.decision).toBe('breaking');
    expect(r.breakingSignatures).toContain('HubClient.createProject (result)');
  });

  it('adding a response property is additive', () => {
    const r = compare({}, { response: `${base.response} createdAt: string;` });
    expect(r.decision).toBe('additive');
    expect(r.compatibleSignatures).toContain('HubClient.createProject (result)');
  });

  it('a removed client method is breaking', () => {
    const r = compare({}, { extraMethods: '' });
    expect(r.decision).toBe('breaking');
    expect(r.removedMethods).toEqual(['getInfo']);
  });

  it('an added client method and export are additive', () => {
    const r = compare(
      {},
      {
        extraMethods: `${base.extraMethods} getEnvironments(): Promise<string[]>;`,
        extraExports: 'export type EnvironmentResult = { id: string };',
      }
    );
    expect(r.decision).toBe('additive');
    expect(r.addedMethods).toEqual(['getEnvironments']);
    expect(r.addedExports).toEqual(['.: EnvironmentResult']);
  });

  it('a removed export is breaking', () => {
    const r = compare(
      {
        fnExtra: 'export declare function getInfo(core: HubCore): Promise<string>;',
      },
      {}
    );
    expect(r.decision).toBe('breaking');
    expect(r.removedExports).toEqual(['./fn: getInfo']);
  });

  it('identical builds with overlapping pagination branches report no change', () => {
    // `{ from?, limit? }` is assignable to its sibling `{ limit? }`; the branch with the same
    // keys must be chosen, or `from` reads as removed.
    const page =
      'page?: { limit?: number } | { from?: number; limit?: number }; name: string; description?: string;';
    const r = compare({ request: page }, { request: page });
    expect(r.decision).toBe('none');
  });

  it('identical builds with an async-iterable result report no change', () => {
    // `[Symbol.asyncIterator]` is named `__@asyncIterator@<id>`, with a fresh id per program.
    const m = 'listProjects(): Promise<AsyncIterable<ProjectResult>>;';
    const r = compare({ extraMethods: m }, { extraMethods: m });
    expect(r.decision).toBe('none');
  });

  it('a new value for a string constant is no change', () => {
    const r = compare(
      { extraExports: 'export declare const SPEC_HASH: "sha256:aaa";' },
      { extraExports: 'export declare const SPEC_HASH: "sha256:bbb";' }
    );
    expect(r.decision).toBe('none');
  });

  it('identical builds exporting a runtime class constructor value report no change', () => {
    const ctor = 'export declare const Client: { new (): HubClientBase } & typeof HubClientBase;';
    const r = compare({ extraExports: ctor }, { extraExports: ctor });
    expect(r.decision).toBe('none');
  });

  it('a removed ./operations export is breaking', () => {
    const r = compare(
      {
        operationsExtra: 'export declare function buildOperationUrl(operationId: string): string;',
      },
      {}
    );
    expect(r.decision).toBe('breaking');
    expect(r.removedExports).toEqual(['./operations: buildOperationUrl']);
  });

  it('a removed ./spec-metadata export is breaking', () => {
    const r = compare(
      {
        specMetadataExtra:
          'export declare function hasOperationMetadata(operationId: string): boolean;',
      },
      {}
    );
    expect(r.decision).toBe('breaking');
    expect(r.removedExports).toEqual(['./spec-metadata: hasOperationMetadata']);
  });

  it('removing an optional request property is breaking (object literals are excess-checked)', () => {
    const r = compare({}, { request: 'name: string;' });
    expect(r.decision).toBe('breaking');
    expect(r.breakingSignatures).toEqual(
      expect.arrayContaining([
        'HubClient.createProject (parameters: removed arg0.description)',
        './fn createProject (parameters: removed arg0.description)',
      ])
    );
  });

  it('removing a nested request property is breaking', () => {
    const r = compare(
      { request: 'name: string; filter?: { owner?: string; tag?: string };' },
      { request: 'name: string; filter?: { owner?: string };' }
    );
    expect(r.breakingSignatures).toContain(
      'HubClient.createProject (parameters: removed arg0.filter.tag)'
    );
  });

  it('removing a property from one union member is breaking', () => {
    const r = compare(
      { request: 'name: string; target?: { a: string } | { b?: string };' },
      { request: 'name: string; target?: { a: string } | {};' }
    );
    expect(r.breakingSignatures).toContain(
      'HubClient.createProject (parameters: removed arg0.target.b)'
    );
  });

  it('removing a property from one branch of a discriminated union is breaking', () => {
    const r = compare(
      {
        request:
          "name: string; target?: { kind: 'a'; tag?: string } | { kind: 'b'; tag?: string };",
      },
      {
        request: "name: string; target?: { kind: 'a' } | { kind: 'b'; tag?: string };",
      }
    );
    expect(r.decision).toBe('breaking');
    expect(r.breakingSignatures).toContain(
      'HubClient.createProject (parameters: removed arg0.target<kind="a">.tag)'
    );
  });

  it('a removed key under an index signature is not breaking', () => {
    const r = compare(
      {
        request: 'name: string; labels?: { [k: string]: string; env?: string };',
      },
      { request: 'name: string; labels?: { [k: string]: string };' }
    );
    expect(r.breakingSignatures).toEqual([]);
  });

  const key = (members: string) =>
    `export type ProjectKey = string & { __brand: 'ProjectKey' };\nexport declare const ProjectKey: { ${members} };`;
  const keyMembers =
    'assumeExists(value: string): ProjectKey; getValue(key: ProjectKey): string; isValid(value: string): boolean;';

  it('an unchanged value export is no change', () => {
    expect(
      compare({ extraExports: key(keyMembers) }, { extraExports: key(keyMembers) }).decision
    ).toBe('none');
  });

  it('removing a member of a value export is breaking', () => {
    const r = compare(
      { extraExports: key(keyMembers) },
      {
        extraExports: key('getValue(key: ProjectKey): string; isValid(value: string): boolean;'),
      }
    );
    expect(r.decision).toBe('breaking');
    expect(r.removedExports).toEqual(['.: ProjectKey.assumeExists']);
  });

  it('adding a member to a value export is additive', () => {
    const r = compare(
      { extraExports: key(keyMembers) },
      { extraExports: key(`${keyMembers} parse(value: string): ProjectKey;`) }
    );
    expect(r.decision).toBe('additive');
    expect(r.addedExports).toEqual(['.: ProjectKey.parse']);
  });

  it('removing the value side of a merged type/value export is breaking', () => {
    const r = compare(
      { extraExports: key(keyMembers) },
      {
        extraExports: "export type ProjectKey = string & { __brand: 'ProjectKey' };",
      }
    );
    expect(r.decision).toBe('breaking');
    expect(r.removedExports).toEqual(['.: ProjectKey (value)']);
  });

  it('a breaking change to a value member signature is breaking', () => {
    const r = compare(
      { extraExports: key(keyMembers) },
      {
        extraExports: key(
          'assumeExists(value: string, strict: boolean): ProjectKey; getValue(key: ProjectKey): string; isValid(value: string): boolean;'
        ),
      }
    );
    expect(r.breakingSignatures).toContain('ProjectKey.assumeExists (parameters)');
  });

  it('compares enums by members: identical copies match, an added member is a change', () => {
    const errorEnum = (members: string) =>
      `export declare enum ConfigErrorCode { ${members} }\nexport interface ConfigErrorDetail { code: ConfigErrorCode; }`;
    expect(
      compare({ extraExports: errorEnum('A = "A"') }, { extraExports: errorEnum('A = "A"') })
        .decision
    ).toBe('none');
    const r = compare(
      { extraExports: errorEnum('A = "A"') },
      { extraExports: errorEnum('A = "A", B = "B"') }
    );
    expect(r.decision).toBe('additive');
    expect(r.changedTypes).toContain('ConfigErrorCode');
  });

  it('widening a union branch discriminator is additive, not breaking', () => {
    const r = compare(
      {
        request:
          "name: string; target?: { kind: 'a'; tag?: string } | { kind: 'b'; tag?: string };",
      },
      {
        request:
          "name: string; target?: { kind: 'a' | 'c'; tag?: string } | { kind: 'b'; tag?: string };",
      }
    );
    expect(r.decision).toBe('additive');
    expect(r.breakingSignatures).toEqual([]);
  });

  it('removing an optional response property is breaking', () => {
    const r = compare(
      { response: 'projectKey: string; name?: string;' },
      { response: 'projectKey: string;' }
    );
    expect(r.decision).toBe('breaking');
    expect(r.breakingSignatures).toContain('HubClient.createProject (result: removed result.name)');
  });

  it('adding a value companion to a type-only export is additive', () => {
    const typeOnly = "export type Token = string & { __brand: 'Token' };";
    const withValue = `${typeOnly}\nexport declare const Token: { assumeExists(value: string): Token; };`;
    const r = compare({ extraExports: typeOnly }, { extraExports: withValue });
    expect(r.decision).toBe('additive');
    expect(r.addedExports).toContain('.: Token (value)');
  });

  it('adding .paginate to an existing method is additive', () => {
    const r = compare(
      {
        extraMethods: 'search(input?: { filter?: string }): Promise<{ items: string[] }>;',
      },
      {
        extraMethods: `search: {
          (input?: { filter?: string }): Promise<{ items: string[] }>;
          paginate(input?: { filter?: string }): AsyncIterable<string>;
        };`,
      }
    );
    expect(r.decision).toBe('additive');
    expect(r.addedMethods).toContain('search.paginate');
    expect(r.breakingSignatures).toEqual([]);
  });

  it('changing a promise return wrapper is breaking even when the awaited result is unchanged', () => {
    const r = compare(
      {
        extraExports:
          'export interface CancelablePromise<T> extends Promise<T> { cancel(): void; }',
        extraMethods:
          'cancelProject(input: ProjectCreateRequest): CancelablePromise<ProjectResult>;',
      },
      {
        extraExports:
          'export interface CancelablePromise<T> extends Promise<T> { cancel(): void; }',
        extraMethods: 'cancelProject(input: ProjectCreateRequest): Promise<ProjectResult>;',
      }
    );
    expect(r.decision).toBe('breaking');
    expect(r.breakingSignatures).toContain('HubClient.cancelProject (result wrapper)');
  });

  const cp = 'export interface CancelablePromise<T> extends Promise<T> { cancel(): void; }';
  const cpReason =
    'export interface CancelablePromise<T> extends Promise<T> { cancel(reason: string): void; }';

  it('changing a wrapper member signature is breaking', () => {
    const m = 'cancelProject(input: ProjectCreateRequest): CancelablePromise<ProjectResult>;';
    const r = compare(
      { extraExports: cp, extraMethods: m },
      { extraExports: cpReason, extraMethods: m }
    );
    expect(r.decision).toBe('breaking');
    expect(r.breakingSignatures).toContain('HubClient.cancelProject (result wrapper)');
  });

  it('upgrading Promise to CancelablePromise is a compatible change', () => {
    const r = compare(
      {
        extraExports: cp,
        extraMethods: 'cancelProject(input: ProjectCreateRequest): Promise<ProjectResult>;',
      },
      {
        extraExports: cp,
        extraMethods:
          'cancelProject(input: ProjectCreateRequest): CancelablePromise<ProjectResult>;',
      }
    );
    expect(r.decision).toBe('additive');
    expect(r.compatibleSignatures).toContain('HubClient.cancelProject (result wrapper)');
  });

  it('identical builds with exported string and number constants report no change', () => {
    const consts =
      'export declare const SPEC_HASH: string;\nexport declare const SEED: "x";\nexport declare const N: number;';
    const r = compare({ extraExports: consts }, { extraExports: consts });
    expect(r.decision).toBe('none');
    expect(r.removedExports).toEqual([]);
    expect(r.addedExports).toEqual([]);
  });

  it('making an object or array input optional is not breaking', () => {
    const r = compare(
      {
        request: 'name: string; filter: { owner?: string }; tags: { k?: string }[];',
      },
      {
        request: 'name: string; filter?: { owner?: string }; tags?: { k?: string }[];',
      }
    );
    expect(r.breakingSignatures).toEqual([]);
    expect(r.decision).toBe('additive');
  });

  it('adding an optional literal property to a response union branch is not breaking', () => {
    const r = compare(
      {
        response: "item: { kind: 'a'; name: string } | { kind: 'b'; size: number };",
      },
      {
        response: "item: { kind: 'a'; name: string; status?: 'ok' } | { kind: 'b'; size: number };",
      }
    );
    expect(r.breakingSignatures).toEqual([]);
    expect(r.decision).toBe('additive');
  });
});
