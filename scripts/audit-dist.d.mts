export declare const REQUIRED_DIST_FILES: readonly string[];

export declare function isNodeBuiltinSpecifier(specifier: string): boolean;

export declare function analyzeJsSource(
  source: string,
  filePath?: string,
): {
  readonly specifiers: string[];
  readonly forbiddenNodeSpecifiers: string[];
  readonly forbiddenProcessEnv: string[];
  readonly webhooksForbiddenMatches: string[];
};

export declare function analyzeDtsSource(
  source: string,
  filePath?: string,
): {
  readonly hasAny: boolean;
  readonly anyCount: number;
};

export declare function auditWebhooksTransitiveIsolation(
  entryFiles: readonly string[],
  rootDir?: string,
): {
  readonly auditedWebhookFiles: number;
  readonly errors: string[];
};

export declare function auditDist(rootDir?: string): {
  readonly ok: boolean;
  readonly errors: string[];
  readonly auditedWebhookFiles: number;
};
