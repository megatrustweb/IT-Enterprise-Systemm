import { randomUUID } from "crypto";
import mysql, { Pool, ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { resolveCallCenterAgentProfile } from "@/lib/call-center-agents";

export type CrmModuleKey = "accounts" | "contacts" | "leads" | "opportunities";

export type CrmRecord = {
  id: string;
  module: CrmModuleKey;
  attributes: Record<string, unknown>;
  raw?: unknown;
};

export const NOURA_SUITECRM_USER_ID = "1b486929-d514-01ae-0141-6a36a5c7e935";

export function resolveSuiteCrmAssignedUserId(
  sessionUsername?: string | null,
  explicitSuiteCrmUserId?: string | null,
) {
  const mappedProfile = resolveCallCenterAgentProfile({ username: sessionUsername });
  if (mappedProfile.suiteCrmUserId) return mappedProfile.suiteCrmUserId;

  const explicitId = String(explicitSuiteCrmUserId || "").trim();
  if (explicitId) return explicitId;

  return null;
}

export function resolveSuiteCrmAssignedUserIds(
  sessionUsername?: string | null,
  explicitSuiteCrmUserId?: string | null,
) {
  const mappedProfile = resolveCallCenterAgentProfile({ username: sessionUsername });
  const ids = [
    mappedProfile.suiteCrmUserId,
    ...(mappedProfile.suiteCrmAssignedAliases || []),
    explicitSuiteCrmUserId,
  ]
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  return Array.from(new Set(ids));
}

type DbModuleConfig = {
  table: string;
  defaultSelect: string[];
  writableFields: string[];
};

const moduleConfig: Record<CrmModuleKey, DbModuleConfig> = {
  accounts: {
    table: "accounts",
    defaultSelect: [
      "id",
      "name",
      "account_type",
      "industry",
      "phone_office",
      "billing_address_city",
      "date_entered",
      "assigned_user_id",
      "deleted",
    ],
    writableFields: [
      "name",
      "account_type",
      "industry",
      "phone_office",
      "billing_address_city",
      "assigned_user_id",
      "description",
    ],
  },
  contacts: {
    table: "contacts",
    defaultSelect: [
      "id",
      "first_name",
      "last_name",
      "title",
      "department",
      "lead_source",
      "phone_work",
      "phone_mobile",
      "primary_address_city",
      "date_entered",
      "assigned_user_id",
      "deleted",
    ],
    writableFields: [
      "first_name",
      "last_name",
      "title",
      "department",
      "lead_source",
      "phone_work",
      "phone_mobile",
      "primary_address_city",
      "assigned_user_id",
      "description",
    ],
  },
  leads: {
    table: "leads",
    defaultSelect: [
      "id",
      "first_name",
      "last_name",
      "status",
      "lead_source",
      "phone_mobile",
      "phone_work",
      "phone_home",
      "phone_other",
      "primary_address_city",
      "description",
      "date_entered",
      "assigned_user_id",
      "deleted",
    ],
    writableFields: [
      "first_name",
      "last_name",
      "status",
      "lead_source",
      "phone_mobile",
      "phone_work",
      "phone_home",
      "phone_other",
      "primary_address_city",
      "assigned_user_id",
      "description",
    ],
  },
  opportunities: {
    table: "opportunities",
    defaultSelect: [
      "id",
      "name",
      "sales_stage",
      "amount",
      "date_closed",
      "date_entered",
      "assigned_user_id",
      "deleted",
    ],
    writableFields: [
      "name",
      "sales_stage",
      "amount",
      "date_closed",
      "assigned_user_id",
      "description",
      "lead_source",
      "opportunity_type",
    ],
  },
};

let pool: Pool | null = null;
const columnCache = new Map<string, Set<string>>();

export function normalizeCrmModule(module: string): CrmModuleKey {
  const normalized = module.toLowerCase().trim();
  if (["accounts", "contacts", "leads", "opportunities"].includes(normalized)) {
    return normalized as CrmModuleKey;
  }

  throw new Error(`Unsupported CRM module: ${module}`);
}

function getPool() {
  if (pool) return pool;

  pool = mysql.createPool({
    host: process.env.CRM_DB_HOST || "5.9.246.221",
    port: Number(process.env.CRM_DB_PORT || 3306),
    user: process.env.CRM_DB_USER || "suitecrm_user",
    password: process.env.CRM_DB_PASS || "",
    database: process.env.CRM_DB_NAME || "suitecrm",
    waitForConnections: true,
    connectionLimit: 8,
    enableKeepAlive: true,
    namedPlaceholders: false,
  });

  return pool;
}

function quoteIdentifier(identifier: string) {
  return `\`${identifier.replace(/`/g, "``")}\``;
}

