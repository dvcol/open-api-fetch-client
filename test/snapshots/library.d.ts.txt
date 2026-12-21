import { type ClientOptions } from '@dvcol/open-api-fetch-client';
export interface Entry {
    title: string;
    id?: string;
}
export type ApiHistoryListParams = {
    limit?: number;
};
export type ApiHistoryList429 = {
    error?: string;
};
export type apiHistoryListResponse200 = {
    data: Entry;
    status: 200;
};
export type apiHistoryListResponse429 = {
    data: ApiHistoryList429;
    status: 429;
};
export type apiHistoryListResponseSuccess = (apiHistoryListResponse200) & {
    headers: Headers;
};
export type apiHistoryListResponseError = (apiHistoryListResponse429) & {
    headers: Headers;
};
export type apiHistoryListResponse = (apiHistoryListResponseSuccess | apiHistoryListResponseError);
export type apiNotesAddNoteResponse201 = {
    data: Entry;
    status: 201;
};
export type apiNotesAddNoteResponse204 = {
    data: void;
    status: 204;
};
export type apiNotesAddNoteResponseSuccess = (apiNotesAddNoteResponse201 | apiNotesAddNoteResponse204) & {
    headers: Headers;
};
export type apiNotesAddNoteResponse = (apiNotesAddNoteResponseSuccess);
export declare function createClient(options: ClientOptions): {
    history: {
        list: (user: string, params?: ApiHistoryListParams, options?: RequestInit) => Promise<apiHistoryListResponse>;
    };
    notes: {
        addNote: (entry: Entry, options?: RequestInit) => Promise<apiNotesAddNoteResponse>;
    };
};
