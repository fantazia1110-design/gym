import { sql } from 'drizzle-orm';
import { integer, text } from 'drizzle-orm/sqlite-core';

export const idColumn = () => text('id').primaryKey();
export const isoNow = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
export const createdAt = () => text('created_at').notNull().default(isoNow);
export const updatedAt = () => text('updated_at').notNull().default(isoNow);
export const money = (name: string, defaultValue = 0) => integer(name).notNull().default(defaultValue);
export const bool = (name: string, defaultValue = false) => integer(name, { mode: 'boolean' }).notNull().default(defaultValue);
export const currency = (name = 'currency_code') => text(name).notNull().default('EGP');
export const jsonText = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();
