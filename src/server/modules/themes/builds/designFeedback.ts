import { z } from 'zod';

type Detail = Record<string, string | number>;
export type Fault = { code: string; path: string; params?: Detail; count?: number; details?: Detail[] };

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function shapeFault(issue: z.core.$ZodIssue, path: string): Fault {
  if (issue.code === 'unrecognized_keys') return { code: 'UNKNOWN_FIELD', path, count: issue.keys.length };
  const code = path === 'package' || path.startsWith('package.') ? 'SCHEMA' : 'DESIGN_FIELD';
  switch (issue.code) {
    case 'invalid_type': return { code, path, params: { expected: issue.expected } };
    case 'too_big': return { code, path, params: { max: Number(issue.maximum), unit: issue.origin } };
    case 'too_small': return { code, path, params: { min: Number(issue.minimum), unit: issue.origin } };
    case 'invalid_value': return { code, path, params: { expected: 'allowed value from the schema' } };
    case 'invalid_format': return { code, path, params: { expected: 'string matching the schema pattern' } };
    default: return { code, path, params: { expected: 'value matching the schema' } };
  }
}

/** For correction only, never acceptance. Walk our schema, not validator paths, keys or prose. */
export function recoverShape(schema: z.ZodType, value: unknown, path: string, faults: Fault[]): unknown {
  const checked = schema.safeParse(value);
  if (checked.success) return checked.data;
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    return recoverShape(schema.unwrap() as z.ZodType, value, path, faults);
  }
  const local = checked.error.issues.filter((issue) => !issue.path.length);
  faults.push(...local.map((issue) => shapeFault(issue, path)));
  const child = (key: string | number, field: z.ZodType, input: unknown) =>
    recoverShape(field, input, path + '.' + key, faults);
  if (isObject(value) && schema instanceof z.ZodObject) {
    return Object.fromEntries(Object.entries(schema.shape as Record<string, z.ZodType>)
      .map(([key, field]) => [key, child(key, field, Object.hasOwn(value, key) ? value[key] : undefined)])
      .filter(([, recovered]) => recovered !== undefined));
  }
  if (isObject(value) && schema instanceof z.ZodRecord && schema.keyType instanceof z.ZodEnum) {
    const keys = schema.keyType.options as string[];
    const count = Object.keys(value).filter((key) => !keys.includes(key)).length;
    // Zod reports unknown record keys at either the key or the parent, depending on the record.
    if (count && !local.some((issue) => issue.code === 'unrecognized_keys')) faults.push({ code: 'UNKNOWN_FIELD', path, count });
    return Object.fromEntries(keys.filter((key) => Object.hasOwn(value, key))
      .map((key) => [key, child(key, schema.valueType as z.ZodType, value[key])])
      .filter(([, recovered]) => recovered !== undefined));
  }
  if (Array.isArray(value) && schema instanceof z.ZodArray && !local.length) {
    // Keep indices stable. A rejected element is null in the correction, never the original value.
    return value.map((item, index) => child(index, schema.element as z.ZodType, item) ?? null);
  }
  if (!local.length) faults.push({ code: 'SCHEMA', path, params: { expected: 'value matching the schema' } });
  return undefined;
}

/** Group before capping so repeated avatar or sound failures cannot crowd out other paths. */
export function summariseDesignFaults(faults: Fault[]): Fault[] {
  const groups = new Map<string, { fault: Fault; count: number; details: Map<string, Detail> }>();
  for (const fault of faults) {
    const key = JSON.stringify([fault.code, fault.path]);
    let group = groups.get(key);
    if (!group) {
      group = { fault, count: 0, details: new Map() };
      groups.set(key, group);
    }
    group.count += fault.count ?? 1;
    for (const detail of fault.details ?? (fault.params ? [fault.params] : [])) group.details.set(JSON.stringify(detail), detail);
  }
  return [...groups.values()].slice(0, 60).map(({ fault, count, details }) => {
    if (count === 1) return fault;
    const { code, path } = fault;
    return { code, path, count, ...(details.size ? { details: [...details.values()] } : {}) };
  });
}
