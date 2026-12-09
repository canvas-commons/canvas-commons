/** A map that keeps only the `limit` entries read or written last. */
export class RecentCache<T, TKey = string> {
  private readonly entries = new Map<TKey, T>();

  public constructor(private readonly limit: number) {}

  public get(key: TKey): T | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  public set(key: TKey, value: T) {
    this.entries.delete(key);
    this.entries.set(key, value);
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.limit) break;
      this.entries.delete(oldest);
    }
  }
}
