import { type DatabaseSync, type StatementSync } from 'node:sqlite';
import { type Cache, NoopCache } from 'drizzle-orm/cache/core';
import type { WithCacheConfig } from 'drizzle-orm/cache/core/types';
import { entityKind } from 'drizzle-orm/entity';
import { DefaultLogger, type Logger, NoopLogger } from 'drizzle-orm/logger';
import {
  type ExtractTablesWithRelations,
  type RelationalSchemaConfig,
  type TablesRelationalConfig,
  createTableRelationsHelpers,
  extractTablesRelationalConfig,
} from 'drizzle-orm/relations';
import { type Query, fillPlaceholders, sql } from 'drizzle-orm/sql';
import { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core/db';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core/dialect';
import { SQLiteTransaction } from 'drizzle-orm/sqlite-core';
import type { SelectedFieldsOrdered } from 'drizzle-orm/sqlite-core/query-builders/select.types';
import {
  type PreparedQueryConfig as PreparedQueryConfigBase,
  type SQLiteExecuteMethod,
  SQLitePreparedQuery,
  SQLiteSession,
  type SQLiteTransactionConfig,
} from 'drizzle-orm/sqlite-core/session';
import { Column, SQL, getTableName, is } from 'drizzle-orm';
import { Subquery } from 'drizzle-orm/subquery';
import type { DrizzleConfig } from 'drizzle-orm/utils';

export interface NodeSqliteRunResult {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
}

type PreparedQueryConfig = Omit<PreparedQueryConfigBase, 'statement' | 'run'>;

interface ValueDecoder {
  mapFromDriverValue(value: unknown): unknown;
}

function decoderFor(field: unknown): ValueDecoder {
  if (is(field, Column)) return field;
  if (is(field, SQL)) return (field as unknown as { decoder: ValueDecoder }).decoder;
  if (is(field, Subquery)) return (field._.sql as unknown as { decoder: ValueDecoder }).decoder;
  return (field as { sql: { decoder: ValueDecoder } }).sql.decoder;
}

function mapSelectedRow(
  fields: SelectedFieldsOrdered,
  row: unknown[],
  joinsNotNullableMap: Record<string, boolean> | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const nullifyMap: Record<string, string | false> = {};
  fields.forEach(({ path, field }, columnIndex) => {
    const decoder = decoderFor(field);
    let node = result;
    for (let i = 0; i < path.length; i += 1) {
      const chunk = path[i]!;
      if (i < path.length - 1) {
        if (!(chunk in node)) node[chunk] = {};
        node = node[chunk] as Record<string, unknown>;
      } else {
        const raw = row[columnIndex];
        const value = raw === null || raw === undefined ? null : decoder.mapFromDriverValue(raw);
        node[chunk] = value;
        if (joinsNotNullableMap && is(field, Column) && path.length === 2) {
          const objectName = path[0]!;
          const tableName = getTableName(field.table);
          if (!(objectName in nullifyMap)) {
            nullifyMap[objectName] = value === null ? tableName : false;
          } else if (typeof nullifyMap[objectName] === 'string' && nullifyMap[objectName] !== tableName) {
            nullifyMap[objectName] = false;
          }
        }
      }
    }
  });
  if (joinsNotNullableMap) {
    for (const [objectName, tableName] of Object.entries(nullifyMap)) {
      if (typeof tableName === 'string' && !joinsNotNullableMap[tableName]) {
        result[objectName] = null;
      }
    }
  }
  return result;
}



export type NodeSqliteDatabase<TSchema extends Record<string, unknown> = Record<string, never>> =
  BaseSQLiteDatabase<'sync', NodeSqliteRunResult, TSchema> & { $client: DatabaseSync };

function bindValue(value: unknown): null | number | bigint | string | Uint8Array {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  return value as null | number | bigint | string | Uint8Array;
}

export class NodeSqlitePreparedQuery<T extends PreparedQueryConfig = PreparedQueryConfig> extends SQLitePreparedQuery<{
  type: 'sync';
  run: NodeSqliteRunResult;
  all: T['all'];
  get: T['get'];
  values: T['values'];
  execute: T['execute'];
}> {
  static override readonly [entityKind]: string = 'NodeSqlitePreparedQuery';
  /** Set by SQLiteSelectBase._prepare() after prepareQuery(); base .d.ts omits this @internal field. */
  joinsNotNullableMap?: Record<string, boolean>;

  constructor(
    private readonly stmt: StatementSync,
    query: Query,
    private readonly logger: Logger,
    cache: Cache,
    queryMetadata: { type: 'select' | 'update' | 'delete' | 'insert'; tables: string[] } | undefined,
    cacheConfig: WithCacheConfig | undefined,
    private readonly fields: SelectedFieldsOrdered | undefined,
    executeMethod: SQLiteExecuteMethod,
    private readonly responseInArrayMode: boolean,
    private readonly customResultMapper?: (rows: unknown[][]) => unknown,
  ) {
    super('sync', executeMethod, query, cache, queryMetadata, cacheConfig);
  }

  private bindParams(placeholderValues?: Record<string, unknown>): Array<null | number | bigint | string | Uint8Array> {
    const filled = fillPlaceholders(this.query.params, placeholderValues ?? {});
    return filled.map(bindValue);
  }

  override run(placeholderValues?: Record<string, unknown>): NodeSqliteRunResult {
    const params = this.bindParams(placeholderValues);
    this.logger.logQuery(this.query.sql, params);
    return this.stmt.run(...params);
  }

  override all(placeholderValues?: Record<string, unknown>): T['all'] {
    const { fields, customResultMapper, query, logger, stmt } = this;
    if (!fields && !customResultMapper) {
      const params = this.bindParams(placeholderValues);
      logger.logQuery(query.sql, params);
      stmt.setReturnArrays(false);
      const rows = stmt.all(...params);
      return rows.map((row) => ({ ...(row as Record<string, unknown>) })) as T['all'];
    }
    const rows = this.values(placeholderValues) as unknown[][];
    if (customResultMapper) return customResultMapper(rows) as T['all'];
    if (!fields) return [] as unknown as T['all'];
    return rows.map((row) => mapSelectedRow(fields, row, this.joinsNotNullableMap)) as T['all'];
  }

  override get(placeholderValues?: Record<string, unknown>): T['get'] {
    const params = this.bindParams(placeholderValues);
    this.logger.logQuery(this.query.sql, params);
    const { fields, stmt, customResultMapper } = this;
    if (!fields && !customResultMapper) {
      stmt.setReturnArrays(false);
      const row = stmt.get(...params);
      return (row ? { ...(row as Record<string, unknown>) } : undefined) as T['get'];
    }
    stmt.setReturnArrays(true);
    const row = stmt.get(...params) as unknown[] | undefined;
    if (!row) return undefined as T['get'];
    if (customResultMapper) return customResultMapper([row]) as T['get'];
    if (!fields) return undefined as T['get'];
    return mapSelectedRow(fields, row, this.joinsNotNullableMap) as T['get'];
  }

  override values(placeholderValues?: Record<string, unknown>): T['values'] {
    const params = this.bindParams(placeholderValues);
    this.logger.logQuery(this.query.sql, params);
    this.stmt.setReturnArrays(true);
    return this.stmt.all(...params) as T['values'];
  }

  /** @internal */
  isResponseInArrayMode(): boolean {
    return this.responseInArrayMode;
  }
}

export class NodeSqliteTransaction<
  TFullSchema extends Record<string, unknown>,
  TSchema extends TablesRelationalConfig,
> extends SQLiteTransaction<'sync', NodeSqliteRunResult, TFullSchema, TSchema> {
  static override readonly [entityKind]: string = 'NodeSqliteTransaction';
  private readonly txDialect: SQLiteSyncDialect;
  private readonly txSession: SQLiteSession<'sync', NodeSqliteRunResult, TFullSchema, TSchema>;
  private readonly txSchema: RelationalSchemaConfig<TSchema> | undefined;
  private readonly txDepth: number;

  constructor(
    dialect: SQLiteSyncDialect,
    session: SQLiteSession<'sync', NodeSqliteRunResult, TFullSchema, TSchema>,
    schema: RelationalSchemaConfig<TSchema> | undefined,
    depth = 0,
  ) {
    super('sync', dialect, session, schema, depth);
    this.txDialect = dialect;
    this.txSession = session;
    this.txSchema = schema;
    this.txDepth = depth;
  }

  override transaction<T>(transaction: (tx: NodeSqliteTransaction<TFullSchema, TSchema>) => T): T {
    const savepointName = `sp${this.txDepth}`;
    const tx = new NodeSqliteTransaction<TFullSchema, TSchema>(
      this.txDialect,
      this.txSession,
      this.txSchema,
      this.txDepth + 1,
    );
    this.txSession.run(sql.raw(`SAVEPOINT ${savepointName}`));
    try {
      const result = transaction(tx);
      this.txSession.run(sql.raw(`RELEASE SAVEPOINT ${savepointName}`));
      return result;
    } catch (error) {
      try {
        this.txSession.run(sql.raw(`ROLLBACK TO SAVEPOINT ${savepointName}`));
        this.txSession.run(sql.raw(`RELEASE SAVEPOINT ${savepointName}`));
      } catch {
        // Keep the original domain/constraint error.
      }
      throw error;
    }
  }
}

export class NodeSqliteSession<
  TFullSchema extends Record<string, unknown>,
  TSchema extends TablesRelationalConfig,
> extends SQLiteSession<'sync', NodeSqliteRunResult, TFullSchema, TSchema> {
  static override readonly [entityKind]: string = 'NodeSqliteSession';
  private readonly logger: Logger;
  private readonly cache: Cache;
  private readonly syncDialect: SQLiteSyncDialect;

  constructor(
    private readonly client: DatabaseSync,
    dialect: SQLiteSyncDialect,
    private readonly schema: RelationalSchemaConfig<TSchema> | undefined,
    options: { logger?: Logger; cache?: Cache } = {},
  ) {
    super(dialect);
    this.syncDialect = dialect;
    this.logger = options.logger ?? new NoopLogger();
    this.cache = options.cache ?? new NoopCache();
  }

  override prepareQuery<T extends Omit<PreparedQueryConfig, 'run'>>(
    query: Query,
    fields: SelectedFieldsOrdered | undefined,
    executeMethod: SQLiteExecuteMethod,
    isResponseInArrayMode: boolean,
    customResultMapper?: (rows: unknown[][]) => unknown,
    queryMetadata?: { type: 'select' | 'update' | 'delete' | 'insert'; tables: string[] },
    cacheConfig?: WithCacheConfig,
  ): NodeSqlitePreparedQuery<T> {
    const stmt = this.client.prepare(query.sql);
    return new NodeSqlitePreparedQuery<T>(
      stmt,
      query,
      this.logger,
      this.cache,
      queryMetadata,
      cacheConfig,
      fields,
      executeMethod,
      isResponseInArrayMode,
      customResultMapper,
    );
  }

  override transaction<T>(
    transaction: (tx: NodeSqliteTransaction<TFullSchema, TSchema>) => T,
    config: SQLiteTransactionConfig = {},
  ): T {
    const tx = new NodeSqliteTransaction<TFullSchema, TSchema>(this.syncDialect, this, this.schema, 0);
    const behavior = config.behavior ?? 'immediate';
    const begin =
      behavior === 'exclusive' ? 'BEGIN EXCLUSIVE' : behavior === 'deferred' ? 'BEGIN DEFERRED' : 'BEGIN IMMEDIATE';
    this.client.exec(begin);
    try {
      const result = transaction(tx);
      this.client.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.client.exec('ROLLBACK');
      } catch {
        // Preserve original error; caller receives the true failure cause.
      }
      throw error;
    }
  }
}

