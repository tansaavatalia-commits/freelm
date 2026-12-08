/** Wall-clock milliseconds, for event handlers (render code takes `now` from state). */
export function nowMs(): number {
  return Date.now();
}
