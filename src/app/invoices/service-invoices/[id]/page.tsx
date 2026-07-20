import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Database, FileText } from "lucide-react";
import { serviceInvoicesData } from "@/data/subscriptionsData";

type ServiceInvoicePageProps = {
  params: Promise<{
    id: string;
  }>;
};

export function generateStaticParams() {
  return serviceInvoicesData.map((item) => ({ id: item.id }));
}

export default async function ServiceInvoicePage({ params }: ServiceInvoicePageProps) {
  const { id } = await params;
  const subscription = serviceInvoicesData.find((item) => item.id === id);

  if (!subscription) {
    notFound();
  }

  return (
    <main dir="rtl" className="min-h-screen bg-zinc-950 p-4 text-zinc-100 sm:p-8">
      <section className="mx-auto max-w-6xl rounded-[2rem] border border-zinc-800 bg-zinc-950 p-5 shadow-[0_30px_90px_rgba(0,0,0,0.35)] sm:p-8">
        <nav className="mb-8 flex items-center gap-2 text-sm text-zinc-500">
          <Link
            href="/dashboard/subscriptions"
            className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/60 px-4 py-2 text-zinc-300 transition hover:border-blue-400/35 hover:text-blue-200"
          >
            <ArrowRight className="h-4 w-4" />
            الرجوع إلى لوحة الاشتراكات
          </Link>
          <span>/</span>
          <span>Service Invoices</span>
        </nav>

        <header className="mb-8 rounded-3xl border border-zinc-800 bg-zinc-900/50 p-6">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-blue-400/25 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-200">
            <FileText className="h-3.5 w-3.5" />
            صفحة فواتير مستقلة
          </p>
          <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
            صفحة إدارة فواتير: {subscription.name}
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-zinc-400">
            هذه الصفحة مخصصة لإدارة فواتير وتجديدات خدمة {subscription.name}. سيتم لاحقاً ربطها
            بمجموعة Firestore مستقلة حسب معرف الخدمة.
          </p>
        </header>

        <div className="rounded-3xl border border-dashed border-zinc-700 bg-zinc-900/35 p-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-blue-300/80">
                Firebase Placeholder
              </p>
              <h2 className="mt-2 text-xl font-bold text-white">
                مساحة تخطيط الفواتير الشهرية الخاصة بالخدمة
              </h2>
              <p className="mt-2 text-sm leading-6 text-zinc-400">
                المكان جاهز لإضافة تصميم مخصص، رفع الفواتير، سجل المدفوعات، ومزامنة Firestore.
              </p>
            </div>
            <div className="rounded-2xl border border-blue-400/20 bg-blue-500/10 p-4 text-blue-200">
              <Database className="h-7 w-7" />
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