export function drizzleNodeSqlite<TSchema extends Record<string, unknown> = Record<string, never>>(
  client: DatabaseSync,
  config: DrizzleConfig<TSchema> = {},
): NodeSqliteDatabase<TSchema> {
  type Relational = ExtractTablesWithRelations<TSchema>;
  const dialect = new SQLiteSyncDialect({ casing: config.casing });
  const logger = config.logger === true ? new DefaultLogger() : config.logger === false ? undefined : config.logger;
  let relationalSchema: RelationalSchemaConfig<Relational> | undefined;
  if (config.schema) {
    const tablesConfig = extractTablesRelationalConfig(config.schema, createTableRelationsHelpers);
    relationalSchema = {
      fullSchema: config.schema,
      schema: tablesConfig.tables as unknown as Relational,
      tableNamesMap: tablesConfig.tableNamesMap,
    };
  }
  const session = new NodeSqliteSession<TSchema, Relational>(
    client,
    dialect,
    relationalSchema,
    logger ? { logger } : {},
  );
  class Database extends BaseSQLiteDatabase<'sync', NodeSqliteRunResult, TSchema> {
    static override readonly [entityKind]: string = 'NodeSqliteDatabase';
  }
  const db = new Database('sync', dialect, session, relationalSchema) as NodeSqliteDatabase<TSchema>;
  db.$client = client;
  return db;
}
