import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service — MegaChat | شروط الاستخدام",
  description: "Terms governing the use of the MegaChat platform by Mega Trust for Technology Solutions.",
};

/* Public page — Meta asks for a Terms of Service URL alongside the privacy policy. */
export default function TermsPage() {
  return (
    <main style={S.page}>
      <div style={S.wrap}>
        <header style={S.head}>
          <div style={S.brand}>
            MEGA<span style={{ color: "#c9a24b" }}>TRUST</span>
          </div>
          <div style={S.sub}>Mega Trust for Technology Solutions</div>
        </header>

        <section style={S.card} dir="ltr">
          <h1 style={S.h1}>Terms of Service</h1>
          <p style={S.muted}>Last updated: September 2026</p>

          <h2 style={S.h2}>1. Scope</h2>
          <p style={S.p}>
            MegaChat is an internal platform operated by Mega Trust for Technology Solutions. Access
            is granted only to authorised staff for the purpose of serving our customers.
          </p>

          <h2 style={S.h2}>2. Acceptable use</h2>
          <ul style={S.ul}>
            <li>Accounts are personal and must not be shared.</li>
            <li>Customer data may be used only for legitimate business purposes.</li>
            <li>Exporting, copying or sharing customer data outside the company is prohibited.</li>
            <li>Messaging must comply with WhatsApp Business Platform policies — no spam or unsolicited bulk messaging.</li>
          </ul>

          <h2 style={S.h2}>3. Availability</h2>
          <p style={S.p}>
            The service is provided on an &quot;as is&quot; basis. We may suspend access for maintenance,
            security, or policy violations.
          </p>

          <h2 style={S.h2}>4. Contact</h2>
          <p style={S.p}>
            Email: <a style={S.a} href="mailto:info@birdieksa.com">info@birdieksa.com</a>
          </p>
        </section>

        <section style={S.card} dir="rtl">
          <h1 style={S.h1}>شروط الاستخدام</h1>
          <p style={S.muted}>آخر تحديث: سبتمبر 2026</p>

          <h2 style={S.h2}>١. النطاق</h2>
          <p style={S.p}>
            MegaChat منصة داخلية تُشغّلها شركة ميجا تراست لحلول التكنولوجيا، والوصول إليها مقصور على
            الموظفين المصرّح لهم بغرض خدمة عملائنا.
          </p>

          <h2 style={S.h2}>٢. الاستخدام المقبول</h2>
          <ul style={S.ul}>
            <li>الحسابات شخصية ولا يجوز مشاركتها.</li>
            <li>تُستخدم بيانات العملاء لأغراض العمل المشروعة فقط.</li>
            <li>يُمنع تصدير أو نسخ أو مشاركة بيانات العملاء خارج الشركة.</li>
            <li>يجب الالتزام بسياسات منصة واتساب للأعمال — ويُمنع الإرسال الجماعي غير المرغوب فيه.</li>
          </ul>

          <h2 style={S.h2}>٣. الإتاحة</h2>
          <p style={S.p}>
            تُقدَّم الخدمة كما هي، ويجوز لنا تعليق الوصول لأغراض الصيانة أو الأمان أو عند مخالفة
            السياسات.
          </p>

          <h2 style={S.h2}>٤. التواصل</h2>
          <p style={S.p}>
            البريد الإلكتروني:{" "}
            <a style={S.a} href="mailto:info@birdieksa.com">
              info@birdieksa.com
            </a>
          </p>
        </section>

        <footer style={S.foot}>
          © {new Date().getFullYear()} Mega Trust for Technology Solutions ·{" "}
          <a style={S.a} href="/privacy">
            Privacy Policy
          </a>
        </footer>
      </div>
    </main>
  );
}

const S: Record<string, React.CSSProperties> = {
  page: { background: "#f4f7fb", minHeight: "100vh", padding: "28px 16px", fontFamily: "Tahoma, 'Segoe UI', Arial, sans-serif", color: "#1f2937" },
  wrap: { maxWidth: 860, margin: "0 auto" },
  head: { textAlign: "center", marginBottom: 18 },
  brand: { fontSize: 26, fontWeight: 900, color: "#0f2c52", letterSpacing: 1 },
  sub: { fontSize: 12, color: "#5b6472", letterSpacing: 2, marginTop: 2 },
  card: { background: "#fff", border: "1px solid #e4e7ec", borderRadius: 16, padding: "26px 30px", marginBottom: 18, boxShadow: "0 8px 26px rgba(15,44,82,.06)" },
  h1: { color: "#0f2c52", fontSize: 24, fontWeight: 900, margin: "0 0 4px" },
  h2: { color: "#0f2c52", fontSize: 16, fontWeight: 800, margin: "20px 0 6px" },
  p: { fontSize: 14, lineHeight: 1.95, margin: "0 0 8px" },
  ul: { fontSize: 14, lineHeight: 1.95, margin: "0 0 8px", paddingInlineStart: 22 },
  muted: { color: "#5b6472", fontSize: 12.5, margin: "0 0 6px" },
  a: { color: "#c9a24b", fontWeight: 700, textDecoration: "none" },
  foot: { textAlign: "center", color: "#5b6472", fontSize: 12.5, padding: "6px 0 24px" },
};
