/**
 * For an API that reads the fields of an object parameter as plain ones (`?status=A&status=B&size=1`,
 * ProductConfig.queryParamStyle "flat"). The generated client sends an object that way, but refuses to send one
 * with a list in it, so every search by a list of ids or statuses failed: each list goes as a parameter of its
 * own, which the client does know how to send.
 */
export function listsAsParameters(query: Record<string, unknown>): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(query)) {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      flat[name] = value;
      continue;
    }
    const rest: Record<string, unknown> = {};
    for (const [field, fieldValue] of Object.entries(value)) {
      if (Array.isArray(fieldValue)) flat[field] = fieldValue;
      else rest[field] = fieldValue;
    }
    flat[name] = rest;
  }
  return flat;
}
