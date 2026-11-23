// Shared contract between the manager's Agents page (components/team-agents-manager.tsx)
// and its server routes (app/api/call-center/team/**). Server path: src/lib/team-agents-types.ts
// Types only — no runtime code, safe to import from client and server.

export type TeamKey = "call_center" | "moderation" | "birdie_support" | "campaign_monitor";
export type AgentRole = "agent" | "supervisor" | "manager";
export type AgentStatus = "active" | "paused";
/** call_center_agents.brand — the agent's primary brand/market (drives pages, region and the brand-wide lines). */
export type PrimaryBrand = "birdie" | "sanad" | "melsya";

/** A WhatsApp line whose receiver list a manager can edit (its `distribute_to` in .data JSON). */
export type LineInfo = {
  key: string; // e.g. "birdie_sa", "melsya_sa", "melsya_2", "mismon", "iboria"
  source: "cloud" | "evolution";
  brand: string; // the line's brand in the JSON ("birdie" | "melsya" ...)
  labelAr: string;
  labelEn: string;
  /** true: the line routes only to the usernames in its list, so membership is editable here. */
  editable: boolean;
  /** For lines that are not editable (e.g. birdie_respond: empty list = every active agent of its brand). */
  noteAr?: string;
  noteEn?: string;
};

export type AgentStats = {
  owned: number; // customer_owners rows owned
  hot: number; // of which hot_lead
  onLoan: number; // rows where previous_owner_username = this agent (customer handed to support)
  new7d: number; // auto-distributed to this agent in the last 7 days
  unreadCustomers: number; // owned customers with an unread conversation
};

/** What the CALLER may do to this agent (computed and enforced on the server). */
export type AgentCaps = {
  lines: boolean;
  access: boolean; // team / role / primary brand / pages / name / extension
  suspend: boolean; // suspend, activate, move customers
  password: boolean;
  /** Why something is disabled (shown as a tooltip). */
  reasonAr?: string;
  reasonEn?: string;
};

export type TeamAgent = {
  username: string;
  displayName: string;
  email: string | null;
  team: TeamKey;
  role: AgentRole;
  brand: PrimaryBrand | null;
  region: "ksa" | "egypt" | "uae" | null;
  status: AgentStatus;
  sipExtension: string | null;
  allowedPaths: string[];
  /** Keys of editable lines whose list contains this username. */
  lines: string[];
  stats: AgentStats;
  caps: AgentCaps;
  /** Special accounts the page shows but protects (test, Odoo-only, monitors). */
  special?: "test" | "odoo_only" | "monitor" | "self";
  /** true when an OPEN suspension batch of this agent still has customers or hand-backs that
   *  activate/restore could give back (from the server's batch files; no extra query per agent). */
  openRestore?: boolean;
  createdAt: string;
  updatedAt: string | null;
};

/** A page an agent can be given (allowed_paths entry). Never umbrella prefixes. */
export type PageOption = {
  path: string;
  labelAr: string;
  labelEn: string;
  teams: TeamKey[]; // teams this page makes sense for
};

export type TeamListResponse = {
  ok: true;
  actor: {
    username: string;
    displayName: string;
    isOwner: boolean;
    /** Non-owner whose own login still opens with a plaintext password, or with the shared default by any door:
     *  every write is refused (403 own_password_required) until they change it via POST /api/account/password.
     *  The first request after that change answers 401 session_revoked once: every older session is closed. */
    mustChangeOwnPassword?: boolean;
  };
  lines: LineInfo[];
  pages: PageOption[];
  agents: TeamAgent[];
  totals: { agents: number; active: number; paused: number; customersWithPaused: number };
  generatedAt: string;
};

/** `error` is a stable code (e.g. own_password_required, last_active_member, book_not_empty, bad_origin, agent_exists, partial).
 *  A partial failure of suspend/activate also carries what already happened, so the screen can offer to continue. */
export type ApiError = {
  ok: false;
  error: string;
  messageAr?: string;
  messageEn?: string;
  moved?: number;
  batchId?: string;
  /** activate: customers already given back before a partial failure */
  restored?: number;
  /** activate: support hand-backs already pointed back at the agent before a partial failure */
  loansRestored?: number;
  /** the request field the error is about (e.g. "email", "sipExtension", "recipients"), when there is one */
  field?: string;
};

/** Optional non-fatal notes a successful write may carry; the screen shows each one as a warning. */
export type WriteWarnings = {
  warningsAr?: string[];
  warningsEn?: string[];
  /** Stable snake_case code for each warning, same order as warningsAr/warningsEn
   *  (e.g. "rename_refresh_failed", "odoo_unchecked"), so the screen never has to match wording. */
  warningCodes?: string[];
};

