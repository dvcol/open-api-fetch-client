import { type ClientOptions } from '@dvcol/open-api-fetch-client';
export interface RecordItem {
    title: string;
    id: string;
}
export type apiRecordsFindResponse200 = {
    data: RecordItem;
    status: 200;
};
export type apiRecordsFindResponseSuccess = (apiRecordsFindResponse200) & {
    headers: Headers;
};
export type apiRecordsFindResponse = (apiRecordsFindResponseSuccess);
export declare function createClient(options: ClientOptions): {
    records: {
        find: (id: string, options?: RequestInit) => Promise<apiRecordsFindResponse>;
    };
};
