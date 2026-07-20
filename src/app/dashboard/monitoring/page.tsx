"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Building2,
  Camera,
  Cpu,
  DoorOpen,
  Gauge,
  Globe2,
  HardDrive,
  Headphones,
  Network,
  PhoneCall,
  Router,
  Server,
  ShieldCheck,
  Signal,
  Wifi,
} from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";

type Status = "online" | "warning" | "offline";

type LoadState = {
  alexPing: number;
  ksaPing: number;
  cpu: Record<string, number>;
  ram: Record<string, number>;
  throughput: Record<string, number>;
};

type TerminalEvent = {
  id: number;
  text: string;
  tone: "cyan" | "emerald" | "amber" | "red";
};

const clamp = (value: number, min = 4, max = 96) =>
  Math.min(max, Math.max(min, value));

const jitter = (value: number, spread = 3, min = 0, max = 100) =>
  clamp(value + Math.round((Math.random() * 2 - 1) * spread), min, max);

const statusStyles: Record<Status, string> = {
  online:
    "border-emerald-300/35 bg-emerald-500/10 text-emerald-100 shadow-[0_0_18px_rgba(16,185,129,0.16)]",
  warning:
    "border-amber-300/35 bg-amber-500/10 text-amber-100 shadow-[0_0_18px_rgba(251,191,36,0.16)]",
  offline:
    "border-red-300/35 bg-red-500/10 text-red-100 shadow-[0_0_18px_rgba(248,113,113,0.16)]",
};

const statusDot: Record<Status, string> = {
  online: "bg-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.9)]",
  warning: "bg-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.9)]",
  offline:
    "animate-pulse bg-red-400 shadow-[0_0_14px_rgba(248,113,113,0.95)]",
};

const initialLoads: LoadState = {
  alexPing: 12,
  ksaPing: 45,
  cpu: {
    dc01: 31,
    dc02: 42,
    dc03: 27,
    ksaAd: 38,
    sophosAlex: 46,
    mikrotikAlex: 34,
    draytekAlex: 29,
    unifiAlex: 51,
    sophosKsa: 41,
    ciscoKsa: 56,
    localPbx: 33,
    cloudBridge: 24,
  },
  ram: {
    dc01: 58,
    dc02: 63,
    dc03: 49,
    ksaAd: 61,
    sophosAlex: 55,
    mikrotikAlex: 44,
    draytekAlex: 37,
    unifiAlex: 68,
    sophosKsa: 57,
    ciscoKsa: 52,
    localPbx: 46,
    cloudBridge: 39,
  },
  throughput: {
    sophosAlex: 820,
    mikrotikAlex: 640,
    draytekAlex: 210,
    unifiAlex: 390,
    sophosKsa: 570,
    ciscoKsa: 760,
    pbxAlex: 84,
    cctvAlex: 310,
    accessAlex: 42,
    localCall: 96,
    cloudCall: 124,
  },
};

const eventTemplates = [
  {
    tone: "red" as const,
    en: "Sophos Firewall [Alex]: Blocked unauthorized intrusion attempt on port 443",
    ar: "Sophos Firewall [الإسكندرية]: تم حظر محاولة دخول غير مصرح بها على منفذ 443",
  },
  {
    tone: "emerald" as const,
    en: "FreePBX [Alex]: Extension 142 registered successfully",
    ar: "FreePBX [الإسكندرية]: تم تسجيل التحويلة 142 بنجاح",
  },
  {
    tone: "cyan" as const,
    en: "Cisco Switch [SA]: Port Gi0/1 speed auto-negotiated to 1000Mbps",
    ar: "Cisco Switch [السعودية]: منفذ Gi0/1 تفاوض تلقائياً على سرعة 1000Mbps",
  },
  {
    tone: "amber" as const,
    en: "UniFi Controller [Alex]: Wireless adoption queue synchronized",
    ar: "UniFi Controller [الإسكندرية]: تمت مزامنة قائمة اعتماد نقاط الاتصال",
  },
  {
    tone: "cyan" as const,
    en: "Tailscale Mesh: Subnet route heartbeat accepted from KSA Branch",
    ar: "Tailscale Mesh: تم قبول نبضة مسار الشبكة من فرع السعودية",
  },
];