function qualifyColumns(alias: string, columns: string[]) {
  return columns.map((column) => `${alias}.${quoteIdentifier(column)} as ${quoteIdentifier(column)}`);
}

async function getTableColumns(table: string) {
  const cached = columnCache.get(table);
  if (cached) return cached;

  const [rows] = await getPool().query<RowDataPacket[]>(`SHOW COLUMNS FROM ${quoteIdentifier(table)}`);
  const columns = new Set(rows.map((row) => String(row.Field)));
  columnCache.set(table, columns);
  return columns;
}

function normalizeRow(module: CrmModuleKey, row: Record<string, unknown>): CrmRecord {
  const firstName = String(row.first_name || "");
  const lastName = String(row.last_name || "");
  const fullName = `${firstName} ${lastName}`.trim();
  const attributes = {
    ...row,
    name: row.name || fullName,
    phone: row.phone_mobile || row.phone_work || row.phone_office || "",
    city: row.primary_address_city || row.billing_address_city || "",
  };

  return {
    id: String(row.id),
    module,
    attributes,
    raw: row,
  };
}

function cleanAttributes(attributes: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(attributes).filter(([, value]) => value !== undefined && value !== null),
  );
}

export async function testCrmDbConnection() {
  const [rows] = await getPool().query<RowDataPacket[]>("select 1 as ok");
  return {
    ok: rows[0]?.ok === 1,
    host: process.env.CRM_DB_HOST || "5.9.246.221",
    database: process.env.CRM_DB_NAME || "suitecrm",
  };
}

type CrmDbScopeOptions = {
  assignedUserId?: string | null;
  assignedUserIds?: string[];
};

function buildWhereClause(
  columns: Set<string>,
  assignedUserId?: string | null,
  assignedUserIds?: string[],
) {
  const whereParts: string[] = [];
  const params: unknown[] = [];

  if (columns.has("deleted")) {
    whereParts.push(`c.${quoteIdentifier("deleted")} = 0`);
  }

  const scopedUserIds = Array.from(
    new Set([
      String(assignedUserId || "").trim(),
      ...(assignedUserIds || []).map((id) => String(id || "").trim()),
    ].filter(Boolean)),
  );

  if (scopedUserIds.length && columns.has("assigned_user_id")) {
    if (scopedUserIds.length === 1) {
      whereParts.push(`c.${quoteIdentifier("assigned_user_id")} = ?`);
      params.push(scopedUserIds[0]);
    } else {
      whereParts.push(
        `c.${quoteIdentifier("assigned_user_id")} in (${scopedUserIds.map(() => "?").join(", ")})`,
      );
      params.push(...scopedUserIds);
    }
  }

  return {
    clause: whereParts.length ? `where ${whereParts.join(" and ")}` : "",
    params,
  };
}

