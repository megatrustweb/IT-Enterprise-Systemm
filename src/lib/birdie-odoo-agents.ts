/**
 * The Birdie sales agents who work from Odoo too (owner's list, 1 Dec 2026).
 *
 * Each of them has their own Odoo user (their call_center_agents.email) and their
 * own WebRTC extension for the Odoo phone — a NEW one, so the extension on their
 * Zoiper is never touched. Only these usernames get the «أودو (حسابي)» tab on the
 * agent desk; every other agent's page is unchanged.
 *
 * The extension -> agent map also lets the office PBX's call records and live
 * calls count these Odoo-phone calls for the right agent (Hoda's Overview and Call
 * recordings). It is the ONLY mapping added for them: their Zoiper extensions stay
 * unlinked, by the owner's choice (2 Dec 2026), so this stays a system of its own.
 */
export const ODOO_PHONE_EXTENSIONS: Readonly<Record<string, string>> = {
  "10001005": "m_1026", // سماح عبد النعيم
  "10001006": "m_1031", // انجي عادل
  "10001007": "m_1170", // هدير محمود
  "10001008": "m_281", //  السيد سعد
  "10001009": "m_4001", // مريم محمد
  "10001010": "m_4091", // مازن عبد الفتاح
  "10001011": "m_477", //  كريم محمد
  "10001012": "m_830", //  ميار خالد
  "10001013": "m_831", //  رضوى عمر
};

export const BIRDIE_ODOO_AGENTS: ReadonlySet<string> = new Set(Object.values(ODOO_PHONE_EXTENSIONS));

export function hasBirdieOdooTab(username: string | null | undefined): boolean {
  return BIRDIE_ODOO_AGENTS.has(String(username || "").trim().toLowerCase());
}
