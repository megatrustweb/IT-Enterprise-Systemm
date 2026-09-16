import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — MegaChat | سياسة الخصوصية",
  description:
    "How Mega Trust for Technology Solutions collects, uses, stores and protects data in the MegaChat customer communication platform.",
};

/* Public page — required by Meta (Privacy Policy URL) to publish the app. */
export default function PrivacyPolicyPage() {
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
          <h1 style={S.h1}>Privacy Policy</h1>
          <p style={S.muted}>Last updated: September 2026</p>

          <h2 style={S.h2}>1. Who we are</h2>
          <p style={S.p}>
            Mega Trust for Technology Solutions operates <b>MegaChat</b>, an internal customer
            communication platform used by our own staff to receive and reply to customer messages
            (WhatsApp and other channels) and to handle customer phone calls for our products.
          </p>

          <h2 style={S.h2}>2. Information we process</h2>
          <ul style={S.ul}>
            <li>Customer phone number and WhatsApp profile name.</li>
            <li>Messages and attachments (text, images, audio, documents, location) exchanged between the customer and our team.</li>
            <li>Call records and, where applicable, call recordings used for service quality.</li>
            <li>Order, support and follow-up notes created by our agents.</li>
            <li>Internal staff account data (name, username, role) needed to operate the platform.</li>
          </ul>

          <h2 style={S.h2}>3. Why we process it</h2>
          <ul style={S.ul}>
            <li>To answer customer enquiries and provide sales and after-sales support.</li>
            <li>To keep a history of the conversation so any agent can continue it.</li>
            <li>To monitor and improve service quality and staff performance.</li>
            <li>To meet our legal and accounting obligations.</li>
          </ul>

          <h2 style={S.h2}>4. Legal basis</h2>
          <p style={S.p}>
            We process this data to perform a contract or take steps at the customer&apos;s request,
            and on the basis of our legitimate interest in operating and improving customer service.
          </p>

          <h2 style={S.h2}>5. Sharing</h2>
          <p style={S.p}>
            We do <b>not</b> sell personal data. Data is shared only with service providers strictly
            required to deliver the service — primarily <b>Meta Platforms</b> (WhatsApp Business
            Platform) to send and receive messages, and our hosting provider. These providers process
            data on our behalf under their own terms.
          </p>

          <h2 style={S.h2}>6. Storage and security</h2>
          <p style={S.p}>
            Data is stored on servers we control, hosted in the European Union. Access is restricted
            to authorised staff, protected by individual accounts and role-based permissions, and
            transmitted over encrypted connections (HTTPS/TLS).
          </p>

          <h2 style={S.h2}>7. Retention</h2>
          <p style={S.p}>
            Conversations and call records are kept for as long as needed for customer service,
            warranty and legal purposes, and are deleted or anonymised when no longer required.
          </p>

          <h2 style={S.h2}>8. Your rights</h2>
          <p style={S.p}>
            You may request access to, correction of, or deletion of your personal data, or object to
            its processing, by contacting us using the details below. We respond within a reasonable
            period.
          </p>

          <h2 style={S.h2}>9. Contact</h2>
          <p style={S.p}>
            Mega Trust for Technology Solutions
            <br />
            Email: <a style={S.a} href="mailto:info@birdieksa.com">info@birdieksa.com</a>
          </p>
        </section>

        {/* ---------------- Arabic ---------------- */}
        <section style={S.card} dir="rtl">
          <h1 style={S.h1}>سياسة الخصوصية</h1>
          <p style={S.muted}>آخر تحديث: سبتمبر 2026</p>

          <h2 style={S.h2}>١. من نحن</h2>
          <p style={S.p}>
            تُشغّل شركة <b>ميجا تراست لحلول التكنولوجيا</b> منصة <b>MegaChat</b>، وهي منصة داخلية
            لإدارة التواصل مع العملاء يستخدمها موظفونا لاستقبال رسائل العملاء والرد عليها (واتساب
            وقنوات أخرى) وإدارة المكالمات الهاتفية الخاصة بمنتجاتنا.
          </p>

          <h2 style={S.h2}>٢. البيانات التي نعالجها</h2>
          <ul style={S.ul}>
            <li>رقم هاتف العميل واسمه الظاهر على واتساب.</li>
            <li>الرسائل والمرفقات (نصوص، صور، صوت، ملفات، مواقع) المتبادلة بين العميل وفريقنا.</li>
            <li>سجلات المكالمات، وتسجيلات المكالمات عند الاقتضاء، لأغراض جودة الخدمة.</li>
            <li>ملاحظات الطلبات والدعم والمتابعة التي يسجّلها الموظفون.</li>
            <li>بيانات حسابات الموظفين (الاسم، اسم المستخدم، الدور) اللازمة لتشغيل المنصة.</li>
          </ul>

          <h2 style={S.h2}>٣. أغراض المعالجة</h2>
          <ul style={S.ul}>
            <li>الرد على استفسارات العملاء وتقديم الدعم قبل وبعد البيع.</li>
            <li>حفظ سجل المحادثة ليتمكّن أي موظف من متابعتها.</li>
            <li>مراقبة جودة الخدمة وتحسين أداء الفريق.</li>
            <li>الوفاء بالالتزامات القانونية والمحاسبية.</li>
          </ul>

          <h2 style={S.h2}>٤. الأساس القانوني</h2>
          <p style={S.p}>
            نعالج هذه البيانات لتنفيذ التعاقد أو لاتخاذ خطوات بناءً على طلب العميل، واستناداً إلى
            مصلحتنا المشروعة في تشغيل خدمة العملاء وتحسينها.
          </p>

          <h2 style={S.h2}>٥. مشاركة البيانات</h2>
          <p style={S.p}>
            نحن <b>لا نبيع</b> البيانات الشخصية. تُشارك البيانات فقط مع مزوّدي الخدمة الضروريين
            لتقديم الخدمة — وأهمهم <b>Meta Platforms</b> (منصة واتساب للأعمال) لإرسال واستقبال
            الرسائل، ومزوّد الاستضافة، ويعالجون البيانات نيابةً عنّا.
          </p>

          <h2 style={S.h2}>٦. التخزين والأمان</h2>
          <p style={S.p}>
            تُخزَّن البيانات على خوادم نديرها بأنفسنا داخل الاتحاد الأوروبي. الوصول مقصور على
            الموظفين المصرّح لهم عبر حسابات فردية وصلاحيات محددة، والنقل يتم عبر اتصالات مشفّرة
            (HTTPS/TLS).
          </p>

          <h2 style={S.h2}>٧. مدة الاحتفاظ</h2>
          <p style={S.p}>
            نحتفظ بالمحادثات وسجلات المكالمات للمدة اللازمة لخدمة العملاء والضمان والأغراض
            القانونية، ثم تُحذف أو يُزال ما يدل على هوية أصحابها.
          </p>

          <h2 style={S.h2}>٨. حقوقك</h2>
          <p style={S.p}>
            يحق لك طلب الاطلاع على بياناتك الشخصية أو تصحيحها أو حذفها أو الاعتراض على معالجتها، عبر
            التواصل معنا على البيانات أدناه، وسنستجيب خلال مدة معقولة.
          </p>

          <h2 style={S.h2}>٩. التواصل</h2>
          <p style={S.p}>
            ميجا تراست لحلول التكنولوجيا
            <br />
            البريد الإلكتروني:{" "}
            <a style={S.a} href="mailto:info@birdieksa.com">
              info@birdieksa.com
            </a>
          </p>
        </section>

        <footer style={S.foot}>
          © {new Date().getFullYear()} Mega Trust for Technology Solutions ·{" "}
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