export async function fetchCrmDbModule(module: CrmModuleKey, limit = 100, options: CrmDbScopeOptions = {}) {
  const config = moduleConfig[module];
  const columns = await getTableColumns(config.table);
  const selectColumns = config.defaultSelect.filter((column) => columns.has(column));
  const whereClause = buildWhereClause(columns, options.assignedUserId, options.assignedUserIds);
  const orderClause = columns.has("date_entered") ? `order by c.${quoteIdentifier("date_entered")} desc` : "";
  const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 2000);
  const accountsColumns = await getTableColumns("accounts").catch(() => new Set<string>());
  const hasAccountName = accountsColumns.has("name");
  const contactsBridgeColumns = await getTableColumns("accounts_contacts").catch(() => new Set<string>());
  const opportunitiesBridgeColumns = await getTableColumns("accounts_opportunities").catch(
    () => new Set<string>(),
  );

  if (
    module === "contacts" &&
    hasAccountName &&
    contactsBridgeColumns.has("contact_id") &&
    contactsBridgeColumns.has("account_id")
  ) {
    const [rows] = await getPool().query<RowDataPacket[]>(
      `
        select ${qualifyColumns("c", selectColumns).join(", ")},
               a.${quoteIdentifier("name")} as ${quoteIdentifier("account_name")}
        from ${quoteIdentifier(config.table)} c
        left join ${quoteIdentifier("accounts_contacts")} ac
          on ac.${quoteIdentifier("contact_id")} = c.${quoteIdentifier("id")}
          and ac.${quoteIdentifier("deleted")} = 0
        left join ${quoteIdentifier("accounts")} a
          on a.${quoteIdentifier("id")} = ac.${quoteIdentifier("account_id")}
          and a.${quoteIdentifier("deleted")} = 0
        ${whereClause.clause}
        ${orderClause}
        limit ?
      `,
      [...whereClause.params, safeLimit],
    );

    const records = rows.map((row) => normalizeRow(module, row as Record<string, unknown>));

    return {
      module,
      table: config.table,
      records,
      fetchedAt: new Date().toISOString(),
      source: "suitecrm-mariadb-direct",
    };
  }

  if (
    module === "opportunities" &&
    hasAccountName &&
    opportunitiesBridgeColumns.has("opportunity_id") &&
    opportunitiesBridgeColumns.has("account_id")
  ) {
    const [rows] = await getPool().query<RowDataPacket[]>(
      `
        select ${qualifyColumns("c", selectColumns).join(", ")},
               a.${quoteIdentifier("name")} as ${quoteIdentifier("account_name")}
        from ${quoteIdentifier(config.table)} c
        left join ${quoteIdentifier("accounts_opportunities")} ao
          on ao.${quoteIdentifier("opportunity_id")} = c.${quoteIdentifier("id")}
          and ao.${quoteIdentifier("deleted")} = 0
        left join ${quoteIdentifier("accounts")} a
          on a.${quoteIdentifier("id")} = ao.${quoteIdentifier("account_id")}
          and a.${quoteIdentifier("deleted")} = 0
        ${whereClause.clause}
        ${orderClause}
        limit ?
      `,
      [...whereClause.params, safeLimit],
    );

    const records = rows.map((row) => normalizeRow(module, row as Record<string, unknown>));

    return {
      module,
      table: config.table,
      records,
      fetchedAt: new Date().toISOString(),
      source: "suitecrm-mariadb-direct",
    };
  }

  const [rows] = await getPool().query<RowDataPacket[]>(
    `
      select ${qualifyColumns("c", selectColumns).join(", ")}
      from ${quoteIdentifier(config.table)} c
      ${whereClause.clause}
      ${orderClause}
      limit ?
    `,
    [...whereClause.params, safeLimit],
  );

  const records = rows.map((row) => normalizeRow(module, row as Record<string, unknown>));

  return {
    module,
    table: config.table,
    records,
    fetchedAt: new Date().toISOString(),
    source: "suitecrm-mariadb-direct",
  };
}

export type CallCenterRevenueRow = {
  assignedUserId: string;
  total: number;
  deals: number;
};

export type ModerationSaleRow = {
  assignedUserId: string;
  product: string;
  amount: number;
  deals: number;
};

/**
 * Closed-Won opportunities tagged as Moderation, grouped by agent + product.
 * The product is taken from the opportunity name's leading "Product — ..." part.
 */
