export interface StoredAuth {
    headers: Record<string, string>;
    expiresAt: number | null;
    obtainedAt: string;
}
export interface StoredCredential {
    v: 2;
    server: string;
    accountId: string;
    displayName: string | null;
    accountToken: string;
    ttlSeconds: number;
    auth: StoredAuth | null;
    savedAt: string;
}
export declare class CredentialError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
export declare function defaultHome(): string;
export declare class CredentialStore {
    private readonly home;
    private readonly keyPath;
    private readonly filePath;
    constructor(home?: string);
    get paths(): {
        key: string;
        file: string;
    };
    /** Read credentials; a missing file returns null (not an error) */
    load(): StoredCredential | null;
    /** Atomic write (tmp + rename), creating the file with 0600 */
    save(credential: StoredCredential): void;
    /** Sign out / reset: delete the credential file, keep the key (when switching users call reset to delete the key too) */
    clear(alsoKey?: boolean): void;
    private ensureKey;
    private readKey;
}
