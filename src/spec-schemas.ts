/**
 * The component schemas of the spec the SDK was generated from (the `schemas`
 * section of camunda-schema-bundler's `spec-metadata.json`), without the
 * operation metadata.
 *
 * ```ts
 * import { getComponentSchema, resolveSchemaRef } from '@camunda8/hub-api/spec-schemas';
 *
 * const query = getComponentSchema('ProjectSearchQuery');
 * Object.keys(query?.properties ?? {}); // ['page', 'sort', 'filter']
 * resolveSchemaRef({ $ref: '#/components/schemas/ProjectFilter' });
 * ```
 *
 * The same functions are re-exported from `./spec-metadata`. Import them from here
 * when you do not need the operation metadata; `getOperationMetadata` from
 * `./spec-metadata` in turn does not load the schemas.
 *
 * @module
 */
import { specSchemas } from './gen/specSchemas.gen';
import type { SpecJsonSchema, SpecMetadata } from './specMetadataTypes';

export type { SpecJsonSchema } from './specMetadataTypes';

/** The component schemas keyed by name (equal to `specMetadata.schemas`). */
export const schemas: SpecMetadata['schemas'] = specSchemas;

const COMPONENT_REF_PREFIX = '#/components/schemas/';

/**
 * A component schema by name (e.g. an operation's `requestBodySchemaRef` or
 * `successResponseSchemaRef`), or `undefined` when there is none.
 */
export function getComponentSchema(name: string): SpecJsonSchema | undefined {
  return Object.hasOwn(specSchemas, name) ? specSchemas[name] : undefined;
}

/**
 * Resolves a schema that is a `$ref` to a component schema (following chains of `$ref`s).
 * Returns any other schema unchanged, and `undefined` for a `$ref` that does not resolve.
 */
export function resolveSchemaRef(schema: SpecJsonSchema): SpecJsonSchema | undefined {
  let current: SpecJsonSchema | undefined = schema;
  const seen = new Set<string>();
  while (current?.$ref !== undefined) {
    const ref: string = current.$ref;
    if (!ref.startsWith(COMPONENT_REF_PREFIX) || seen.has(ref)) return undefined;
    seen.add(ref);
    current = getComponentSchema(ref.slice(COMPONENT_REF_PREFIX.length));
  }
  return current;
}
