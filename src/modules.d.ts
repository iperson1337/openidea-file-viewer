declare module "xlsx/dist/cpexcel.full.mjs";
declare module "sql.js" {
  interface Statement {
    getColumnNames(): string[];
    step(): boolean;
    get: unknown;
  }
  interface Database {
    iterateStatements(sql: string): Iterable<Statement>;
    close(): void;
  }
  export default function initSqlJs(options: { locateFile(): string }): Promise<{
    Database: new (bytes: Uint8Array) => Database;
  }>;
}