export async function fetchModerationSales(
  period: "today" | "month" | "all" = "all",
): Promise<ModerationSaleRow[]> {
  const columns = await getTableColumns("opportunities");
  if (!columns.has("sales_stage") || !columns.has("amount") || !columns.has("assigned_user_id")) {
    return [];
  }

  const whereParts = [
    `${quoteIdentifier("sales_stage")} = 'Closed Won'`,
    `${quoteIdentifier("lead_source")} = 'Moderation'`,
  ];
  if (columns.has("deleted")) whereParts.push(`${quoteIdentifier("deleted")} = 0`);
  if (period !== "all" && columns.has("date_closed")) {
    whereParts.push(
      period === "today"
        ? `${quoteIdentifier("date_closed")} = CURDATE()`
        : `${quoteIdentifier("date_closed")} >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`,
    );
  }

  const [rows] = await getPool().query<RowDataPacket[]>(
    `
      select ${quoteIdentifier("assigned_user_id")} as assigned_user_id,
             ${quoteIdentifier("name")} as name,
             ${quoteIdentifier("amount")} as amount
      from ${quoteIdentifier("opportunities")}
      where ${whereParts.join(" and ")}
    `,
  );

  // Aggregate by agent + product (product = the part before " — " in the name).
  const map = new Map<string, ModerationSaleRow>();
  for (const row of rows) {
    const assignedUserId = String(row.assigned_user_id || "");
    const rawName = String(row.name || "");
    const product = (rawName.split(" — ")[0] || "غير محدد").trim();
    const amount = Number(row.amount || 0);
    const key = `${assignedUserId}::${product}`;
    const existing = map.get(key);
    if (existing) {
      existing.amount += amount;
      existing.deals += 1;
    } else {
      map.set(key, { assignedUserId, product, amount, deals: 1 });
    }
  }
  return [...map.values()];
}

/**
 * Sum of Closed-Won opportunity amounts grouped by assigned agent —
 * the real money the call center brought in. period: today | month | all.
 */
export async function fetchCallCenterRevenue(
  period: "today" | "month" | "all" = "month",
): Promise<CallCenterRevenueRow[]> {
  const columns = await getTableColumns("opportunities");
  if (!columns.has("sales_stage") || !columns.has("amount") || !columns.has("assigned_user_id")) {
    return [];
  }

  const whereParts = [`${quoteIdentifier("sales_stage")} = 'Closed Won'`];
  if (columns.has("deleted")) whereParts.push(`${quoteIdentifier("deleted")} = 0`);

  if (period !== "all" && columns.has("date_closed")) {
    if (period === "today") {
      whereParts.push(`${quoteIdentifier("date_closed")} = CURDATE()`);
    } else {
      whereParts.push(
        `${quoteIdentifier("date_closed")} >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`,
      );
    }
  }

  const [rows] = await getPool().query<RowDataPacket[]>(
    `
      select ${quoteIdentifier("assigned_user_id")} as assigned_user_id,
             sum(${quoteIdentifier("amount")}) as total,
             count(*) as deals
      from ${quoteIdentifier("opportunities")}
      where ${whereParts.join(" and ")}
      group by ${quoteIdentifier("assigned_user_id")}
    `,
  );

  return rows.map((row) => ({
    assignedUserId: String(row.assigned_user_id || ""),
    total: Number(row.total || 0),
    deals: Number(row.deals || 0),
  }));
}

export type SuiteCrmUser = {
  id: string;
  user_name: string;
  first_name: string;
  last_name: string;
  full_name: string;
  status: string;
  is_admin: number;
  date_entered: string | null;
};

