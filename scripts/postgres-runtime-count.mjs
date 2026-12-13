export function parseExactCount(value, label = "count") {
  const normalized = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(normalized) || normalized < 0) throw new Error(`${label} is not a valid non-negative integer`);
  return normalized;
}

export function assertExactOneCount(value, label = "count") {
  const normalized = parseExactCount(value, label);
  if (normalized !== 1) throw new Error(`${label} must equal exactly one (received ${String(value)}, type ${typeof value})`);
  return normalized;
}
