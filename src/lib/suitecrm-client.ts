import mysql from "mysql2/promise";

export type SuiteCrmLead = {
  id: string;
  name: string;
  phone: string;
  phoneMobile: string;
  city: string;
  status: string;
  raw?: Record<string, unknown>;
};

type SuiteCrmLeadRow = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone_mobile: string | null;
  primary_address_city: string | null;
};

export async function fetchSuiteCrmActiveLeads({ limit = 50, includeInactive = false } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const statusFilter = includeInactive ? "" : "AND status = 'New'";
  const connection = await mysql.createConnection({
    host: "127.0.0.1",
    port: 3307,
    user: "suitecrm_user",
    password: "MegaTrust2026",
    database: "suitecrm_db",
  });

  try {
    const [rows] = await connection.execute(
      `
        SELECT id, first_name, last_name, phone_mobile, primary_address_city
        FROM leads
        WHERE deleted = 0 ${statusFilter}
        LIMIT ${safeLimit}
      `,
    );

    const leads = (rows as SuiteCrmLeadRow[]).map((row) => {
      const firstName = row.first_name || "";
      const lastName = row.last_name || "";
      const name = `${firstName} ${lastName}`.trim() || "KSA Customer";
      const phone = row.phone_mobile || "";
      const city = row.primary_address_city || "Riyadh";

      return {
        id: row.id,
        name,
        phone,
        phoneMobile: phone,
        city,
        status: "New",
        raw: row as unknown as Record<string, unknown>,
      };
    });

    return {
      leads,
      count: leads.length,
      meta: {
        database: "suitecrm_db",
        table: "leads",
        includeInactive,
        limit: safeLimit,
      },
      links: null,
      fetchedAt: new Date().toISOString(),
      tokenExpiresAt: null,
      source: "suitecrm-db-ssh-tunnel",
    };
  } finally {
    await connection.end();
  }
}

export async function getSuiteCRMToken() {
  throw new Error("SuiteCRM OAuth is bypassed. Leads are fetched directly from MySQL via SSH tunnel.");
}

export const getSuiteCrmAccessToken = getSuiteCRMToken;
