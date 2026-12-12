/**
 * Comparing and diffing CloudFront and S3 configs for the dry runs of the
 * infra/edge scripts. Pure functions, unit tested in diff.test.mjs.
 */

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])])
    );
  return value;
}

/** JSON with sorted keys, for comparing configs regardless of key order (not of array order). */
export function canonical(value) {
  return JSON.stringify(sortKeys(value ?? null));
}

/** A value as pretty JSON lines with sorted keys, so two configs diff by content only. */
export function sortedJsonLines(value) {
  return JSON.stringify(sortKeys(value ?? null), null, 2).split('\n');
}

/** A line diff (longest common subsequence): '  ' kept, '- ' removed, '+ ' added. */
export function diffLines(before, after) {
  const n = before.length;
  const m = after.length;
  const common = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      common[i][j] =
        before[i] === after[j]
          ? common[i + 1][j + 1] + 1
          : Math.max(common[i + 1][j], common[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      out.push(`  ${before[i]}`);
      i++;
      j++;
    } else if (common[i + 1][j] >= common[i][j + 1]) {
      out.push(`- ${before[i++]}`);
    } else {
      out.push(`+ ${after[j++]}`);
    }
  }
  while (i < n) out.push(`- ${before[i++]}`);
  while (j < m) out.push(`+ ${after[j++]}`);
  return out;
}

/** Whether a diff from diffLines has a change. */
export function hasChanges(lines) {
  return lines.some((line) => line.startsWith('- ') || line.startsWith('+ '));
}
