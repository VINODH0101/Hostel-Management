export async function readJsonSafe<T = Record<string, unknown>>(
  res: Response
): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function formatApiErrorMessage(
  payload: unknown,
  fallback = "Request could not be completed"
): string {
  if (
    payload &&
    typeof payload === "object" &&
    "error" in payload &&
    payload.error &&
    typeof payload.error === "object"
  ) {
    const err = payload.error as {
      message?: unknown;
      details?: Array<{ path?: string; message?: string }>;
    };
    const base =
      typeof err.message === "string" && err.message.trim()
        ? err.message.trim()
        : fallback;
    if (Array.isArray(err.details) && err.details.length > 0) {
      const first = err.details[0];
      if (first?.message) {
        return first.path
          ? `${base} (${first.path}: ${first.message})`
          : `${base} (${first.message})`;
      }
    }
    return base;
  }
  return fallback;
}

export function toErrorMessage(
  err: unknown,
  fallback = "An unexpected network error occurred"
): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}
