declare module 'fonteditor-core' {
  export const woff2: {
    init: (wasmUrl?: string) => Promise<void>;
    isInited?: () => boolean;
  };
  export class Font {
    static create(
      buffer: ArrayBuffer | Uint8Array,
      options?: { type?: string; hinting?: boolean; compound2simple?: boolean }
    ): Font;
    write(options?: { type?: string; hinting?: boolean; toBuffer?: boolean }): ArrayBuffer | Uint8Array | string;
    get(): {
      name?: { fontFamily?: string; fullName?: string };
      glyf?: unknown[];
    };
  }
}


declare module 'sql.js' {
  interface QueryExecResult {
    columns: string[];
    values: unknown[][];
  }
  interface Statement {
    run(values?: unknown[]): void;
    free(): void;
  }
  class Database {
    constructor(data?: ArrayLike<number> | Buffer | null);
    exec(sql: string): QueryExecResult[];
    run(sql: string): void;
    prepare(sql: string): Statement;
    export(): Uint8Array;
    close(): void;
  }
  interface SqlJsStatic {
    Database: typeof Database;
  }
  export default function initSqlJs(config?: {
    locateFile?: (file: string) => string;
  }): Promise<SqlJsStatic>;
}
