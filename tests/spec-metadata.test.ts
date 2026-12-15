import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { operations } from '../src/operations';
import {
  getComponentSchema,
  getOperationMetadata,
  hasOperationMetadata,
  resolveSchemaRef,
  type SpecOperationCli,
  type SpecOperationId,
  specMetadata,
} from '../src/spec-metadata';
import * as specSchemas from '../src/spec-schemas';

const root = path.join(__dirname, '..');
const bundled = JSON.parse(
  fs.readFileSync(path.join(root, 'external-spec/bundled/spec-metadata.json'), 'utf8')
);

describe('spec metadata (./spec-metadata)', () => {
  it('is the bundler spec-metadata.json, verbatim', () => {
    expect(specMetadata).toEqual(bundled);
    expect(specMetadata.schemaVersion).toBe(bundled.schemaVersion);
    expect(specMetadata.specHash).toMatch(/^sha256:/);
  });

  it('has an accessor entry for every operation, equal to the bundler entry', () => {
    for (const op of bundled.operations) {
      expect(hasOperationMetadata(op.operationId)).toBe(true);
      expect(getOperationMetadata(op.operationId)).toEqual(op);
    }
    expect(hasOperationMetadata('noSuchOperation')).toBe(false);
    expect(() => getOperationMetadata('noSuchOperation' as SpecOperationId)).toThrow(/Unknown/);
  });

  it('covers every operation of ./operations', () => {
    for (const [key, meta] of Object.entries(operations)) {
      expect(hasOperationMetadata(meta.operationId), key).toBe(true);
      expect(getOperationMetadata(meta.operationId as SpecOperationId).path).toBe(meta.path);
    }
    expect(specMetadata.operations).toHaveLength(Object.keys(operations).length);
  });

  it('passes bundler fields through, including ones the SDK does not type', () => {
    const op = getOperationMetadata('getClusterRegistrations');
    expect(op.summary).toBeTruthy();
    expect(op.vendorExtensions?.['x-added-in-version']).toBeTypeOf('string');
    for (const section of Object.keys(bundled)) expect(specMetadata).toHaveProperty(section);
  });

  it('types operation IDs so consumers narrow without casts', () => {
    expectTypeOf(
      getOperationMetadata('createProject').operationId
    ).toEqualTypeOf<'createProject'>();
    expectTypeOf<'createProject'>().toExtend<SpecOperationId>();
    expectTypeOf<'notAnOperation'>().not.toExtend<SpecOperationId>();
  });

  it('has cli command naming for every operation, typed by operation ID', () => {
    for (const op of specMetadata.operations) {
      const cli = getOperationMetadata(op.operationId).cli;
      expect(cli, op.operationId).not.toBeNull();
      if (!cli) continue;
      expect(typeof cli.resource, op.operationId).toBe('string');
      expect(cli.verb, op.operationId).toMatch(/\S/);
      expect(cli.command.length, op.operationId).toBeGreaterThan(0);
      expect(cli.command.at(-1), op.operationId).toBe(cli.verb);
      expect(Array.isArray(cli.aliases), op.operationId).toBe(true);
      expect(['public', 'operator'], op.operationId).toContain(cli.audience);
      expect(Array.isArray(cli.positional), op.operationId).toBe(true);
    }
    const cli = getOperationMetadata('getProject').cli;
    expectTypeOf(cli).toEqualTypeOf<SpecOperationCli | null>();
    expectTypeOf<SpecOperationCli['audience']>().toEqualTypeOf<'public' | 'operator'>();
    expect(cli?.command).toEqual(['project', 'get']);
    expect(cli?.positional).toEqual(['projectKey']);
    // x-cli overrides in the Hub spec take precedence over the operationId split.
    expect(getOperationMetadata('permanentlyDeleteFile').cli?.command).toEqual([
      'file',
      'delete-permanently',
    ]);
    expect(getOperationMetadata('getEnvironments').cli?.command).toEqual(['environments', 'list']);
  });

  it('./operations does not load the spec metadata', () => {
    const src = fs.readFileSync(path.join(root, 'src/operations.ts'), 'utf8');
    expect(src).not.toMatch(/specMetadata|spec-metadata/);
  });

  it('resolves a search request body schema to its top-level fields', () => {
    const op = getOperationMetadata('searchProjects');
    expect(op.requestBodySchemaRef).toBe('ProjectSearchQuery');
    const body = getComponentSchema(op.requestBodySchemaRef ?? '');
    expect(Object.keys(body?.properties ?? {})).toEqual(
      expect.arrayContaining(['page', 'sort', 'filter'])
    );
    const filterRef = body?.properties?.filter?.allOf?.[0];
    expect(filterRef?.$ref).toBe('#/components/schemas/ProjectFilter');
    expect(resolveSchemaRef(filterRef ?? {})).toBe(getComponentSchema('ProjectFilter'));
    expect(getComponentSchema(op.successResponseSchemaRef ?? '')).toBeDefined();
    expect(getComponentSchema('toString')).toBeUndefined();
    expect(resolveSchemaRef({ $ref: '#/components/schemas/NoSuchSchema' })).toBeUndefined();
  });

  it('documents path and query parameters', () => {
    const [assetKey] = getOperationMetadata('searchCatalogAssetProjectUsages').parameters;
    expect(assetKey).toMatchObject({ name: 'assetKey', in: 'path', required: true });
    expect(assetKey?.description).toBeTruthy();
    expect(resolveSchemaRef(assetKey?.schema ?? {})).toBeDefined();
    const [id] = getOperationMetadata('getClusterUsageMetrics').queryParams;
    expect(id).toMatchObject({ name: 'id', required: true, schema: { type: 'string' } });
    expect(id?.description).toBeTruthy();
  });

  it('resolves every component $ref within the schemas map', () => {
    const refs = JSON.stringify(specMetadata).match(/#\/components\/schemas\/[^"]+/g) ?? [];
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of new Set(refs)) {
      expect(getComponentSchema(ref.slice('#/components/schemas/'.length)), ref).toBeDefined();
    }
    expect(Object.keys(specMetadata.schemas)).toHaveLength(
      specMetadata.integrity?.totalSchemas ?? -1
    );
  });

  it('./spec-schemas exports the same schema functions and the schemas map', () => {
    expect(specSchemas.getComponentSchema).toBe(getComponentSchema);
    expect(specSchemas.resolveSchemaRef).toBe(resolveSchemaRef);
    expect(specSchemas.schemas).toBe(specMetadata.schemas);
    expect(specSchemas.schemas).toEqual(bundled.schemas);
    expect(specSchemas.getComponentSchema('ProjectFilter')).toBeDefined();
    expect(specSchemas.getComponentSchema('toString')).toBeUndefined();
    expect(specSchemas.resolveSchemaRef({ $ref: '#/components/schemas/ProjectFilter' })).toBe(
      specSchemas.schemas.ProjectFilter
    );
    expectTypeOf(specSchemas.schemas.x).toEqualTypeOf<specSchemas.SpecJsonSchema>();
  });

  it('keeps operations and schemas in separate modules so they tree-shake', () => {
    const src = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
    const ops = src('src/gen/specOperations.gen.ts');
    expect(ops).not.toMatch(/"schemas"\s*:/);
    expect(src('src/gen/specSchemas.gen.ts')).not.toMatch(/"operations"\s*:/);
    expect(src('src/spec-schemas.ts')).not.toMatch(/specMetadata\.gen|specOperations\.gen/);
    // Operation lookups read the operations module, never the combined object.
    expect(src('src/spec-metadata.ts')).not.toMatch(/specMetadata\.(operations|schemas)/);
  });
});
