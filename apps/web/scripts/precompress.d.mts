export declare function brotli(bytes: Uint8Array): Buffer;
export declare function gzip(bytes: Uint8Array): Buffer;
export declare function wasmFiles(dir: string): string[];
export declare function precompress(dir: string): Array<{ path: string; original: number; br: number; gz: number }>;
