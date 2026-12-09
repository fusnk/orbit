/**
 * One call out at a time, and only the newest value waiting behind it: a drag of the volume slider sends a step
 * per pointer move, faster than mpv takes them (each waits for its audio lock), so older steps are dropped rather
 * than queued up to play out after the drag ends. A failed call doesn't hold up the next.
 */
export function latestOnly<T>(send: (value: T) => Promise<unknown>): (value: T) => void {
  let busy = false;
  let next: { value: T } | null = null;
  const go = (value: T): void => {
    busy = true;
    void send(value)
      .catch(() => {})
      .finally(() => {
        busy = false;
        if (next) {
          const { value: latest } = next;
          next = null;
          go(latest);
        }
      });
  };
  return (value: T) => {
    if (busy) next = { value };
    else go(value);
  };
}
