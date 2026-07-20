export type AdminActivityPayload = {
  action_type: string;
  entity_type: string;
  entity_label?: string;
  summary_ar: string;
  summary_en: string;
  metadata?: Record<string, unknown>;
};

function getSessionActor() {
  if (typeof window === "undefined") {
    return { username: "", displayName: "" };
  }

  return {
    username: window.localStorage.getItem("ops_matrix_username")?.toLowerCase().trim() || "",
    displayName: window.localStorage.getItem("ops_matrix_display_name")?.trim() || "",
  };
}

/** Log activity for m_2031 only — admin sees it in the header bell. */
export async function logAdminActivity(payload: AdminActivityPayload) {
  if (typeof window === "undefined") return;

  const actor = getSessionActor();
  if (actor.username !== "m_2031") return;

  try {
    await fetch("/api/admin/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        actor_username: actor.username,
        actor_display_name: actor.displayName || actor.username,
        ...payload,
      }),
    });
  } catch (error) {
    console.warn("[AdminActivity] Failed to log activity", error);
  }
}