// ---- Create -------------------------------------------------------------------------------------
export type CreateAgentRequest = {
  fullName: string;
  email: string; // a Gmail; the username m_<digits> is derived from it
  team: Exclude<TeamKey, "campaign_monitor">; // monitors: owner only, via the owner's tools
  role: "agent" | "supervisor";
  brand: PrimaryBrand | null;
  lines: string[]; // editable line keys to add the new agent to
  allowedPaths?: string[]; // defaults to the team/brand preset
  sipExtension?: string | null;
  createPbxExtension?: boolean; // provision it on the PBX the way the old page did
  password?: string; // generated when empty (never the shared default)
};
export type CreateAgentResponse = {
  ok: true;
  agent: TeamAgent;
  credentials: { username: string; password: string };
  pbx: { attempted: boolean; created: boolean; extension: string | null; error?: string };
  reusedEmployee: boolean;
} & WriteWarnings;

// ---- Update access (forces the agent to sign in again when claims change) ---------------------
export type UpdateAgentRequest = {
  username: string;
  displayName?: string;
  team?: Exclude<TeamKey, "campaign_monitor">;
  role?: "agent" | "supervisor";
  brand?: PrimaryBrand | null;
  allowedPaths?: string[];
  sipExtension?: string | null;
};
export type UpdateAgentResponse = {
  ok: true;
  agent: TeamAgent;
  signedOut: boolean;
  /** present when a new extension was provisioned on the PBX by this change */
  pbx?: CreateAgentResponse["pbx"];
} & WriteWarnings;

// ---- Lines ------------------------------------------------------------------------------------
export type SetLineRequest = { username: string; line: string; on: boolean };
export type SetLineResponse = { ok: true; username: string; lines: string[] };

// ---- Suspend / move customers -----------------------------------------------------------------
export type SuspendMode = "keep" | "spread" | "move";
export type SuspendRequest = {
  username: string;
  mode: SuspendMode;
  /** spread: who receives (defaults to the eligible teammates of the same brand). */
  recipients?: string[];
  /** move: the one agent who receives everything. */
  target?: string;
  dryRun?: boolean;
  /** true when the agent is already paused and only the customers are being moved. */
  moveOnly?: boolean;
};
export type SuspendPlanRow = { username: string; displayName: string; count: number; hot: number; currentOwned: number };
export type SuspendPlan = {
  username: string;
  displayName: string;
  mode: SuspendMode;
  alreadyPaused: boolean;
  total: number;
  hot: number;
  onLoan: number;
  perRecipient: SuspendPlanRow[];
  eligible: { username: string; displayName: string; currentOwned: number; team: TeamKey; brand: PrimaryBrand | null }[];
  warningsAr: string[];
  warningsEn: string[];
};
export type SuspendResponse =
  | { ok: true; dryRun: true; plan: SuspendPlan }
  | ({
      ok: true;
      dryRun: false;
      batchId: string;
      plan: SuspendPlan;
      moved: number;
      pushRemoved: number;
      signedOut?: boolean;
      /** customers on loan to support whose hand-back now points at a receiver */
      loansRepointed?: number;
      /** phones left in place because they could not be moved safely */
      skipped?: number;
      /** customers that reached the agent while the run was starting and were moved after the pause */
      lateMoved?: number;
      /** ownership_transfers rows that could not be written (the move itself succeeded) */
      logFailures?: number;
    } & WriteWarnings);

// ---- Activate (optionally bring back the customers moved at the last suspension) -------------
export type ActivateRequest = { username: string; restore?: boolean; dryRun?: boolean };
export type ActivatePlan = {
  username: string;
  displayName: string;
  batchId: string | null; // the last suspension that moved customers
  movedThen: number;
  canRestore: number; // still with the agents they were moved to, untouched since
  changedSince: number; // moved again or re-assigned since: they stay where they are
  /** customers on loan to support whose hand-back the suspension re-pointed and that restore points back at the agent */
  loansRestorable?: number;
  /** why nothing can be given back although the batch moved customers (e.g. the agent moved across the support wall since) */
  restoreNoteAr?: string;
  restoreNoteEn?: string;
};
export type ActivateResponse =
  | { ok: true; dryRun: true; plan: ActivatePlan }
  | ({ ok: true; dryRun: false; plan: ActivatePlan; restored: number; loansRestored?: number } & WriteWarnings);

// ---- Password -----------------------------------------------------------------------------------
export type SetPasswordRequest = { username: string; password?: string };
export type SetPasswordResponse = { ok: true; username: string; password: string; signedOut: boolean };
