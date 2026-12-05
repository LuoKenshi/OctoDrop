export class TypedEventBus<Events extends object> {
  private readonly listeners = new Map<
    keyof Events,
    Set<(payload: never) => void>
  >();

  on<K extends keyof Events>(
    event: K,
    handler: (payload: Events[K]) => void,
  ): () => void {
    let bucket = this.listeners.get(event);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(event, bucket);
    }

    const wrapped = handler as (payload: never) => void;
    bucket.add(wrapped);

    return () => {
      this.off(event, handler);
    };
  }

  off<K extends keyof Events>(
    event: K,
    handler: (payload: Events[K]) => void,
  ): void {
    const bucket = this.listeners.get(event);
    if (!bucket) {
      return;
    }

    bucket.delete(handler as (payload: never) => void);
    if (bucket.size === 0) {
      this.listeners.delete(event);
    }
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const bucket = this.listeners.get(event);
    if (!bucket) {
      return;
    }

    for (const handler of [...bucket]) {
      (handler as (data: Events[K]) => void)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
