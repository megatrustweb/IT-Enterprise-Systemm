import { supabase } from "@/lib/supabase";

export type AssetLifecycleEventType = "assigned" | "returned" | "transferred";

export type AssetLifecycleEvent = {
  id: string;
  asset_id: number;
  event_type: AssetLifecycleEventType;
  employee_id: number | null;
  employee_name: string | null;
  from_employee_id: number | null;
  from_employee_name: string | null;
  note: string | null;
  created_at: string;
};

export type LogAssetLifecycleInput = {
  assetId: number;
  eventType: AssetLifecycleEventType;
  employeeId?: number | null;
  employeeName?: string | null;
  fromEmployeeId?: number | null;
  fromEmployeeName?: string | null;
  note?: string | null;
};

/** Non-blocking lifecycle log — never throws; must not break custody workflow. */
export async function logAssetLifecycleEvent(input: LogAssetLifecycleInput) {
  try {
    const { error } = await supabase.from("asset_lifecycle_events").insert({
      asset_id: input.assetId,
      event_type: input.eventType,
      employee_id: input.employeeId ?? null,
      employee_name: input.employeeName?.trim() || null,
      from_employee_id: input.fromEmployeeId ?? null,
      from_employee_name: input.fromEmployeeName?.trim() || null,
      note: input.note?.trim() || null,
    });

    if (error) {
      console.warn("[AssetLifecycle] insert failed", error.message);
    }
  } catch (error) {
    console.warn("[AssetLifecycle] unexpected error", error);
  }
}

export async function fetchAssetLifecycleEvents(assetId: number) {
  const { data, error } = await supabase
    .from("asset_lifecycle_events")
    .select(
      "id, asset_id, event_type, employee_id, employee_name, from_employee_id, from_employee_name, note, created_at",
    )
    .eq("asset_id", assetId)
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("[AssetLifecycle] fetch failed", error.message);
    return [] as AssetLifecycleEvent[];
  }

  return (data as AssetLifecycleEvent[]) ?? [];
}

export function formatAssetLifecycleDateTime(
  value: string,
  locale: string = "ar-EG",
) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function assetLifecycleEventLabel(
  event: AssetLifecycleEvent,
  isArabic: boolean,
) {
  if (event.event_type === "assigned") {
    return isArabic
      ? `تسليم إلى ${event.employee_name || "موظف"}`
      : `Assigned to ${event.employee_name || "employee"}`;
  }

  if (event.event_type === "returned") {
    const from = event.from_employee_name || event.employee_name;
    return isArabic
      ? from
        ? `إرجاع للمخزن من ${from}`
        : "إرجاع للمخزن"
      : from
        ? `Returned to warehouse from ${from}`
        : "Returned to warehouse";
  }

  return isArabic
    ? `نقل من ${event.from_employee_name || "موظف"} إلى ${event.employee_name || "موظف"}`
    : `Transferred from ${event.from_employee_name || "employee"} to ${event.employee_name || "employee"}`;
}
