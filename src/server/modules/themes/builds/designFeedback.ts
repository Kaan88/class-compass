import { z } from 'zod';

type Detail = Record<string, string | number>;
export type Fault = { code: string; path: string; params?: Detail; count?: number; details?: Detail[]; message?: string };

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const jsonType = (expected: string) => expected === 'record' ? 'object' : expected === 'int' ? 'integer' : expected;
export const ADAPTATION_TYPE = 'object or null';

function shapeFault(issue: z.core.$ZodIssue, path: string, value: unknown): Fault {
  if (issue.code === 'unrecognized_keys') return { code: 'UNKNOWN_FIELD', path, count: issue.keys.length };
  const code = path === 'package' || path.startsWith('package.') ? 'SCHEMA' : 'DESIGN_FIELD';
  switch (issue.code) {
    case 'invalid_type': return { code: value === undefined ? 'MISSING_FIELD' : code, path,
      params: { expected: path === 'adaptation' ? ADAPTATION_TYPE : jsonType(issue.expected) } };
    case 'too_big': return { code, path, params: typeof value === 'string' && issue.origin === 'string'
      ? { length: value.trim().length, max: Number(issue.maximum), unit: 'characters' }
      : { max: Number(issue.maximum), unit: issue.origin } };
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
  faults.push(...local.map((issue) => shapeFault(issue, path, value)));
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
  const sections = new Map<string, Fault[]>();
  let omitted = 0;
  for (const { fault, count, details } of groups.values()) {
    const { code, path, message } = fault;
    if (code === 'MORE_FAULTS') { omitted += count; continue; }
    let items = [...details.values()];
    if (code === 'CONTRAST' && path === 'avatar') {
      const worst = new Map<string | number, Detail>();
      for (const item of items) {
        const size = item.avatarSize ?? '';
        const previous = worst.get(size);
        if (!previous || Number(item.ratio) < Number(previous.ratio)) worst.set(size, item);
      }
      items = [...worst.values()];
    }
    const segments = path.split('.');
    const section = segments.slice(0, segments[0] === 'package' ? 2 : 1).join('.');
    const entry = count === 1 ? fault : { code, path, count, ...(message ? { message } : {}), ...(items.length ? { details: items } : {}) };
    const list = sections.get(section) ?? [];
    list.push(entry);
    sections.set(section, list);
  }
  const available = [...sections.values()].reduce((sum, list) => sum + list.length, 0);
  const capacity = available + Number(omitted > 0) > 60 ? 59 : 60;
  const selected: Fault[] = [];
  for (let round = 0; selected.length < Math.min(capacity, available); round++) {
    for (const list of sections.values()) {
      const next = list[round];
      if (next) selected.push(next);
      if (selected.length === capacity) break;
    }
  }
  omitted += available - selected.length;
  if (omitted) selected.push({ code: 'MORE_FAULTS', path: '', count: omitted });
  return selected;
}

const REPLY_MESSAGES = {
  DESIGN_EMPTY: 'Return the JSON object; the reply was empty.',
  DESIGN_NO_OBJECT: 'Return a JSON object, not prose or a scalar.',
  DESIGN_BROKEN_JSON: 'Return a complete, valid JSON object; the JSON was broken or cut off.',
  DESIGN_SEVERAL_OBJECTS: 'Return one JSON object, not several.',
  DESIGN_ARRAY: 'Return one JSON object, not an array.',
  DESIGN_EXTRA_BRACE: 'Check for an extra closing brace. Return one complete object with all fields inside it.',
  DESIGN_CUT_OFF: 'The provider cut the reply off at its length limit. Use much less deliberation and return a much shorter, compact JSON object with all required fields.',
  DESIGN_STOPPED: 'The provider stopped before completing the reply.',
} as const;
export const replyFault = (code: keyof typeof REPLY_MESSAGES): Fault => ({ code, path: '', message: REPLY_MESSAGES[code] });

/** Preserve the older single-object tolerances without choosing between competing objects. */
export function readDesignObject(raw: string): { object: Record<string, unknown> } | { fault: Fault } {
  const trimmed = raw.trim();
  const fenced = /^(`{3,}|~{3,})(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\1$/iu.exec(trimmed);
  const source = (fenced?.[2] ?? trimmed).trim();
  if (!source) return { fault: replyFault('DESIGN_EMPTY') };
  try {
    const value: unknown = JSON.parse(source);
    if (isObject(value)) return { object: value };
    if (Array.isArray(value)) return value.length === 1 && isObject(value[0])
      ? { object: value[0] } : { fault: replyFault('DESIGN_ARRAY') };
    return { fault: replyFault('DESIGN_NO_OBJECT') };
  } catch { /* One object with surrounding prose or a fence is also accepted. */ }
  let start = -1, depth = 0, quoted = false, escaped = false;
  let object: Record<string, unknown> | undefined;
  let objectEnd = 0, extraClosingBrace = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '{') {
      if (depth++ === 0) start = i;
    } else if (depth && ch === '"') quoted = true;
    else if (ch === '}') {
      if (depth === 0) {
        if (object) extraClosingBrace = true;
        continue;
      }
      if (--depth !== 0) continue;
      try {
        const value: unknown = JSON.parse(source.slice(start, i + 1));
        if (!isObject(value)) continue;
        if (object) return { fault: replyFault('DESIGN_SEVERAL_OBJECTS') };
        object = value;
        objectEnd = i + 1;
        // An early closing brace leaves a dangling JSON member, not a second design.
        if (/^\s*,\s*"(?:[^"\\]|\\.)*"\s*:/u.test(source.slice(objectEnd))) {
          return { fault: replyFault('DESIGN_EXTRA_BRACE') };
        }
      } catch { /* If none can be read, report broken JSON below. */ }
    }
  }
  if (extraClosingBrace && !/^[}\s]*$/u.test(source.slice(objectEnd).replace(/`{3,}|~{3,}/gu, ''))) {
    return { fault: replyFault('DESIGN_EXTRA_BRACE') };
  }
  const looksBroken = start >= 0 || '[}]"'.includes(source.charAt(0));
  return object ? { object } : { fault: replyFault(looksBroken ? 'DESIGN_BROKEN_JSON' : 'DESIGN_NO_OBJECT') };
}
