/**
 * Environment and instance discovery: **the lookup chain is uniformly "explicit argument > environment variable > config.json > default"**.
 *
 * Two file contracts (neither is written by this package; this package "reads someone else's"):
 *  - `$DSH_TEAMWORK_DATA ?? ($DSH_TEAMWORK_HOME ?? ~/.dsh/storages/teamwork)/server/config.json`
 *    — same source as `src/server/config.ts`; after the server changes ports, the local SDK follows automatically.
 *  - `~/.dsh/storages/webide/.local.device.json` + `{ host, port }`
 *    — written by dsh-webide; **uses only `os.homedir()`** (it does not read `DSH_HOME`; honoring it here would actually fail to find the file).
 *
 * Cache strategy: identity files use `path + mtimeMs` two-key invalidation; a bad file is parsed only once
 * (this is the 🟡 hot-path case; the right treatment is caching, not mechanically going async).
 *
 * Docs: `docs/design/castboard-sdk-design.zh.md` §4 / §12
 */
import { type NetworkInterfaceInfo } from 'node:os';
/** Protocol prefix (configured via config.json `prefix` / options.prefix; default /dsh-teamwork/v1) */
export declare const DEFAULT_PREFIX = "/dsh-teamwork/v1";
/** Server default port (`src/server/config.ts` DEFAULTS.port) */
export declare const DEFAULT_SERVER_PORT = 3939;
/** Server default host */
export declare const DEFAULT_SERVER_HOST = "127.0.0.1";
export interface CastboardDeviceIdentity {
    ip: string;
    port?: number;
    source: 'identity-file' | 'local-ip';
}
/** `$DSH_TEAMWORK_HOME` (credential directory; default `~/.dsh/storages/teamwork`) */
export declare function teamworkHome(): string;
/** Server data directory (`DSH_TEAMWORK_DATA` takes precedence; consistent with `src/server/config.ts`) */
export declare function teamworkDataDir(): string;
/** Read `domain` from `<dataDir>/config.json` (compatible with legacy `host`/`port`; any failure is treated as "absent", never throws) */
export declare function readServerConfig(): {
    domain: string | null;
    host: string | null;
    port: number | null;
    localServiceRestart: boolean;
};
export interface BaseUrlOptions {
    baseUrl?: string;
    host?: string;
    port?: number;
    prefix?: string;
}
export type BaseUrlResolution = {
    ok: true;
    value: string;
} | {
    ok: false;
    reason: string;
    value: string;
};
/** Fill in the prefix and default port, and validate the prefix (the prefix is part of the contract; do not guess) */
export declare function normalizeBaseUrl(raw: string, prefix?: string): BaseUrlResolution;
/**
 * Resolve baseUrl (including the `/dsh-teamwork/v1` prefix).
 *
 * Priority: `baseUrl` > `host`+`port` > `DSH_TEAMWORK_URL` > `DSH_TEAMWORK_HOST`/`_PORT` >
 *         `<dataDir>/config.json` > `127.0.0.1:3939`
 */
export declare function teamworkBaseUrl(options?: BaseUrlOptions): BaseUrlResolution;
/** Identity file path (`DSH_TEAMWORK_DEVICE_FILE` > `~/.dsh/storages/webide/.local.device.json`) */
export declare function teamworkDeviceFile(): string;
/**
 * Pick the one that looks most like the "local LAN address" from an interface table.
 *
 * Kept as a pure function so it can be tested: when a proxy is on, an extra `198.18.0.1` appears
 * in the table, and `os.networkInterfaces()` enumeration order is not guaranteed, so the previous
 * "take the first" implementation ended up writing the proxy's fake IP as the device identity.
 *
 * Ranking: private ranges first (192.168 > 10 > 172.16/12); within the same range, physical
 * adapters outrank virtual ones.
 *
 * @param interfaces - `os.networkInterfaces()` return value (injectable for testing).
 * @returns the chosen IPv4; falls back to `127.0.0.1` when none is usable.
 */
export declare function pickLocalIp(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string;
/**
 * Local external IPv4: private LAN addresses first; proxy fake IP ranges excluded; falls back to `127.0.0.1` if none.
 *
 * In-process cache: adapter changes (joining Wi-Fi, toggling proxy) require a process restart to be reflected, consistent with the previous behavior.
 */
export declare function getLocalIp(): string;
/** Clear the cache (for tests; not called on production paths). */
export declare function resetLocalIpCache(): void;
/** Port fallback chain: `DSH_TEAMWORK_PORT` > `DSH_PORT` > `PORT` > identity file */
export declare function teamworkPort(): number | undefined;
/** Local external identity: `CASTBOARD_*`-style environment variables > identity file > local adapters */
export declare function teamworkDeviceIdentity(): CastboardDeviceIdentity;
export declare function teamworkIp(): string;
/** Current device instance: `getLocalIp():3080` (local IPv4 + fixed port). */
export declare function mineInstance(): string;
/** Instance identifier: `DSH_TEAMWORK_INSTANCE` > `ip:port` > `ip` */
export declare function teamworkInstanceName(): string;
/** Default reported value for `device.sync()` */
export declare function teamworkDefaultDevice(): {
    host: string;
    os: string;
    port?: number;
};
/** Local account fallback (normally identity comes from the session; this is only for the composite layer) */
export declare function teamworkUserId(): string | undefined;
/** Reset in-process caches (for tests) */
export declare function resetEnvCache(): void;
/** @deprecated use `teamworkBaseUrl()` */
export declare function castboardBaseUrl(): string;
/** @deprecated use `teamworkDeviceFile()` */
export declare const castboardDeviceFile: typeof teamworkDeviceFile;
/** @deprecated use `teamworkDeviceIdentity()` */
export declare const castboardDeviceIdentity: typeof teamworkDeviceIdentity;
/** @deprecated use `teamworkIp()` */
export declare const castboardIp: typeof teamworkIp;
/** @deprecated use `teamworkInstanceName()` */
export declare const castboardInstanceName: typeof teamworkInstanceName;
/** @deprecated use `teamworkUserId()` */
export declare const castboardUserId: typeof teamworkUserId;
/** @deprecated use `teamworkDefaultDevice()` */
export declare const castboardDefaultDevice: typeof teamworkDefaultDevice;
/** Check whether a path exists (an absolute path after `resolve`; for tests and diagnostics) */
export declare function existsResolved(path: string): boolean;