function StatusBadge({
  status,
  language,
}: {
  status: Status;
  language: "ar" | "en";
}) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] ${statusStyles[status]}`}
    >
      <span className={`h-2 w-2 rounded-full ${statusDot[status]}`} />
      {status === "online"
        ? language === "ar"
          ? "متصل"
          : "Online"
        : status === "warning"
          ? language === "ar"
            ? "تحذير"
            : "Warning"
          : language === "ar"
            ? "متوقف"
            : "Offline"}
    </span>
  );
}

function LoadBar({
  label,
  value,
  tone = "from-cyan-400 to-emerald-300",
}: {
  label: string;
  value: number;
  tone?: string;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
        <span>{label}</span>
        <span className="font-mono text-slate-200">{value}%</span>
      </div>
      <div className="h-2 rounded-full bg-slate-800">
        <motion.div
          className={`h-full rounded-full bg-gradient-to-r ${tone} shadow-[0_0_14px_rgba(34,211,238,0.22)]`}
          animate={{ width: `${value}%` }}
          transition={{ type: "spring", stiffness: 120, damping: 18 }}
        />
      </div>
    </div>
  );
}

function ServerCard({
  title,
  role,
  id,
  loads,
  uptime,
  status = "online",
}: {
  title: string;
  role: string;
  id: string;
  loads: LoadState;
  uptime: string;
  status?: Status;
}) {
  return (
    <motion.div
      layout
      className="rounded-2xl border border-white/10 bg-slate-950/80 p-4 backdrop-blur-2xl"
    >
      <div className="mb-4 space-y-3">
        <div className="flex justify-end">
          <StatusBadge status={status} language="en" />
        </div>
        <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-3">
          <div className="rounded-xl border border-cyan-300/25 bg-cyan-500/10 p-2 text-cyan-200">
            <Server className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h4 className="whitespace-nowrap text-base font-bold leading-tight tracking-tight text-white">
              {title}
            </h4>
            <p className="mt-1 min-h-[32px] text-xs leading-4 text-slate-400">
              {role}
            </p>
          </div>
        </div>
      </div>
      <div className="space-y-3">
        <LoadBar label="CPU" value={loads.cpu[id] ?? 0} />
        <LoadBar label="RAM" value={loads.ram[id] ?? 0} tone="from-violet-400 to-cyan-300" />
      </div>
      <p className="mt-4 font-mono text-xs text-emerald-200">
        Uptime: {uptime}
      </p>
    </motion.div>
  );
}

function NodeCard({
  icon: Icon,
  title,
  ip,
  status,
  throughput,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  ip: string;
  status: Status;
  throughput: number;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <div className="mb-3 space-y-3">
        <div className="flex justify-end">
          <StatusBadge status={status} language="en" />
        </div>
        <div className="grid grid-cols-[44px_minmax(0,1fr)] items-center gap-3">
          <div className="rounded-xl border border-white/10 bg-slate-950/70 p-2 text-cyan-200">
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="whitespace-normal text-base font-semibold leading-tight text-white">
              {title}
            </p>
            <p className="font-mono text-xs text-slate-400">{ip}</p>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2">
        <span className="text-xs text-slate-400">Throughput</span>
        <span className="font-mono text-sm font-bold text-cyan-100">
          {throughput} Mbps
        </span>
      </div>
    </div>
  );
}

function LiveServerVisual({ tone = "cyan" }: { tone?: "cyan" | "violet" }) {
  const glow =
    tone === "cyan"
      ? "rgba(34,211,238,0.55)"
      : "rgba(167,139,250,0.55)";
  const led = tone === "cyan" ? "bg-cyan-300" : "bg-violet-300";
  const border = tone === "cyan" ? "border-cyan-300/25" : "border-violet-300/25";
  const wash = tone === "cyan" ? "from-cyan-400/20" : "from-violet-400/20";

  return (
    <div className="pointer-events-none relative h-24 w-40 shrink-0 sm:h-28 sm:w-48">
      <div className={`absolute inset-0 rounded-3xl bg-gradient-to-l ${wash} via-transparent to-transparent blur-2xl`} />
      <motion.div
        className={`absolute right-1 top-2 h-20 w-28 rounded-2xl border ${border} bg-slate-950/75 p-2 shadow-[0_18px_45px_rgba(2,6,23,0.55)] sm:h-24 sm:w-36`}
        style={{
          boxShadow: `0 0 34px ${glow}, inset 0 1px 0 rgba(255,255,255,0.08)`,
          transform: "perspective(520px) rotateY(-18deg) rotateX(6deg)",
        }}
        animate={{ y: [0, -3, 0] }}
        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
      >
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="mb-2 flex h-5 items-center justify-between rounded-lg border border-white/10 bg-white/[0.05] px-2 last:mb-0"
          >
            <div className="flex gap-1">
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  className={`h-1.5 w-1.5 rounded-full ${led} shadow-[0_0_10px_rgba(45,212,191,0.9)]`}
                  style={{ animation: `pulse 1.4s ${row * 0.18 + dot * 0.12}s infinite` }}
                />
              ))}
            </div>
            <div className="h-1 w-12 rounded-full bg-slate-700/80">
              <motion.div
                className={`h-full rounded-full ${led}`}
                animate={{ width: ["35%", "86%", "48%"] }}
                transition={{ duration: 2 + row * 0.45, repeat: Infinity, ease: "easeInOut" }}
              />
            </div>
          </div>
        ))}
      </motion.div>
      <motion.div
        className={`absolute bottom-2 left-3 h-px w-32 bg-gradient-to-r from-transparent ${tone === "cyan" ? "via-cyan-300" : "via-violet-300"} to-transparent`}
        animate={{ opacity: [0.25, 1, 0.25], scaleX: [0.75, 1, 0.75] }}
        transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut" }}
      />
    </div>
  );
}

export default function MonitoringPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const [loads, setLoads] = useState<LoadState>(initialLoads);
  const [events, setEvents] = useState<TerminalEvent[]>(() =>
    eventTemplates.slice(0, 3).map((event, index) => ({
      id: index,
      text: isAr ? event.ar : event.en,
      tone: event.tone,
    }))
  );

  useEffect(() => {
    const interval = window.setInterval(() => {
      setLoads((prev) => {
        const nextCpu = Object.fromEntries(
          Object.entries(prev.cpu).map(([key, value]) => [key, jitter(value, 3)])
        );
        const nextRam = Object.fromEntries(
          Object.entries(prev.ram).map(([key, value]) => [key, jitter(value, 3)])
        );
        const nextThroughput = Object.fromEntries(
          Object.entries(prev.throughput).map(([key, value]) => [
            key,
            jitter(value, 24, 10, 990),
          ])
        );

        return {
          alexPing: jitter(prev.alexPing, 3, 8, 25),
          ksaPing: jitter(prev.ksaPing, 3, 35, 65),
          cpu: nextCpu as Record<string, number>,
          ram: nextRam as Record<string, number>,
          throughput: nextThroughput as Record<string, number>,
        };
      });

      const template =
        eventTemplates[Math.floor(Math.random() * eventTemplates.length)];
      setEvents((prev) =>
        [
          {
            id: Date.now(),
            text: isAr ? template.ar : template.en,
            tone: template.tone,
          },
          ...prev,
        ].slice(0, 18)
      );
    }, 3000);

    return () => window.clearInterval(interval);
  }, [isAr]);

  useEffect(() => {
    setEvents((prev) =>
      prev.map((event, index) => {
        const template = eventTemplates[index % eventTemplates.length];
        return { ...event, text: isAr ? template.ar : template.en };
      })
    );
  }, [isAr]);

  const alexServers = useMemo(
    () => [
      ["DC-ALEX-01", "Primary Domain Controller", "dc01", "42d 18h"],
      ["DC-ALEX-02", "Replication Domain Controller", "dc02", "38d 04h"],
      ["DC-ALEX-03", "DNS / GPO Domain Controller", "dc03", "55d 09h"],
    ],
    []
  );

  return (
    <div className="space-y-6 text-slate-100" dir={isAr ? "rtl" : "ltr"}>
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-slate-950/80 p-6 shadow-[0_0_80px_rgba(34,211,238,0.14)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.06)_1px,transparent_1px)] bg-[size:30px_30px] opacity-40" />
        <div className="relative">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
            <Activity className="h-3.5 w-3.5" />
            {isAr ? "مركز مراقبة الأنظمة الحية | NOC Control Tower" : "NOC Infrastructure Monitoring Control Tower"}
          </p>
          <h1 className="neon-title text-2xl font-bold tracking-tight text-white sm:text-4xl">
            {isAr ? "جسر البنية التحتية بين مصر والسعودية" : "Inter-Continental Infrastructure Bridge"}
          </h1>
          <p className="mt-3 max-w-4xl text-sm leading-7 text-slate-200/90">
            {isAr
              ? "شاشة تشغيل حية لمراقبة السيرفرات، الشبكات، أنظمة الاتصالات، والربط الآمن بين الفروع."
              : "A live operations surface for servers, networks, telephony systems, and secure branch connectivity."}
          </p>
        </div>
      </section>

      <section className="rounded-3xl border border-white/10 bg-slate-950/80 p-5 backdrop-blur-2xl">
        <div className="grid gap-5 lg:grid-cols-[1fr_auto_1fr] lg:items-center">
          <div className="relative overflow-hidden rounded-2xl border border-cyan-300/20 bg-cyan-500/10 p-4 sm:[padding-inline-end:13rem]">
            <p className="text-xs text-cyan-100">{isAr ? "العقدة الرئيسية" : "Master Node"}</p>
            <h2 className="mt-2 text-xl font-bold text-white">
              {isAr ? "فرع جمهورية مصر العربية | Alexandria HQ" : "Alexandria HQ | Egypt Branch"}
            </h2>
            <p className="mt-2 font-mono text-sm text-cyan-200">
              Ping {loads.alexPing}ms
            </p>
            <div className="absolute top-1/2 hidden -translate-y-1/2 sm:block [inset-inline-end:1rem]">
              <LiveServerVisual tone="cyan" />
            </div>
          </div>

          <div className="relative flex min-h-28 items-center justify-center">
            <div className="absolute h-px w-full bg-gradient-to-r from-cyan-300 via-emerald-300 to-violet-300 shadow-[0_0_18px_rgba(34,211,238,0.5)]" />
            <motion.div
              className="absolute h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_18px_rgba(16,185,129,0.9)]"
              animate={{ x: [-110, 110, -110] }}
              transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
            />
            <div className="relative rounded-2xl border border-emerald-300/30 bg-slate-950/90 px-4 py-3 text-center backdrop-blur-2xl">
              <p className="font-mono text-xs text-emerald-200">
                IPsec VPN Tunnel / Tailscale
              </p>
              <div className="mt-2 flex justify-center gap-3 text-[11px] text-slate-300">
                <span>Active 🟢</span>
                <span>Loss 0%</span>
              </div>
            </div>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-violet-300/20 bg-violet-500/10 p-4 sm:[padding-inline-end:13rem]">
            <p className="text-xs text-violet-100">{isAr ? "العقدة الإقليمية" : "Regional Node"}</p>
            <h2 className="mt-2 text-xl font-bold text-white">
              {isAr ? "فرع المملكة العربية السعودية | KSA Branch" : "KSA Branch | Saudi Arabia"}
            </h2>
            <p className="mt-2 font-mono text-sm text-violet-200">
              Ping {loads.ksaPing}ms
            </p>
            <div className="absolute top-1/2 hidden -translate-y-1/2 sm:block [inset-inline-end:1rem]">
              <LiveServerVisual tone="violet" />
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-5 rounded-3xl border border-white/10 bg-slate-950/80 p-5 backdrop-blur-2xl">
          <h2 className="flex items-center gap-2 text-xl font-bold text-white">
            <Building2 className="h-6 w-6 text-cyan-200" />
            {isAr ? "إسكندرية، مصر" : "Alexandria Infrastructure"}
          </h2>

          <div>
            <h3 className="mb-3 text-sm font-bold text-cyan-100">
              {isAr ? "سيرفرات الـ Active Directory" : "Active Directory Servers"}
            </h3>
            <div className="grid gap-3 lg:grid-cols-3">
              {alexServers.map(([title, role, id, uptime]) => (
                <ServerCard
                  key={id}
                  title={title}
                  role={role}
                  id={id}
                  loads={loads}
                  uptime={uptime}
                />
              ))}
            </div>
          </div>

          <div>
            <h3 className="mb-3 text-sm font-bold text-cyan-100">
              {isAr ? "الشبكات والحماية" : "Network Core"}
            </h3>
            <div className="grid gap-3 md:grid-cols-2">
              <NodeCard icon={ShieldCheck} title="Sophos Firewall PC" ip="10.10.0.1" status="online" throughput={loads.throughput.sophosAlex} />
              <NodeCard icon={Router} title="MikroTik Router" ip="10.10.0.2" status="online" throughput={loads.throughput.mikrotikAlex} />
              <NodeCard icon={Wifi} title="DrayTek Router" ip="10.10.0.3" status="warning" throughput={loads.throughput.draytekAlex} />
              <NodeCard icon={Network} title="UniFi Controller" ip="10.10.0.20" status="online" throughput={loads.throughput.unifiAlex} />
            </div>
          </div>

          <div>
            <h3 className="mb-3 text-sm font-bold text-cyan-100">
              {isAr ? "الأنظمة المتخصصة" : "Specialized Systems"}
            </h3>
            <div className="grid gap-3 md:grid-cols-3">
              <NodeCard icon={PhoneCall} title="Local PBX System" ip="10.10.5.10" status="online" throughput={loads.throughput.pbxAlex} />
              <NodeCard icon={Camera} title="CCTV Cams Array" ip="10.10.6.0/24" status="warning" throughput={loads.throughput.cctvAlex} />
              <NodeCard icon={DoorOpen} title="Access Control Gateway" ip="10.10.7.5" status="online" throughput={loads.throughput.accessAlex} />
            </div>
          </div>
        </div>

        <div className="space-y-5 rounded-3xl border border-white/10 bg-slate-950/80 p-5 backdrop-blur-2xl">
          <h2 className="flex items-center gap-2 text-xl font-bold text-white">
            <Globe2 className="h-6 w-6 text-violet-200" />
            {isAr ? "المملكة العربية السعودية" : "KSA Infrastructure"}
          </h2>

          <div>
            <h3 className="mb-3 text-sm font-bold text-violet-100">
              {isAr ? "السيرفرات والشبكة" : "Servers & Network"}
            </h3>
            <div className="grid gap-3 md:grid-cols-3">
              <ServerCard title="KSA-AD-2022" role="Windows Server 2022 AD" id="ksaAd" loads={loads} uptime="31d 12h" />
              <NodeCard icon={ShieldCheck} title="Sophos Firewall" ip="172.16.0.1" status="online" throughput={loads.throughput.sophosKsa} />
              <NodeCard icon={Network} title="Cisco Switches Stack" ip="172.16.0.10" status="online" throughput={loads.throughput.ciscoKsa} />
            </div>
          </div>

          <div>
            <h3 className="mb-3 text-sm font-bold text-violet-100">
              {isAr ? "أنظمة الاتصالات الكول سنتر" : "Telephony Matrix"}
            </h3>
            <div className="grid gap-3 md:grid-cols-2">
              <NodeCard icon={Headphones} title="Local Call Center System" ip="172.16.8.15" status="online" throughput={loads.throughput.localCall} />
              <NodeCard icon={Signal} title="Cloud Call Center Bridge" ip="cloud.taskedin.voice" status="online" throughput={loads.throughput.cloudCall} />
            </div>
          </div>

          <div>
            <h3 className="mb-3 text-sm font-bold text-violet-100">
              {isAr ? "المحطات الطرفية" : "Endpoints Pulse"}
            </h3>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                <Cpu className="h-6 w-6 text-cyan-200" />
                <p className="mt-4 text-4xl font-bold tracking-tight text-white">84</p>
                <p className="mt-1 text-sm text-slate-400">
                  {isAr ? "محطات موظفين نشطة" : "Active Employee Workstations"}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                <HardDrive className="h-6 w-6 text-emerald-200" />
                <p className="mt-4 text-4xl font-bold tracking-tight text-white">37</p>
                <p className="mt-1 text-sm text-slate-400">
                  {isAr ? "هواتف IP مسجلة" : "Registered IP Phones"}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-amber-300/20 bg-amber-500/10 p-4">
            <div className="flex items-center gap-2 text-amber-100">
              <Gauge className="h-5 w-5" />
              <span className="font-bold">
                {isAr ? "مؤشر الصحة العام" : "Overall Health Index"}
              </span>
            </div>
            <LoadBar label={isAr ? "استقرار الخدمات" : "Service Stability"} value={92} tone="from-emerald-300 to-cyan-300" />
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-cyan-500/30 bg-black/90 p-4 backdrop-blur-2xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="font-mono text-sm font-bold text-cyan-300">
            {isAr ? "طرفية تنبيهات الأمن السيبراني" : "Cyber Alerts Terminal"}
          </h2>
          <span className="h-2 w-2 animate-pulse rounded-full bg-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.9)]" />
        </div>
        <div className="h-32 overflow-y-auto rounded-lg border border-cyan-500/30 bg-black/90 p-4 font-mono text-xs leading-6 text-cyan-400">
          {events.map((event) => (
            <p
              key={event.id}
              className={
                event.tone === "red"
                  ? "text-red-300"
                  : event.tone === "amber"
                    ? "text-amber-300"
                    : event.tone === "emerald"
                      ? "text-emerald-300"
                      : "text-cyan-300"
              }
            >
              [{new Date(event.id).toLocaleTimeString(isAr ? "ar-EG" : "en-US")}]{" "}
              {event.text}
            </p>
          ))}
        </div>
      </section>
    </div>
  );
}
