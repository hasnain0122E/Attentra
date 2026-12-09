/**
 * Minimal in-memory stand-in for the Prisma models the admin console uses.
 * Supports exactly the query shapes the admin modules issue.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */

type Row = Record<string, any>;

let seq = 0;
const id = () => `id_${++seq}`;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    const v = row[k];
    if (cond === null) return v === null || v === undefined;
    if (cond && typeof cond === "object" && !(cond instanceof Date) && !Array.isArray(cond)) {
      if ("startsWith" in cond) return typeof v === "string" && v.startsWith(cond.startsWith);
      if ("in" in cond) return cond.in.includes(v);
      if ("gt" in cond) return v > cond.gt;
      if ("not" in cond) return cond.not === null ? v !== null && v !== undefined : v !== cond.not;
      return false;
    }
    return v === cond;
  });
}

function pick(row: Row | undefined, select?: Row) {
  if (!row) return null;
  if (!select) return { ...row };
  const out: Row = {};
  for (const k of Object.keys(select)) out[k] = row[k];
  return out;
}

function model(defaults: () => Row = () => ({})) {
  const rows: Row[] = [];
  const uniqueWhere = (where: Row) => rows.find((r) => matches(r, where));
  return {
    rows,
    findUnique: async ({ where, select }: Row) => pick(uniqueWhere(where), select),
    findFirst: async ({ where, select }: Row = {}) => pick(rows.find((r) => matches(r, where)), select),
    findMany: async ({ where, select, orderBy }: Row = {}) => {
      let list = rows.filter((r) => matches(r, where));
      if (orderBy) {
        const [k, dir] = Object.entries(orderBy)[0] as [string, string];
        list = [...list].sort((a, b) => (a[k] > b[k] ? 1 : -1) * (dir === "desc" ? -1 : 1));
      }
      return list.map((r) => pick(r, select));
    },
    create: async ({ data }: Row) => {
      const row = { id: id(), ...defaults(), ...data };
      rows.push(row);
      return { ...row };
    },
    update: async ({ where, data }: Row) => {
      const row = uniqueWhere(where);
      if (!row) throw new Error("Record not found");
      Object.assign(row, data);
      return { ...row };
    },
    updateMany: async ({ where, data }: Row) => {
      const list = rows.filter((r) => matches(r, where));
      list.forEach((r) => Object.assign(r, data));
      return { count: list.length };
    },
    upsert: async ({ where, create, update }: Row) => {
      const row = uniqueWhere(where);
      if (row) {
        Object.assign(row, update);
        return { ...row };
      }
      const created = { id: id(), ...defaults(), ...create };
      rows.push(created);
      return { ...created };
    },
    deleteMany: async ({ where }: Row = {}) => {
      const keep = rows.filter((r) => !matches(r, where));
      const count = rows.length - keep.length;
      rows.splice(0, rows.length, ...keep);
      return { count };
    },
    count: async ({ where }: Row = {}) => rows.filter((r) => matches(r, where)).length,
  };
}

export function createFakeDb() {
  const db = {
    adminFactor: model(() => ({ confirmedAt: null, lastUsedStep: null, failedAttempts: 0, lockedUntil: null, recoveryHashes: [] })),
    adminSession: model(() => ({ revokedAt: null })),
    platformAdmin: model(),
    adminAuditLog: model(() => ({ at: new Date() })),
    appSetting: model(),
    routingArtifact: model(() => ({ updatedAt: new Date() })),
    $transaction: async (fn: any) => (typeof fn === "function" ? fn(db) : Promise.all(fn)),
  };
  return db;
}

export type FakeDb = ReturnType<typeof createFakeDb>;
