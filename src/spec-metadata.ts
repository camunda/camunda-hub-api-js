/**
 * The spec metadata the SDK was generated from: camunda-schema-bundler's
 * `spec-metadata.json`, passed through verbatim and versioned with the package,
 * so consumers never need a second copy of the spec that can drift from the SDK.
 *
 * ```ts
 * import {
 *   getComponentSchema,
 *   getOperationMetadata,
 *   specMetadata,
 * } from '@camunda8/hub-api/spec-metadata';
 *
 * specMetadata.specHash; // 'sha256:…'
 * const op = getOperationMetadata('searchProjects');
 * op.summary; // 'Search projects'
 * op.cli?.command; // ['projects', 'search']
 * const body = getComponentSchema(op.requestBodySchemaRef!);
 * Object.keys(body?.properties ?? {}); // ['page', 'sort', 'filter']
 * op.parameters; // [{ name, in, required, description, schema }, …]
 * ```
 *
 * Operations are keyed by their spec `operationId` (note: `HubClient` methods,
 * and the `./operations` map, spell `XML` as `Xml`). This subpath is separate from
 * `./operations` so that importing the routing map alone does not load it.
 *
 * The data is split so that it tree-shakes: `getOperationMetadata` and
 * `hasOperationMetadata` load only the operations, `getComponentSchema` and
 * `resolveSchemaRef` (re-exported from `./spec-schemas`) only the component
 * schemas, and `specMetadata` both.
 *
 * @module
 */
import { specMetadata } from './gen/specMetadata.gen';
import { type SpecOperationId, specOperationsMetadata } from './gen/specOperations.gen';
import type { SpecOperationMetadata } from './specMetadataTypes';

export type {
  SpecJsonSchema,
  SpecMetadata,
  SpecMetadataWithoutSchemas,
  SpecOperationCli,
  SpecOperationMetadata,
  SpecOperationParameter,
  SpecOperationQueryParam,
} from './specMetadataTypes';
export type { SpecOperationId };
/**
 * The whole spec metadata document, operations AND component schemas. Importing it
 * pulls in everything; prefer {@link getOperationMetadata} (operations only) or the
 * schema functions (also available from `./spec-schemas`) to keep bundles small.
 */
export { specMetadata };
export { getComponentSchema, resolveSchemaRef } from './spec-schemas';

let byId: Map<string, SpecOperationMetadata<SpecOperationId>> | undefined;

function index(): Map<string, SpecOperationMetadata<SpecOperationId>> {
  byId ??= new Map(specOperationsMetadata.operations.map((op) => [op.operationId, op]));
  return byId;
}

/** True when `id` is the `operationId` of an operation in the spec metadata. */
export function hasOperationMetadata(id: string): id is SpecOperationId {
  return index().has(id);
}

/**
 * The spec metadata of one operation, by its spec `operationId`. Throws for an
 * unknown ID (check untrusted input with {@link hasOperationMetadata} first).
 */
export function getOperationMetadata<Id extends SpecOperationId>(
  id: Id
): SpecOperationMetadata<SpecOperationId> & { readonly operationId: Id } {
  const op = index().get(id);
  if (!op) throw new Error(`Unknown operation: ${String(id)}`);
  return op as SpecOperationMetadata<SpecOperationId> & { readonly operationId: Id };
}
