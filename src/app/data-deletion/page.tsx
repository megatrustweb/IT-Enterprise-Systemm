import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Data Deletion — MegaChat | حذف البيانات",
  description:
    "How to request deletion of your data from MegaChat, operated by Mega Trust for Technology Solutions.",
};

/*
 * Public page — the "Data Deletion Instructions URL" Meta requires for any app that
 * uses Facebook Login. The WhatsApp onboarding page (Embedded Signup) signs in through
 * the Facebook JS SDK, so App Review will not accept a submission without it. The
 * privacy policy only mentions deletion in passing; reviewers want explicit steps.
 */
export default function DataDeletionPage() {
  return (
    <main style={S.page}>
      <div style={S.wrap}>
        <header style={S.head}>
          <div style={S.brand}>
            MEGA<span style={{ color: "#c9a24b" }}>TRUST</span>
          </div>
          <div style={S.sub}>Mega Trust for Technology Solutions</div>
        </header>

        {/* ---------------- English ---------------- */}
        <section style={S.card} dir="ltr">
          <h1 style={S.h1}>Data Deletion Instructions</h1>
          <p style={S.muted}>Last updated: September 2026</p>

          <p style={S.p}>
            <b>MegaChat</b> is an internal platform our own staff use to reply to customer messages and
            calls. You can ask us to delete the data we hold about you at any time. This page explains
            exactly how.
          </p>

          <h2 style={S.h2}>What we hold</h2>
          <ul style={S.ul}>
            <li>
              <b>If you messaged or called us</b> — your phone number, the name you gave us, and the
              messages and call records exchanged with our team.
            </li>
            <li>
              <b>If you connected a WhatsApp Business account through Facebook</b> — the WhatsApp
              Business Account ID, phone number ID and business ID that Meta returns during setup. We
              do not store your Facebook password or read your Facebook profile.
            </li>
          </ul>

          <h2 style={S.h2}>How to request deletion</h2>
          <ol style={S.ul}>
            <li>
              Email{" "}
              <a style={S.a} href="mailto:info@birdieksa.com?subject=Data%20Deletion%20Request">
                info@birdieksa.com
              </a>{" "}
              with the subject <b>“Data Deletion Request”</b>.
            </li>
            <li>
              Include the phone number you contacted us from, or — for a connected business account —
              the WhatsApp number or business name, so we can find your records.
            </li>
            <li>
              We confirm receipt, delete the data, and reply to tell you it is done — within{" "}
              <b>30 days</b>.
            </li>
          </ol>

          <h2 style={S.h2}>Removing Facebook access</h2>
          <p style={S.p}>
            If you connected through Facebook, you can also revoke our access yourself: open Facebook{" "}
            <b>Settings &amp; privacy → Settings → Business integrations</b>, find <b>MegaChat</b>, and
            select <b>Remove</b>. That stops any further access immediately; email us as above to have
            the data we already stored deleted too.
          </p>

          <h2 style={S.h2}>What we may keep</h2>
          <p style={S.p}>
            Records we are legally required to retain — such as invoices for a completed purchase — are
            kept only as long as the law requires and then deleted.
          </p>
        </section>

        {/* ---------------- العربية ---------------- */}
        <section style={S.card} dir="rtl">
          <h1 style={S.h1}>تعليمات حذف البيانات</h1>
          <p style={S.muted}>آخر تحديث: سبتمبر 2026</p>

          <p style={S.p}>
            <b>ميجا شات</b> منصة داخلية يستخدمها موظفونا للرد على رسائل العملاء ومكالماتهم. يمكنك في أي
            وقت أن تطلب منا حذف البيانات التي نحتفظ بها عنك، وتوضح هذه الصفحة الطريقة بالتفصيل.
          </p>

          <h2 style={S.h2}>البيانات التي نحتفظ بها</h2>
          <ul style={S.ul}>
            <li>
              <b>إذا راسلتنا أو اتصلت بنا</b> — رقم هاتفك، والاسم الذي أعطيتنا إياه، والرسائل وسجلات
              المكالمات المتبادلة مع فريقنا.
            </li>
            <li>
              <b>إذا ربطت حساب واتساب للأعمال عبر فيسبوك</b> — معرّف حساب واتساب للأعمال، ومعرّف رقم
              الهاتف، ومعرّف النشاط التجاري التي تُرجعها ميتا أثناء الإعداد. لا نخزّن كلمة مرور فيسبوك
              ولا نطّلع على ملفك الشخصي.
            </li>
          </ul>

          <h2 style={S.h2}>طريقة طلب الحذف</h2>
          <ol style={S.ul}>
            <li>
              أرسل بريدًا إلى{" "}
              <a style={S.a} href="mailto:info@birdieksa.com?subject=Data%20Deletion%20Request">
                info@birdieksa.com
              </a>{" "}
              بعنوان <b>«طلب حذف بيانات»</b>.
            </li>
            <li>
              اذكر رقم الهاتف الذي تواصلت منه، أو — في حالة الحساب التجاري المربوط — رقم الواتساب أو
              اسم النشاط التجاري، حتى نصل إلى سجلاتك.
            </li>
            <li>
              نؤكد الاستلام، ونحذف البيانات، ونرد عليك بإتمام الحذف خلال <b>30 يومًا</b>.
            </li>
          </ol>

          <h2 style={S.h2}>إلغاء صلاحية الوصول عبر فيسبوك</h2>
          <p style={S.p}>
            إذا ربطت حسابك عبر فيسبوك، يمكنك إلغاء صلاحيتنا بنفسك: افتح في فيسبوك{" "}
            <b>الإعدادات والخصوصية ← الإعدادات ← عمليات تكامل الأعمال</b>، وابحث عن <b>MegaChat</b>، ثم
            اختر <b>إزالة</b>. يوقف ذلك أي وصول فورًا، ولحذف ما سبق تخزينه راسلنا كما هو موضح أعلاه.
          </p>

          <h2 style={S.h2}>ما قد نحتفظ به</h2>
          <p style={S.p}>
            السجلات التي يُلزمنا القانون بالاحتفاظ بها — مثل فواتير عملية شراء مكتملة — نحتفظ بها للمدة
            التي يقتضيها القانون فقط، ثم تُحذف.
          </p>
        </section>

        <footer style={S.foot}>
          © {new Date().getFullYear()} Mega Trust for Technology Solutions ·{" "}
          <a style={S.a} href="/privacy">
            Privacy Policy
          </a>{" "}
          ·{" "}
          <a style={S.a} href="/terms">
            Terms of Service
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
