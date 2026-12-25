export type ActionState = { ok?: string; error?: string } | null;
export type CallResult<T> = { data: T; error?: undefined } | { error: string; data?: undefined };
