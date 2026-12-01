export declare const ORIGINS: { fonts: string[]; logos: string[]; models: string[] };
export declare function inlineScriptHashes(htmlDocuments: string[]): string[];
export declare function contentSecurityPolicy(scriptHashes: string[]): string;
export declare function staticWebAppConfig(scriptHashes: string[]): {
	globalHeaders: Record<string, string>;
	routes: Array<{ route: string; headers: Record<string, string> }>;
	mimeTypes: Record<string, string>;
	responseOverrides: Record<string, { rewrite: string }>;
};
