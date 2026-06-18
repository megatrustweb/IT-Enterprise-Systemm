"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FileText, Trash2, ExternalLink, ArrowLeft, Gauge } from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";

interface ServiceCard {
  id: string;
  name: string;
  name_ar: string;
  abbreviation: string;
  category: 'active' | 'cancelled';
  status: 'active' | 'cancelled' | 'pending';
  monthly_cost?: number;
  renewal_date?: string;
  description?: string;
}

const predefinedServices: ServiceCard[] = [
  // Core Billing Accounts (Active)
  { id: 'hetzner', name: 'Hetzner', name_ar: 'هيتزنر', abbreviation: 'H', category: 'active', status: 'active' },
  { id: 'adobe', name: 'Adobe', name_ar: 'أدوبي', abbreviation: 'A', category: 'active', status: 'active' },
  { id: 'namecheap', name: 'Name.com', name_ar: 'نيم.كوم', abbreviation: 'N', category: 'active', status: 'active' },
  { id: 'sendgrid', name: 'Sendgrid-Twilio', name_ar: 'سيند جريد-تويليو', abbreviation: 'S', category: 'active', status: 'active' },
  { id: 'oursms', name: 'OurSMS KSA', name_ar: 'أور اس ام اس', abbreviation: 'OK', category: 'active', status: 'active' },
  { id: 'freepik', name: 'FreePK', name_ar: 'فري بيك', abbreviation: 'F', category: 'active', status: 'active' },
  { id: 'respond', name: 'Respond', name_ar: 'ريسبوند', abbreviation: 'R', category: 'active', status: 'active' },
  
  // Second Row
  { id: 'vercel', name: 'Vercel', name_ar: 'فيرسيل', abbreviation: 'V', category: 'active', status: 'active' },
  { id: 'cloudflare', name: 'Cloud Flare', name_ar: 'كلاود فلير', abbreviation: 'CF', category: 'active', status: 'active' },
  { id: 'figma', name: 'Figma', name_ar: 'فيجما', abbreviation: 'F', category: 'active', status: 'active' },
  { id: 'chatgpt', name: 'ChatGPT', name_ar: 'شات جي بي تي', abbreviation: 'C', category: 'active', status: 'active' },
  { id: 'stc', name: 'STC KSA', name_ar: 'اس تي سي', abbreviation: 'SK', category: 'active', status: 'active' },
  { id: 'vodafone', name: 'Vodafone Business Bill', name_ar: 'فودافون بزنس', abbreviation: 'VB', category: 'active', status: 'active' },
  { id: 'gsuite', name: 'Google Suite', name_ar: 'جوجل سويت', abbreviation: 'GS', category: 'active', status: 'active' },
  
  // Third Row  
  { id: 'google100gb', name: 'Google one 100GB', name_ar: 'جوجل ون 100 جيجا', abbreviation: 'GO', category: 'active', status: 'active' },
  { id: 'gemini', name: 'Google Gemini', name_ar: 'جوجل جيميني', abbreviation: 'GG', category: 'active', status: 'active' },
  { id: 'gcloud', name: 'Google Cloud FreeTier', name_ar: 'جوجل كلاود', abbreviation: 'GC', category: 'active', status: 'active' },
  { id: 'veo3', name: 'Google VEO3 مؤثر', name_ar: 'جوجل فيو3', abbreviation: 'V3', category: 'active', status: 'active' },
  { id: 'elevenlabs', name: 'ElevenLabs', name_ar: 'إليفن لابس', abbreviation: 'E', category: 'active', status: 'active' },
  { id: 'lebara', name: 'Lebara E-SIM', name_ar: 'ليبارا إي سيم', abbreviation: 'LE', category: 'active', status: 'active' },
  { id: 'nomad', name: 'Nomad ( E-SIM )', name_ar: 'نومد إي سيم', abbreviation: 'NE', category: 'active', status: 'active' },
  
  // Fourth Row
  { id: 'whysms', name: 'WhySMS', name_ar: 'واي اس ام اس', abbreviation: 'W', category: 'active', status: 'active' },
  { id: 'smaller', name: 'Smaller', name_ar: 'سمولر', abbreviation: 'S', category: 'active', status: 'active' },
  { id: 'payment', name: 'Payment', name_ar: 'بايمنت', abbreviation: 'P', category: 'active', status: 'active' },
];