/** List SuiteCRM users (from the users table) — for assignment / management. */
export async function listSuiteCrmUsers(): Promise<SuiteCrmUser[]> {
  const [rows] = await getPool().query<RowDataPacket[]>(
    `
      select id, user_name, first_name, last_name, status, is_admin, date_entered
      from ${quoteIdentifier("users")}
      where ${quoteIdentifier("deleted")} = 0
        and coalesce(${quoteIdentifier("is_admin")}, 0) = 0
        and ${quoteIdentifier("user_name")} <> 'admin'
      order by ${quoteIdentifier("date_entered")} desc
      limit 500
    `,
  );

  return rows.map((row) => {
    const first = String(row.first_name || "");
    const last = String(row.last_name || "");
    return {
      id: String(row.id),
      user_name: String(row.user_name || ""),
      first_name: first,
      last_name: last,
      full_name: `${first} ${last}`.trim() || String(row.user_name || ""),
      status: String(row.status || ""),
      is_admin: Number(row.is_admin || 0),
      date_entered: row.date_entered ? String(row.date_entered) : null,
    };
  });
}

/** Create a new SuiteCRM user (users table). Returns the new record incl. its id. */
export async function createSuiteCrmUser(input: {
  userName: string;
  firstName?: string;
  lastName?: string;
  status?: string;
  isAdmin?: boolean;
}): Promise<{ id: string; user_name: string }> {
  const userName = String(input.userName || "").trim();
  if (!userName) throw new Error("user_name is required");

  // Enforce a unique username among non-deleted users.
  const [existing] = await getPool().execute<RowDataPacket[]>(
    `select id from ${quoteIdentifier("users")} where ${quoteIdentifier("user_name")} = ? and ${quoteIdentifier("deleted")} = 0 limit 1`,
    [userName],
  );
  if (existing[0]) {
    throw new Error(`اسم المستخدم "${userName}" موجود بالفعل في الـ CRM.`);
  }

  const id = randomUUID();
  const now = new Date().toISOString().slice(0, 19).replace("T", " ");
  const status = String(input.status || "Active").trim() || "Active";

  const payload: Record<string, unknown> = {
    id,
    user_name: userName,
    first_name: String(input.firstName || "").trim(),
    last_name: String(input.lastName || "").trim(),
    status,
    is_admin: input.isAdmin ? 1 : 0,
    external_auth_only: 0,
    system_generated_password: 0,
    show_on_employees: 1,
    employee_status: "Active",
    deleted: 0,
    date_entered: now,
    date_modified: now,
    pwd_last_changed: now,
  };

  const columns = Object.keys(payload);
  await getPool().execute<ResultSetHeader>(
    `insert into ${quoteIdentifier("users")} (${columns.map(quoteIdentifier).join(", ")}) values (${columns.map(() => "?").join(", ")})`,
    columns.map((c) => payload[c]) as any[],
  );

  return { id, user_name: userName };
}

export async function createCrmDbRecord(
  module: CrmModuleKey,
  attributes: Record<string, unknown>,
  options: CrmDbScopeOptions = {},
) {
  const config = moduleConfig[module];
  const columns = await getTableColumns(config.table);
  const now = new Date().toISOString().slice(0, 19).replace("T", " ");
  const id = randomUUID();
  const cleaned = cleanAttributes(attributes);
  const payload: Record<string, unknown> = { id };

  if (columns.has("date_entered")) payload.date_entered = now;
  if (columns.has("date_modified")) payload.date_modified = now;
  if (columns.has("deleted")) payload.deleted = 0;
  if (columns.has("modified_user_id")) payload.modified_user_id = options.assignedUserId || cleaned.assigned_user_id || "1";
  if (columns.has("created_by")) payload.created_by = options.assignedUserId || cleaned.assigned_user_id || "1";
  if (columns.has("assigned_user_id") && options.assignedUserId) {
    payload.assigned_user_id = options.assignedUserId;
  }

  for (const field of config.writableFields) {
    if (field !== "assigned_user_id" && columns.has(field) && cleaned[field] !== undefined) {
      payload[field] = cleaned[field];
    }
  }

  const insertColumns = Object.keys(payload);
  const placeholders = insertColumns.map(() => "?").join(", ");

  await getPool().execute<ResultSetHeader>(
    `
      insert into ${quoteIdentifier(config.table)}
      (${insertColumns.map(quoteIdentifier).join(", ")})
      values (${placeholders})
    `,
    insertColumns.map((column) => payload[column]) as any[],
  );

  return fetchCrmDbRecordById(module, id, options);
}

