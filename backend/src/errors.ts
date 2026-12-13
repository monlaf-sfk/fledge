export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isRateLimit(error: unknown): boolean {
  return /rate limit|too many|429/i.test(errorText(error));
}
