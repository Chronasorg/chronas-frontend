/**
 * Lookups keyed by values from the API or the URL.
 *
 * `record[key]` on a plain object also finds what every object inherits:
 * `__proto__`, `constructor`, `toString`, `hasOwnProperty`. A province, entity
 * or marker type with such a name must find its own entry or nothing, so
 * lookups keyed by data go through `getOwn`, and dictionaries built from API
 * responses have no prototype (`createDictionary`).
 */

/** Whether `key` is an own property of `record`. */
export function hasOwnKey(record: object | null | undefined, key: string): boolean {
  return (
    record !== null && record !== undefined && Object.prototype.hasOwnProperty.call(record, key)
  );
}

/** `record[key]` if `key` is an own property of `record`, else undefined. */
export function getOwn<T>(
  record: Readonly<Record<string, T>> | null | undefined,
  key: string
): T | undefined {
  return hasOwnKey(record, key) ? record?.[key] : undefined;
}

/**
 * An empty object without a prototype, for dictionaries keyed by data values:
 * `dictionary['__proto__']` is then an ordinary key.
 */
export function createDictionary<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}
