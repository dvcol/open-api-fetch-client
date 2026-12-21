import type { createClient as createLibrary, Entry } from './generated/library.ts';
import type { createClient as createRecords, RecordItem } from './generated/records.ts';

import { expectTypeOf } from 'vitest';

// These expectations are independent of the OpenAPI inputs and checked by the fixture compiler.
const OK = 200;
const CREATED = 201;
const NO_CONTENT = 204;
const RATE_LIMITED = 429;
type Library = ReturnType<typeof createLibrary>;
type List = Library['history']['list'];
type Add = Library['notes']['addNote'];
type Find = ReturnType<typeof createRecords>['records']['find'];

interface HistoryItem {
  title: string;
  id?: string;
}
interface RecordValue {
  id: string;
  title: string;
}
interface Result<Status extends number, Data> {
  status: Status;
  data: Data;
  headers: Headers;
}

expectTypeOf<Entry>().toEqualTypeOf<HistoryItem>();
expectTypeOf<RecordItem>().toEqualTypeOf<RecordValue>();

expectTypeOf<List>().toExtend<
  (
    user: string,
    params?: { limit?: number },
    options?: RequestInit,
  ) => Promise<Result<typeof OK, HistoryItem> | Result<typeof RATE_LIMITED, { error?: string }>>
>();
expectTypeOf<Add>().toExtend<
  (entry: HistoryItem, options?: RequestInit) => Promise<Result<typeof CREATED, HistoryItem> | Result<typeof NO_CONTENT, void>>
>();
expectTypeOf<Find>().toExtend<(id: string, options?: RequestInit) => Promise<Result<typeof OK, RecordValue>>>();