export default function InvoicesPage() {
  const router = useRouter();
  const { language, t } = useLanguage();
  const [activeServices, setActiveServices] = useState<ServiceCard[]>([]);
  const [cancelledServices, setCancelledServices] = useState<ServiceCard[]>([]);
  const [isAuthorized, setIsAuthorized] = useState(false);

  useEffect(() => {
    const hasSession = localStorage.getItem("ops_matrix_auth") === "true";
    if (!hasSession) {
      router.push("/login");
      return;
    }
    setIsAuthorized(true);
    
    // Filter services by category
    setActiveServices(predefinedServices.filter(s => s.category === 'active'));
    setCancelledServices(predefinedServices.filter(s => s.category === 'cancelled'));
  }, [router]);

  if (!isAuthorized) return null;

  const textAlignClass = language === "ar" ? "text-right" : "text-left";

  return (
    <main 
      className={`min-h-screen bg-transparent ${textAlignClass} text-slate-100`}
      dir={language === "ar" ? "rtl" : "ltr"}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_10%_10%,rgba(14,165,233,0.16),transparent_35%),radial-gradient(circle_at_80%_20%,rgba(16,185,129,0.12),transparent_32%),radial-gradient(circle_at_60%_80%,rgba(244,63,94,0.12),transparent_35%)]" />

      <div className="relative mx-auto w-full max-w-[1600px] p-4 sm:p-6">
        {/* Navigation Header */}
        <nav className="flex items-center justify-between rounded-2xl border border-slate-700/50 bg-slate-950/60 backdrop-blur-xl p-4 mb-6">
          <div className="flex items-center gap-6">
            <Link 
              href="/dashboard" 
              className="flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-600/40 text-slate-300 font-medium text-sm hover:border-slate-500/60 hover:text-white transition-all"
            >
              <Gauge className="h-4 w-4" />
              {language === "ar" ? "الرئيسية" : "Dashboard"}
            </Link>
            <Link 
              href="/dashboard/invoices" 
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 font-medium text-sm hover:bg-cyan-500/30 transition-all"
            >
              <FileText className="h-4 w-4" />
              {language === "ar" ? "الفواتير والاشتراكات" : "Invoices & Subscriptions"}
            </Link>
          </div>
          <div className="text-xs text-slate-400">
            {language === "ar" ? "مركز الفواتير والاشتراكات" : "Billing & Subscriptions Center"}
          </div>
        </nav>



        {/* Hero Header */}
        <motion.header
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="glass-panel mb-8 rounded-3xl p-6 sm:p-8"
        >
          <div className="mb-4">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-400/10 px-3 py-1 text-xs text-cyan-200">
              <FileText className="h-3.5 w-3.5" />
              {language === "ar" ? "الاشتراكات والفواتير الشهرية" : "MONTHLY SUBSCRIPTIONS & INVOICES"}
            </p>
            <h1 className="neon-title text-2xl font-bold tracking-tight sm:text-4xl">
              {language === "ar" ? "مركز الفواتير الشهرية" : "Monthly Invoices Center"}
            </h1>
            <p className="mt-3 max-w-3xl text-sm text-slate-200/90 sm:text-base">
              {language === "ar" 
                ? "مساحة عمل نظيفة لفحص خدمات الفواتير الشهرية وفتح كل صفحة إدارة مستقلة."
                : "A clean workspace for scanning monthly billing services and opening each independent management page."
              }
            </p>
          </div>
        </motion.header>

        {/* Summary Cards */}
        <div className="mb-8 grid gap-6 md:grid-cols-2">
          {/* Active Services Card */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.1, duration: 0.45 }}
            className="glass-panel rounded-2xl p-6 border border-cyan-400/20 bg-slate-950/75 backdrop-blur-2xl"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl border border-cyan-300/20 bg-cyan-400/10">
                  <FileText className="h-5 w-5 text-cyan-300" />
                </div>
                <div>
                  <h3 className="text-white font-bold text-lg">
                    {language === "ar" ? "حسابات الفواتير الأساسية" : "Core Billing Accounts"}
                  </h3>
                  <p className="text-slate-400 text-sm">
                    {language === "ar" ? "حسابات الفواتير الشهرية والسنوية النشطة" : "Active monthly and yearly billing accounts"}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <div className="text-cyan-300 font-bold text-sm">
                  {language === "ar" ? "نشط" : "Active"}
                </div>
                <div className="text-2xl font-bold text-white">{activeServices.length}</div>
              </div>
            </div>
          </motion.div>

          {/* Cancelled Services Card */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.15, duration: 0.45 }}
            className="glass-panel rounded-2xl p-6 border border-rose-400/20 bg-slate-950/75 backdrop-blur-2xl"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl border border-rose-300/20 bg-rose-400/10">
                  <Trash2 className="h-5 w-5 text-rose-300" />
                </div>
                <div>
                  <h3 className="text-white font-bold text-lg">
                    {language === "ar" ? "الحسابات الملغاة" : "Cancelled Accounts"}
                  </h3>
                  <p className="text-slate-400 text-sm">
                    {language === "ar" ? "أرشيف الاشتراكات الملغاة أو المعطلة" : "Cancelled or disabled subscriptions archive"}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <div className="text-rose-300 font-bold text-sm">
                  {language === "ar" ? "مفتوح" : "Open"}
                </div>
                <div className="text-2xl font-bold text-white">{cancelledServices.length}</div>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Core Billing Accounts Section */}
        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.45 }}
          className="mb-8"
        >
          <div className="glass-panel rounded-3xl p-6 sm:p-8 bg-slate-950/75 backdrop-blur-2xl">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="text-white font-bold text-xl mb-2">
                  {language === "ar" ? "حسابات الفواتير الأساسية" : "Core Billing Accounts"}
                </h2>
                <p className="text-slate-400 text-sm">
                  {language === "ar" 
                    ? "اختر بطاقة خدمة نشطة لفتح مساحة عمل الفواتير الشهرية الخاصة بها."
                    : "Select an active service card to open its monthly invoice workspace."
                  }
                </p>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <div className="text-cyan-300 font-bold">
                  {activeServices.length} {language === "ar" ? "خدمات" : "services"}
                </div>
              </div>
            </div>

            {/* Services Grid */}
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-4">
              {activeServices.map((service, index) => (
                <motion.div
                  key={service.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3 + (index * 0.05), duration: 0.35 }}
                  className="group"
                >
                  <button className="w-full glass-card rounded-xl p-4 border border-slate-700/50 bg-slate-900/60 backdrop-blur-xl hover:border-cyan-400/40 hover:bg-slate-800/70 transition-all duration-300 hover:drop-shadow-[0_0_15px_rgba(34,211,238,0.25)]">
                    {/* Service Icon */}
                    <div className="flex flex-col items-center text-center">
                      <div className="w-12 h-12 rounded-lg bg-slate-800/80 border border-slate-600/40 flex items-center justify-center mb-3 group-hover:border-cyan-400/60 transition-all">
                        <span className="text-cyan-300 font-bold text-lg">
                          {service.abbreviation}
                        </span>
                      </div>
                      
                      {/* Service Name */}
                      <h3 className="text-white font-medium text-sm mb-1 line-clamp-2">
                        {language === "ar" ? service.name_ar : service.name}
                      </h3>
                      
                      {/* Status Indicator */}
                      <div className="flex items-center gap-1">
                        <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></div>
                        <span className="text-emerald-300 text-xs">
                          {language === "ar" ? "نشط" : "Active"}
                        </span>
                      </div>
                    </div>
                  </button>
                </motion.div>
              ))}
            </div>
          </div>
        </motion.section>
      </div>
    </main>
  );
}