export async function updateCrmDbRecord(
  module: CrmModuleKey,
  id: string,
  attributes: Record<string, unknown>,
  options: CrmDbScopeOptions = {},
) {
  const config = moduleConfig[module];
  const columns = await getTableColumns(config.table);
  const cleaned = cleanAttributes(attributes);
  const payload: Record<string, unknown> = {};

  for (const field of config.writableFields) {
    if (columns.has(field) && cleaned[field] !== undefined) {
      payload[field] = cleaned[field];
    }
  }

  if (columns.has("date_modified")) {
    payload.date_modified = new Date().toISOString().slice(0, 19).replace("T", " ");
  }

  const updateColumns = Object.keys(payload);
  if (updateColumns.length === 0) {
    return fetchCrmDbRecordById(module, id, options);
  }

  const whereParts = [`${quoteIdentifier("id")} = ?`];
  const whereParams: unknown[] = [id];
  if (options.assignedUserId && columns.has("assigned_user_id")) {
    whereParts.push(`${quoteIdentifier("assigned_user_id")} = ?`);
    whereParams.push(options.assignedUserId);
  }

  await getPool().execute<ResultSetHeader>(
    `
      update ${quoteIdentifier(config.table)}
      set ${updateColumns.map((column) => `${quoteIdentifier(column)} = ?`).join(", ")}
      where ${whereParts.join(" and ")}
    `,
    [...updateColumns.map((column) => payload[column]), ...whereParams] as any[],
  );

  return fetchCrmDbRecordById(module, id, options);
}

/** Soft-delete a CRM record (SuiteCRM convention: deleted = 1). Admin-scoped: by id only. */
export async function softDeleteCrmDbRecord(module: CrmModuleKey, id: string) {
  const config = moduleConfig[module];
  const columns = await getTableColumns(config.table);
  if (!columns.has("deleted")) {
    throw new Error(`Table ${config.table} has no 'deleted' column.`);
  }

  const setParts = [`${quoteIdentifier("deleted")} = 1`];
  if (columns.has("date_modified")) {
    setParts.push(
      `${quoteIdentifier("date_modified")} = '${new Date().toISOString().slice(0, 19).replace("T", " ")}'`,
    );
  }

  const [result] = await getPool().execute<ResultSetHeader>(
    `update ${quoteIdentifier(config.table)} set ${setParts.join(", ")} where ${quoteIdentifier("id")} = ?`,
    [id],
  );

  return { ok: true, id, affectedRows: result.affectedRows };
}

export async function fetchCrmDbRecordById(
  module: CrmModuleKey,
  id: string,
  options: CrmDbScopeOptions = {},
) {
  const config = moduleConfig[module];
  const columns = await getTableColumns(config.table);
  const selectColumns = config.defaultSelect.filter((column) => columns.has(column));
  const whereParts = [`${quoteIdentifier("id")} = ?`];
  const whereParams: unknown[] = [id];

  if (options.assignedUserId && columns.has("assigned_user_id")) {
    whereParts.push(`${quoteIdentifier("assigned_user_id")} = ?`);
    whereParams.push(options.assignedUserId);
  }

  const [rows] = await getPool().execute<RowDataPacket[]>(
    `
      select ${selectColumns.map(quoteIdentifier).join(", ")}
      from ${quoteIdentifier(config.table)}
      where ${whereParts.join(" and ")}
      limit 1
    `,
    whereParams as any[],
  );

  if (!rows[0]) {
    throw new Error(`CRM record not found in ${config.table}: ${id}`);
  }

  return normalizeRow(module, rows[0] as Record<string, unknown>);
}
