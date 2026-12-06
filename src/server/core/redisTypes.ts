import type { SetOptions, ZMember, ZRangeOptions } from '@devvit/redis';

export type RedisTxLike = {
  multi(): Promise<void>;
  exec(): Promise<unknown[]>;
  discard(): Promise<void>;
  watch(...keys: string[]): Promise<unknown>;
  unwatch(): Promise<unknown>;
  get(key: string): Promise<unknown>;
  set(key: string, value: string, options?: SetOptions): Promise<unknown>;
  incrBy(key: string, value: number): Promise<unknown>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<unknown>;
  hGet(key: string, field: string): Promise<unknown>;
  zAdd(key: string, ...members: ZMember[]): Promise<unknown>;
  expire(key: string, seconds: number): Promise<unknown>;
};

export type RedisStore = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, options?: SetOptions): Promise<string>;
  incrBy(key: string, value: number): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  hSet(key: string, fieldValues: Record<string, string>): Promise<number>;
  hDel(key: string, fields: string[]): Promise<number>;
  hSetNX(key: string, field: string, value: string): Promise<number>;
  hGet(key: string, field: string): Promise<string | undefined>;
  hMGet(key: string, fields: string[]): Promise<(string | null)[]>;
  hGetAll(key: string): Promise<Record<string, string>>;
  zAdd(key: string, ...members: ZMember[]): Promise<number>;
  zScore(key: string, member: string): Promise<number | undefined>;
  zRank(key: string, member: string): Promise<number | undefined>;
  zCard(key: string): Promise<number>;
  zRange(
    key: string,
    start: number | string,
    stop: number | string,
    options?: ZRangeOptions,
  ): Promise<Array<{ member: string; score: number }>>;
  watch(...keys: string[]): Promise<RedisTxLike>;
};
