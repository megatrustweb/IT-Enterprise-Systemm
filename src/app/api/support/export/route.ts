import { NextResponse, type NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { supportGuard, supportFail } from "@/lib/support-api";
import { supportDashboard, transfersReport, type Period } from "@/lib/support-reports";
import { supportDb } from "@/lib/support-cases";
import { listRenewals } from "@/lib/support-renewals";
import { BIRDIE_PRODUCTS } from "@/data/birdie-products";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS: Record<string, [string, string]> = {
  in_progress: ["قيد الحل", "In Progress"], no_answer: ["لم يرد", "No Answer"], maintenance: ["صيانة", "Maintenance"], escalated: ["تصعيد للمدير", "Escalated"], solved: ["تم الحل", "Solved"],
  pending: ["لم يتم التواصل", "Not contacted"], contacted: ["تم التواصل", "Contacted"], paid: ["تم الدفع", "Paid"], declined: ["رفض التجديد", "Declined"],
};
const KIND: Record<string, [string, string]> = {
  transfer: ["نقل بين الموظفين", "Transfer between agents"], break_move: ["نقل بسبب بريك", "Moved for a break"], assigned: ["تحويل من الكول سنتر", "From the call center"],
  returned_to_sender: ["رجوع للكول سنتر", "Back to the call center"], escalated: ["تصعيد للمدير", "Escalated to the manager"],
  escalation_returned: ["رجّعها المدير", "Manager handed it back"], escalation_closed: ["قفلها المدير", "Manager closed it"],
};

/**
 * GET /api/support/export?report=agents|transfers|cases|renewals&period=&from=&to=&lang=ar|en
 * Every support report as an .xlsx ("تصدير جميع التقارير إلى Excel"), headers in the
 * screen's language. Manager only.
 */
export async function GET(request: NextRequest) {
  const g = supportGuard(request, { manager: true });
  if (g.res) return g.res;
  const p = request.nextUrl.searchParams;
  const report = p.get("report") || "agents";
  const period = (p.get("period") as Period) || "week";
  const en = p.get("lang") === "en";
  const L = (ar: string, e: string) => (en ? e : ar);
  const st = (s: string | null | undefined) => (s && STATUS[s] ? STATUS[s][en ? 1 : 0] : s || "");
  const kind = (k: string) => (KIND[k] ? KIND[k][en ? 1 : 0] : k);
  const dev = (d: string | null | undefined) => (en ? BIRDIE_PRODUCTS.find((x) => x.name === d)?.en || d || "" : d || "");
  const t = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Cairo" }) : "");
  try {
    const wb = XLSX.utils.book_new();
    let title = report;
    if (report === "agents") {
      const d = await supportDashboard(period, p.get("from"), p.get("to"));
      title = `${L("أداء فريق الدعم", "Support team performance")} ${en ? d.range.label_en : d.range.label}`;
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.agents.filter((a) => a.role !== "manager").map((a) => ({
        [L("الموظف", "Agent")]: a.name, [L("ليدز جديدة", "New cases")]: a.new_cases, [L("تم الحل", "Solved")]: a.solved, [L("نسبة الحل %", "Solve rate %")]: a.solve_rate ?? "",
        [L("متوسط أول رد (دقيقة)", "Avg first response (min)")]: a.first_response_avg_min ?? "", [L("متوسط وقت الحل (دقيقة)", "Avg resolution (min)")]: a.resolution_avg_min ?? "",
        [L("لم يرد", "No answer")]: a.no_answer, [L("نسبة لم يرد %", "No answer %")]: a.no_answer_rate ?? "", [L("صيانة", "Maintenance")]: a.maintenance, [L("تصعيد", "Escalated")]: a.escalated,
        [L("نقل منه", "Transferred out")]: a.transfers_out, [L("نقل ليه", "Transferred in")]: a.transfers_in, [L("رسايل مبعوتة", "Messages sent")]: a.messages_sent, [L("دقائق بريك", "Break minutes")]: a.break_minutes,
        [L("مفتوح الآن — قيد الحل", "Open now — in progress")]: a.open_now.in_progress, [L("مفتوح — لم يرد", "Open — no answer")]: a.open_now.no_answer,
        [L("مفتوح — صيانة", "Open — maintenance")]: a.open_now.maintenance, [L("مفتوح — تصعيد", "Open — escalated")]: a.open_now.escalated,
      }))), L("الموظفين", "Agents"));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d.days.map((x) => ({ [L("اليوم", "Day")]: x.day, [L("حالات جديدة", "New cases")]: x.opened, [L("تم الحل", "Solved")]: x.solved }))), L("يومي", "Daily"));
    } else if (report === "transfers") {
      const r = await transfersReport(period, p.get("from"), p.get("to"));
      title = `${L("تقرير التحويلات", "Transfers report")} ${en ? r.range.label_en : r.range.label}`;
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.rows.map((x) => ({
        [L("الوقت", "Time")]: t(x.at), [L("النوع", "Type")]: kind(x.kind), [L("العميل", "Customer")]: x.customer || "", [L("الرقم", "Number")]: x.phone,
        [L("المحوِّل", "From")]: x.from || "", [L("المحوَّل له", "To")]: x.to || "", [L("بواسطة", "By")]: x.by || "", [L("السبب", "Reason")]: x.reason || "", [L("تيكت", "Ticket")]: x.ref || "",
        [L("النتيجة (حالة الشات الآن)", "Result (chat status now)")]: st(x.result),
      }))), L("التحويلات", "Transfers"));
    } else if (report === "cases") {
      const { data } = await supportDb()!.from("support_cases").select("*").order("opened_at", { ascending: false }).limit(20000);
      title = L("كل حالات الدعم", "All support cases");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((data || []).map((c) => ({
        [L("رقم الحالة", "Case")]: c.id, [L("العميل", "Customer")]: c.customer_name || "", [L("الرقم", "Number")]: c.customer_phone, [L("الحالة", "Status")]: st(c.status),
        [L("الموظف", "Agent")]: c.owner_name || "",
        [L("المصدر", "Source")]: c.source === "call_center" ? `${L("الكول سنتر", "Call center")} (${c.sent_by_name || ""})` : c.source === "renewal" ? L("تجديد", "Renewal") : L("مباشر", "Direct"),
        [L("تيكت صيانة", "Maintenance ticket")]: c.odoo_ticket || "", [L("سبب التصعيد", "Escalation reason")]: c.escalation_reason || "",
        [L("فُتحت", "Opened")]: t(c.opened_at), [L("أول رد", "First response")]: t(c.first_response_at), [L("اتقفلت", "Closed")]: t(c.closed_at),
      }))), L("الحالات", "Cases"));
    } else if (report === "renewals") {
      const rows = await listRenewals(g.actor);
      title = L("التجديدات", "Renewals");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.map((r) => ({
        [L("العميل", "Customer")]: r.customer_name || "", [L("الرقم", "Number")]: r.customer_phone, [L("الجهاز", "Device")]: dev(r.device), [L("المنتج", "Product")]: r.product || "",
        [L("الباقة", "Plan")]: r.plan || "", [L("تاريخ التجديد", "Renewal date")]: r.renewal_due || "", [L("المبلغ", "Amount")]: r.amount ?? "", [L("الموظف", "Agent")]: r.owner_name || "",
        [L("الحالة", "Status")]: st(r.status), [L("رقم الفاتورة", "Invoice")]: r.invoice_ref || "", [L("تاريخ الدفع", "Paid at")]: t(r.paid_at),
      }))), L("التجديدات", "Renewals"));
    } else {
      return NextResponse.json({ ok: false, error: "تقرير غير معروف", error_en: "Unknown report" }, { status: 400 });
    }
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(title)}.xlsx`,
      },
    });
  } catch (err) {
    return supportFail(err);
  }
}
