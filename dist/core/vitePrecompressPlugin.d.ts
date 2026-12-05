/**
 * packages/auditor/src/core/vitePrecompressPlugin.ts
 *
 * CANONICAL VITE+ PRECOMPRESSION PLUGIN (Node.js 26+ Native)
 * Generates companion .br (Brotli Q11) and .gz (Gzip L9) static assets in dist/
 * with zero third-party dependencies, multi-server configuration scaffolding
 * (Nginx, Apache .htaccess, Caddy), and concise UnifiedTheme reporting.
 */
import { Plugin } from "vite-plus";
import { AuditVitePlusPrecompressConfig } from "./auditConfigTypes.js";
export declare const COMPRESSIBLE_EXTENSIONS: readonly [".js", ".mjs", ".cjs", ".css", ".html", ".wasm", ".svg", ".json", ".ico", ".txt", ".webmanifest"];
export type CompressibleExtension = (typeof COMPRESSIBLE_EXTENSIONS)[number];
export declare function isCompressibleExtension(ext: string): ext is CompressibleExtension;
export type VitePrecompressOptions = Partial<AuditVitePlusPrecompressConfig>;
/**
 * Builds canonical Apache .htaccess directives for serving precompressed .br and .gz assets
 * with correct MIME types, Content-Encoding, Vary headers, and SPA routing.
 */
export declare function buildApacheHtaccess(spa?: boolean): string;
/**
 * Builds canonical Nginx configuration snippet for precompressed assets.
 */
export declare function buildNginxConfigSnippet(): string;
/**
 * Builds canonical Caddyfile snippet for precompressed assets.
 */
export declare function buildCaddyConfigSnippet(): string;
/**
 * Canonical Vite Plugin for zero-dependency Brotli & Gzip static precompression.
 */
export declare function vitePrecompressPlugin(userOptions?: VitePrecompressOptions): Plugin;