/**
 * File group (F1–F3): raw body upload, authenticated download, delete.
 *
 * Differences from the old castboard (as per the protocol):
 *  - Upload is **raw `application/octet-stream` + `X-File-Name` (percent-encoded)**,
 *    no more hand-built multipart; `contentType` is only used for local hints, the protocol only accepts octet-stream;
 *  - The server **stores no file metadata table**, so `fileName`/`size`/`sha256` are returned only in the **upload response**;
 *  - Download only needs signed headers (no resource-level authorization); `downloadPublic()` is an alias of `download()` (the protocol has no anonymous endpoint, D14).
 */
import type { CastboardTransport } from './transport.js';
import { type CastboardResult } from './result.js';
import type { CastboardFileInfo } from './types.js';
export interface CastboardFileUploadInput {
    /** Filename (protocol requires ≤255; percent-encoded into the header after UTF-8 encoding) */
    name: string;
    data: string | Uint8Array;
    /** Local hint only; the protocol accepts only `application/octet-stream` */
    contentType?: string;
    /** Optional: 64-char lowercase hex; when given, the server computes while writing and compares (mismatch → 400 sha256_mismatch) */
    sha256?: string;
}
export declare class CastboardFileApi {
    private readonly transport;
    constructor(transport: CastboardTransport);
    /** F1 `POST /files`: upload (returns `fileId` and other metadata; the server keeps no records before the original name) */
    upload(input: CastboardFileUploadInput): Promise<CastboardResult<CastboardFileInfo>>;
    /** F2 `GET /files/{fileId}`: authenticated download (returns a Buffer; no overall timeout for large files) */
    download(fileId: string): Promise<CastboardResult<Buffer>>;
    /** Alias of F2: **the protocol has no anonymous download endpoint** (D14); behaves exactly like `download()` */
    downloadPublic(fileId: string): Promise<CastboardResult<Buffer>>;
    /** F3 `DELETE /files/{fileId}`: delete (administrator; clears attachment references first, idempotent) */
    remove(fileId: string): Promise<CastboardResult<void>>;
    private checkFileId;
}
