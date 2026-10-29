/** Small helpers shared by the AI features and their tests. */

export type Json = Record<string, unknown>;

/** Phone numbers, e-mail addresses and PIN codes never go to a model. */
export const redact = (text: string): string =>
  text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\+?\d[\d\s-]{8,}\d/g, "[number]")
    .replace(/\b\d{6}\b/g, "[pin]");

/** Telugu or Hindi script in the text (small local models write those poorly). */
export const hasIndicScript = (text: string): boolean => /[ऀ-ॿఀ-౿]/.test(text);

/**
 * Checks a model's answer against the JSON schemas used in prompts.ts (object, array, string,
 * number, integer, boolean, null, enum, anyOf). Returns the first problem, or null when it fits.
 */
export const schemaProblem = (schema: Json, value: unknown, path = "answer"): string | null => {
  if (Array.isArray(schema.anyOf)) {
    return (schema.anyOf as Json[]).some((s) => schemaProblem(s, value, path) === null) ? null : `${path} has the wrong type`;
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return `${path} is not one of ${schema.enum.join(", ")}`;
  switch (schema.type) {
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) return `${path} is not an object`;
      const props = (schema.properties ?? {}) as Record<string, Json>;
      for (const key of (schema.required ?? []) as string[]) {
        if (!(key in (value as Json))) return `${path}.${key} is missing`;
      }
      for (const [key, sub] of Object.entries(props)) {
        if (key in (value as Json)) {
          const problem = schemaProblem(sub, (value as Json)[key], `${path}.${key}`);
          if (problem) return problem;
        }
      }
      return null;
    }
    case "array": {
      if (!Array.isArray(value)) return `${path} is not a list`;
      for (let i = 0; i < value.length; i++) {
        const problem = schemaProblem((schema.items ?? {}) as Json, value[i], `${path}[${i}]`);
        if (problem) return problem;
      }
      return null;
    }
    case "string":
      return typeof value === "string" ? null : `${path} is not text`;
    case "integer":
      return Number.isInteger(value) ? null : `${path} is not a whole number`;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : `${path} is not a number`;
    case "boolean":
      return typeof value === "boolean" ? null : `${path} is not true/false`;
    case "null":
      return value === null ? null : `${path} is not empty`;
    default:
      return null;
  }
};

/** Parses a model's JSON answer, also when it is wrapped in ``` fences. */
export const parseJson = (text: string): unknown => {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  return JSON.parse(trimmed);
};
