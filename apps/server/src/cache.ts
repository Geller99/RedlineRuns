// A short memory for answers everyone shares (FEED, the RANKINGS top 10, rank badges). Each Worker instance keeps
// its own copy, so it saves database reads, never correctness: an answer is at most `ttlMs` old.

type Kept<T> = { readonly at: number; readonly value: Promise<T> };

export const memo = <T>(ttlMs: number) => {
  const kept = new Map<string, Kept<T>>();
  return (key: string, now: number, load: () => Promise<T>): Promise<T> => {
    const hit = kept.get(key);
    if (hit && now - hit.at < ttlMs) return hit.value; // viewers asking at the same moment share one load too
    const value = load();
    kept.set(key, { at: now, value });
    value.catch(() => kept.delete(key)); // a failed load isn't kept: the next ask tries again
    if (kept.size > 1000) kept.delete(kept.keys().next().value as string); // oldest out, so it can't grow forever
    return value;
  };
};
