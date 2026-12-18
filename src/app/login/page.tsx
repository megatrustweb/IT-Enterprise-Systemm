"use client";

import Image from "next/image";
import { FormEvent, useMemo, useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Server, Database, Cpu, Network, Shield, Activity, Sun, Moon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/context/LanguageContext";
import { LanguageSwitcher } from "@/components/language-switcher";
import { resolveCallCenterAgentProfile } from "@/lib/call-center-agents";
import { itUserProfiles, type ItUsername } from "@/lib/it-user-pages";

// Admin credentials live ONLY on the server (env) now — verified by /api/auth/session.

const SIP_EXTENSION_BY_USERNAME: Record<string, string> = {
  m_2030: "4444",
  m_2031: "102",
  m_3002: "6666",
  m_5000: "60",
  m_4058: "20",
  m_748: "10010",
  m_518: "518",
  m_4085: "10",
  m_281: "50",
};

const createParticles = () => Array.from({ length: 60 }, (_, index) => ({
  id: index,
  left: `${Math.random() * 100}%`,
  top: `${Math.random() * 100}%`,
  delay: `${Math.random() * 5}s`,
  duration: `${8 + Math.random() * 12}s`,
  size: `${2 + Math.random() * 3}px`,
  color: index % 3 === 0 ? 'bg-cyan-400' : index % 3 === 1 ? 'bg-violet-400' : 'bg-emerald-400',
}));

const floatingIcons = [
  { Icon: Server, color: 'text-cyan-400', delay: 0, x: '15%', y: '20%' },
  { Icon: Database, color: 'text-violet-400', delay: 1, x: '80%', y: '25%' },
  { Icon: Cpu, color: 'text-emerald-400', delay: 2, x: '10%', y: '70%' },
  { Icon: Network, color: 'text-blue-400', delay: 1.5, x: '85%', y: '65%' },
  { Icon: Shield, color: 'text-cyan-300', delay: 0.5, x: '25%', y: '85%' },
  { Icon: Activity, color: 'text-violet-300', delay: 2.5, x: '75%', y: '80%' },
];

// Mega Trust Products - Floating Logos
const floatingProducts = [
  {
    name: 'Taskan',
    image: '/Logos/taskedin.jpg',
    delay: 0,
    x: '30%',
    y: '17%',
    color: 'from-blue-500/20 to-cyan-500/20'
  },
  {
    name: 'Sanad',
    image: '/Logos/Sanad.jpg',
    delay: 1.2,
    x: '72%',
    y: '18%',
    color: 'from-green-500/20 to-emerald-500/20'
  },
  {
    name: 'Mega ERP',
    image: '/Logos/mega erp.png',
    delay: 2.4,
    x: '27%',
    y: '58%',
    color: 'from-violet-500/20 to-purple-500/20'
  },
  {
    name: 'Birdy Dash Cam',
    image: '/Logos/Birdie.jpg',
    delay: 1.8,
    x: '76%',
    y: '68%',
    color: 'from-orange-500/20 to-red-500/20'
  },
  {
    name: 'Milicia',
    image: '/Logos/Melsya.jpg',
    delay: 0.8,
    x: '34%',
    y: '82%',
    color: 'from-pink-500/20 to-rose-500/20'
  },
];

const ENABLE_LOGIN_AMBIENCE = false;

// New brand palette — warm ink/amber/terracotta/sage, replacing the old cyan/violet
// "tech neon" look. Kept as plain JS values (not Tailwind arbitrary-value classes)
// so switching themes can never depend on Tailwind's build-time class scanner.
const LOGIN_THEME = {
  dark: {
    bg: "#1B1620",
    bgWash:
      "radial-gradient(circle at 20% 25%, rgba(227,169,76,0.16), transparent 40%), radial-gradient(circle at 82% 20%, rgba(204,122,92,0.14), transparent 38%), radial-gradient(circle at 50% 85%, rgba(147,172,121,0.12), transparent 45%)",
    dotPattern: "rgba(227,169,76,0.14)",
    cardBg: "rgba(42,34,47,0.62)",
    cardBorder: "rgba(227,169,76,0.2)",
    cardShadow:
      "0 35px 100px rgba(5,3,8,0.6), 0 0 70px rgba(204,122,92,0.14), inset 0 1px 0 rgba(255,255,255,0.07)",
    glowAmber: "rgba(227,169,76,0.22)",
    glowTerracotta: "rgba(204,122,92,0.22)",
    textPrimary: "#F3ECE6",
    textSecondary: "#B8A9AF",
    textMuted: "#8C7C82",
    amber: "#E3A94C",
    amberFill: "#E3A94C",
    terracotta: "#CC7A5C",
    terracottaFill: "#CC7A5C",
    sage: "#93AC79",
    ink: "#1E1822",
    inputBg: "rgba(255,255,255,0.05)",
    inputBorder: "rgba(255,255,255,0.1)",
    inputFocusBorder: "rgba(227,169,76,0.6)",
    inputFocusShadow: "0 0 0 3px rgba(227,169,76,0.18), 0 0 26px rgba(227,169,76,0.16)",
    chipBg: "rgba(255,255,255,0.06)",
    chipBorder: "rgba(255,255,255,0.13)",
  },
  light: {
    bg: "#FBF4E9",
    bgWash:
      "radial-gradient(circle at 20% 25%, rgba(156,100,37,0.12), transparent 40%), radial-gradient(circle at 82% 20%, rgba(139,83,64,0.1), transparent 38%), radial-gradient(circle at 50% 85%, rgba(79,107,58,0.09), transparent 45%)",
    dotPattern: "rgba(156,100,37,0.14)",
    cardBg: "rgba(255,255,255,0.66)",
    cardBorder: "rgba(43,32,23,0.1)",
    cardShadow:
      "0 35px 90px rgba(80,58,30,0.18), 0 0 60px rgba(139,83,64,0.08), inset 0 1px 0 rgba(255,255,255,0.6)",
    glowAmber: "rgba(156,100,37,0.14)",
    glowTerracotta: "rgba(139,83,64,0.14)",
    textPrimary: "#2B2017",
    textSecondary: "#6B5945",
    textMuted: "#99886F",
    amber: "#9C6425",
    amberFill: "#D99A3D",
    terracotta: "#8B5340",
    terracottaFill: "#C97C5E",
    sage: "#4F6B3A",
    ink: "#1E1822",
    inputBg: "rgba(43,32,23,0.04)",
    inputBorder: "rgba(43,32,23,0.12)",
    inputFocusBorder: "rgba(156,100,37,0.5)",
    inputFocusShadow: "0 0 0 3px rgba(156,100,37,0.12), 0 0 22px rgba(156,100,37,0.1)",
    chipBg: "rgba(43,32,23,0.05)",
    chipBorder: "rgba(43,32,23,0.1)",
  },
} as const;

function DataCenterVisualization() {
  return (
    <div className="absolute inset-0 overflow-hidden">
      {/* Egypt - Alexandria Data Center */}
      <motion.div
        initial={{ opacity: 0, x: -100 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 0.5, duration: 1 }}
        className="absolute left-[8%] top-[25%] flex flex-col items-center"
      >
        <div className="group relative h-48 w-48 overflow-hidden rounded-3xl border-2 border-cyan-300/50 shadow-[0_0_50px_rgba(34,211,238,0.4)] backdrop-blur-sm">
          {/* Real Server Room Image */}
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-blue-900 to-slate-800">
            {/* Simulated Server Racks */}
            <div className="absolute inset-0 grid grid-cols-3 gap-2 p-4">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="relative overflow-hidden rounded-lg border border-cyan-500/30 bg-slate-950/80">
                  {/* Server Lights */}
                  <div className="flex gap-1 p-1">
                    {Array.from({ length: 3 }).map((_, j) => (
                      <motion.div
                        key={j}
                        className="h-1 w-1 rounded-full bg-emerald-400"
                        animate={{ opacity: [0.3, 1, 0.3] }}
                        transition={{
                          duration: 1.5,
                          repeat: Infinity,
                          delay: (i + j) * 0.1,
                        }}
                      />
                    ))}
                  </div>
                  {/* Server Panels */}
                  <div className="space-y-0.5 p-1">
                    <div className="h-1 bg-cyan-500/20 rounded" />
                    <div className="h-1 bg-cyan-500/30 rounded" />
                  </div>
                </div>
              ))}
            </div>
            {/* Glowing Effect */}
            <div className="absolute inset-0 bg-gradient-to-t from-cyan-500/20 via-transparent to-transparent" />
          </div>

          {/* Egypt Flag Inside Server */}
          <div className="absolute left-2 top-2 h-16 w-24 overflow-hidden rounded-lg border-2 border-white/30 shadow-[0_0_20px_rgba(255,255,255,0.3)]">
            <div className="h-full w-full">
              <div className="h-1/3 w-full bg-red-600" />
              <div className="flex h-1/3 w-full items-center justify-center bg-white">
                <div className="h-8 w-8 rounded-full bg-gradient-to-br from-yellow-400 to-yellow-600" />
              </div>
              <div className="h-1/3 w-full bg-black" />
            </div>
          </div>

          {/* Pulsing Border */}
          <motion.div
            className="absolute inset-0 rounded-3xl border-2 border-cyan-400"
            animate={{ opacity: [0.5, 1, 0.5] }}
            transition={{ duration: 2, repeat: Infinity }}
          />
        </div>

        <div className="mt-4 text-center">
          <p className="text-base font-bold text-cyan-100">Alexandria HQ</p>
          <p className="text-xs text-slate-400">Egypt Data Center 🇪🇬</p>
        </div>

        {/* Animated Server Icon */}
        <motion.div
          animate={{
            scale: [1, 1.15, 1],
            boxShadow: [
              '0 0 20px rgba(34,211,238,0.3)',
              '0 0 40px rgba(34,211,238,0.6)',
              '0 0 20px rgba(34,211,238,0.3)',
            ]
          }}
          transition={{ duration: 2, repeat: Infinity }}
          className="mt-4 rounded-xl border border-cyan-300/40 bg-cyan-500/20 p-3 backdrop-blur-sm"
        >
          <Server className="h-7 w-7 text-cyan-300" />
        </motion.div>
      </motion.div>

      {/* Saudi Arabia - Riyadh Data Center */}
      <motion.div
        initial={{ opacity: 0, x: 100 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 0.7, duration: 1 }}
        className="absolute right-[8%] top-[25%] flex flex-col items-center"
      >
        <div className="group relative h-48 w-48 overflow-hidden rounded-3xl border-2 border-emerald-300/50 shadow-[0_0_50px_rgba(16,185,129,0.4)] backdrop-blur-sm">
          {/* Real Server Room Image */}
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-green-900 to-slate-800">
            {/* Simulated Server Racks */}
            <div className="absolute inset-0 grid grid-cols-3 gap-2 p-4">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="relative overflow-hidden rounded-lg border border-emerald-500/30 bg-slate-950/80">
                  {/* Server Lights */}
                  <div className="flex gap-1 p-1">
                    {Array.from({ length: 3 }).map((_, j) => (
                      <motion.div
                        key={j}
                        className="h-1 w-1 rounded-full bg-green-400"
                        animate={{ opacity: [0.3, 1, 0.3] }}
                        transition={{
                          duration: 1.5,
                          repeat: Infinity,
                          delay: (i + j) * 0.15,
                        }}
                      />
                    ))}
                  </div>
                  {/* Server Panels */}
                  <div className="space-y-0.5 p-1">
                    <div className="h-1 bg-emerald-500/20 rounded" />
                    <div className="h-1 bg-emerald-500/30 rounded" />
                  </div>
                </div>
              ))}
            </div>
            {/* Glowing Effect */}
            <div className="absolute inset-0 bg-gradient-to-t from-emerald-500/20 via-transparent to-transparent" />
          </div>

          {/* Saudi Flag Inside Server */}
          <div className="absolute right-2 top-2 h-16 w-24 overflow-hidden rounded-lg border-2 border-white/30 shadow-[0_0_20px_rgba(255,255,255,0.3)]">
            <div className="flex h-full w-full items-center justify-center bg-green-600">
              <div className="text-center">
                <div className="text-3xl drop-shadow-[0_2px_4px_rgba(255,255,255,0.8)]">⚔️</div>
                <div className="mt-1 text-xs font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                  لا إله إلا الله
                </div>
              </div>
            </div>
          </div>

          {/* Pulsing Border */}
          <motion.div
            className="absolute inset-0 rounded-3xl border-2 border-emerald-400"
            animate={{ opacity: [0.5, 1, 0.5] }}
            transition={{ duration: 2, repeat: Infinity, delay: 0.5 }}
          />
        </div>

        <div className="mt-4 text-center">
          <p className="text-base font-bold text-emerald-100">Riyadh Branch</p>
          <p className="text-xs text-slate-400">KSA Data Center 🇸🇦</p>
        </div>

        {/* Animated Database Icon */}
        <motion.div
          animate={{
            scale: [1, 1.15, 1],
            boxShadow: [
              '0 0 20px rgba(16,185,129,0.3)',
              '0 0 40px rgba(16,185,129,0.6)',
              '0 0 20px rgba(16,185,129,0.3)',
            ]
          }}
          transition={{ duration: 2, repeat: Infinity, delay: 0.5 }}
          className="mt-4 rounded-xl border border-emerald-300/40 bg-emerald-500/20 p-3 backdrop-blur-sm"
        >
          <Database className="h-7 w-7 text-emerald-300" />
        </motion.div>
      </motion.div>

      {/* Enhanced Animated Connection Line */}
      <svg className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id="connectionGradient" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="rgb(34, 211, 238)" stopOpacity="0.8" />
            <stop offset="50%" stopColor="rgb(167, 139, 250)" stopOpacity="0.9" />
            <stop offset="100%" stopColor="rgb(16, 185, 129)" stopOpacity="0.8" />
          </linearGradient>
          <filter id="glow">
            <feGaussianBlur stdDeviation="3" result="coloredBlur"/>
            <feMerge>
              <feMergeNode in="coloredBlur"/>
              <feMergeNode in="SourceGraphic"/>
            </feMerge>
          </filter>
        </defs>

        {/* Main Connection Path */}
        <motion.path
          d="M 20% 40% Q 50% 20%, 80% 40%"
          stroke="url(#connectionGradient)"
          strokeWidth="4"
          fill="none"
          filter="url(#glow)"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{ duration: 2.5, delay: 1, repeat: Infinity, repeatDelay: 1 }}
        />

        {/* Secondary Path for depth */}
        <motion.path
          d="M 20% 40% Q 50% 20%, 80% 40%"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="2"
          fill="none"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 2.5, delay: 1.2, repeat: Infinity, repeatDelay: 1 }}
        />
      </svg>

      {/* Enhanced Data Packets */}
      <motion.div
        className="absolute h-4 w-4 rounded-full bg-cyan-400 shadow-[0_0_25px_rgba(34,211,238,1)]"
        animate={{
          left: ['20%', '50%', '80%'],
          top: ['40%', '25%', '40%'],
        }}
        transition={{ duration: 3, repeat: Infinity, ease: 'linear' }}
      >
        <div className="absolute inset-0 animate-ping rounded-full bg-cyan-400 opacity-75" />
      </motion.div>

      <motion.div
        className="absolute h-4 w-4 rounded-full bg-emerald-400 shadow-[0_0_25px_rgba(16,185,129,1)]"
        animate={{
          left: ['80%', '50%', '20%'],
          top: ['40%', '25%', '40%'],
        }}
        transition={{ duration: 3, repeat: Infinity, ease: 'linear', delay: 1.5 }}
      >
        <div className="absolute inset-0 animate-ping rounded-full bg-emerald-400 opacity-75" />
      </motion.div>

      {/* Additional Fast Packet */}
      <motion.div
        className="absolute h-3 w-3 rounded-full bg-violet-400 shadow-[0_0_20px_rgba(167,139,250,1)]"
        animate={{
          left: ['20%', '80%'],
          top: ['40%', '40%'],
        }}
        transition={{ duration: 2, repeat: Infinity, ease: 'linear', delay: 0.8 }}
      />
    </div>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const { t, language } = useLanguage();
  const [mounted, setMounted] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isShaking, setIsShaking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  const isReady = useMemo(
    () => email.trim().length > 0 && password.length > 0,
    [email, password]
  );

  const particles = useMemo(() => (mounted ? createParticles() : []), [mounted]);

  useEffect(() => {
    setMounted(true);
    try {
      const saved = localStorage.getItem("mc_login_theme");
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      /* localStorage unavailable — keep default theme */
    }
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("mc_login_theme", next);
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const C = LOGIN_THEME[theme];

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSubmitting(true);
    setError("");

    window.setTimeout(async () => {
      const inputUsername = email.trim();
      const normalizedUsername = inputUsername.toLowerCase().trim();

      const failLogin = (msg?: string) => {
        setIsSubmitting(false);
        setIsShaking(true);
        setError(
          msg ||
            (language === "ar"
              ? "خطأ في البريد الإلكتروني أو كلمة المرور"
              : "Incorrect email or password"),
        );
        window.setTimeout(() => setIsShaking(false), 520);
      };

      /**
       * SERVER-SIDE verification: /api/auth/session verifies the password against
       * the bcrypt hash and issues the signed httpOnly session cookie. This is the
       * ONLY credential check now — the password is never compared in the browser.
       */
      let sess:
        | {
            ok?: boolean;
            role?: string;
            team?: string;
            error?: string;
            employeeId?: number;
            fullName?: string;
            jobTitle?: string;
            departmentName?: string | null;
            allowedPaths?: string[];
            brand?: string | null;
            agentRole?: string | null;
            sipExtension?: string | null;
            suitecrmUserId?: string | null;
          }
        | null = null;
      try {
        const r = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: inputUsername, password }),
        });
        sess = (await r.json().catch(() => null)) as typeof sess;
      } catch {
        sess = null;
      }

      if (!sess?.ok) {
        failLogin(
          sess?.error === "account_suspended"
            ? language === "ar"
              ? "الحساب موقوف. برجاء التواصل مع الإدارة."
              : "Account suspended. Please contact management."
            : undefined,
        );
        return;
      }

      // System owner (verified server-side against env credentials).
      if (sess.role === "admin") {
        localStorage.setItem("ops_matrix_auth", "true");
        localStorage.setItem("user_role", "admin");
        localStorage.setItem("ops_matrix_username", normalizedUsername);
        localStorage.setItem("ops_matrix_display_name", "MegaMatrix Admin");
        localStorage.setItem("ops_matrix_display_title", "System Administrator");
        localStorage.removeItem("employee_id");
        localStorage.removeItem("ops_matrix_sip_extension");
        localStorage.removeItem("it_webrtc_inbound_extension");
        localStorage.removeItem("ops_matrix_suitecrm_user_id");
        localStorage.removeItem("ops_matrix_cloud_extension");
        router.push("/dashboard");
        return;
      }

      // Employee — /api/auth/session already verified the password AND returned the
      // display data (served with the service role), so the browser no longer reads
      // the employees table with the public anon key.
      if (!sess.employeeId) {
        failLogin();
        return;
      }
      const employee = {
        id: sess.employeeId,
        full_name: sess.fullName ?? "",
        job_title: sess.jobTitle ?? "",
      };

      const departmentName = String(sess.departmentName || "").toLowerCase();
      const isKnownItUsername = Object.prototype.hasOwnProperty.call(
        itUserProfiles,
        normalizedUsername,
      );
      const isITStaff =
        isKnownItUsername ||
        departmentName.includes("تكنولوجيا المعلومات") ||
        departmentName.includes("information technology") ||
        departmentName === "it" ||
        departmentName.includes("it department");
      // dr.nessren: Dr. Nessren, given exactly Hoda's (m_518) pages on 2026-11-19.
      // reem.youssif: Reem Youssif (Business Development Manager), same pages as Nessren (2026-12-17).
      const isCallCenterCrmManager = normalizedUsername === "m_518" || normalizedUsername === "dr.nessren" || normalizedUsername === "reem.youssif";

      localStorage.setItem("ops_matrix_auth", "true");
      if (isITStaff) {
        localStorage.setItem("user_role", "it_staff");
      } else {
        localStorage.setItem("user_role", "employee");
      }
      localStorage.setItem("employee_id", String(employee.id));
      localStorage.setItem("ops_matrix_username", inputUsername);
      localStorage.setItem("ops_matrix_display_name", employee.full_name || inputUsername);
      localStorage.setItem("ops_matrix_display_title", employee.job_title || "");

      const mappedSipExtension = SIP_EXTENSION_BY_USERNAME[normalizedUsername];
      const callCenterProfile = resolveCallCenterAgentProfile({
        username: inputUsername,
        displayName: employee.full_name,
        extension: mappedSipExtension,
      });
      if (mappedSipExtension) {
        localStorage.setItem("ops_matrix_sip_extension", mappedSipExtension);
        localStorage.setItem("it_webrtc_inbound_extension", mappedSipExtension);
      } else {
        localStorage.removeItem("ops_matrix_sip_extension");
        localStorage.removeItem("it_webrtc_inbound_extension");
      }
      if (callCenterProfile.suiteCrmUserId) {
        localStorage.setItem("ops_matrix_suitecrm_user_id", callCenterProfile.suiteCrmUserId);
      } else {
        localStorage.removeItem("ops_matrix_suitecrm_user_id");
      }
      if (callCenterProfile.extension) {
        localStorage.setItem("ops_matrix_cloud_extension", callCenterProfile.extension);
      } else {
        localStorage.removeItem("ops_matrix_cloud_extension");
      }

      // DB-registered agent config (call_center_agents) → drives access + SIP.
      // Returned by /api/auth/session (service role) instead of a browser anon read.
      const agentRow = {
        allowed_paths: Array.isArray(sess.allowedPaths) ? sess.allowedPaths : [],
        role: sess.agentRole ?? null,
        brand: sess.brand ?? null,
        sip_extension: sess.sipExtension ?? null,
        suitecrm_user_id: sess.suitecrmUserId ?? null,
      };

      const dbAllowedPaths: string[] = Array.isArray(agentRow?.allowed_paths)
        ? (agentRow!.allowed_paths as string[])
        : [];
      if (dbAllowedPaths.length) {
        localStorage.setItem("ops_matrix_allowed_paths", JSON.stringify(dbAllowedPaths));
      } else {
        localStorage.removeItem("ops_matrix_allowed_paths");
      }
      if (agentRow?.sip_extension) {
        localStorage.setItem("ops_matrix_sip_extension", String(agentRow.sip_extension));
        localStorage.setItem("it_webrtc_inbound_extension", String(agentRow.sip_extension));
      }
      if (agentRow?.suitecrm_user_id) {
        localStorage.setItem("ops_matrix_suitecrm_user_id", String(agentRow.suitecrm_user_id));
      }
      if (agentRow?.brand) {
        localStorage.setItem("ops_matrix_brand", String(agentRow.brand));
      }

      const itHomePath =
        isKnownItUsername && (normalizedUsername as ItUsername) === "m_2031"
          ? "/dashboard/support"
          : "/dashboard";

      router.push(
        isCallCenterCrmManager
          ? "/dashboard/crm"
          : isITStaff
            ? itHomePath
            : dbAllowedPaths.length
              ? dbAllowedPaths[0]
              : "/dashboard/support",
      );
    }, 450);
  };

  return (
    <main
      dir={language === "ar" ? "rtl" : "ltr"}
      className="relative min-h-screen overflow-hidden transition-colors duration-300"
      style={{ backgroundColor: C.bg, color: C.textPrimary }}
    >
      {/* Background wash — amber / terracotta / sage instead of the old cyan / violet glow */}
      <div className="absolute inset-0" style={{ backgroundImage: C.bgWash }} />
      <div
        className="absolute inset-0 opacity-30"
        style={{
          backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='60' height='60' viewBox='0 0 60 60'><circle cx='36' cy='24' r='6' fill='none' stroke='${encodeURIComponent(C.dotPattern)}'/></svg>")`,
        }}
      />

      {/* Static background wash */}
      {ENABLE_LOGIN_AMBIENCE && <div className="absolute inset-0">
        <div className="absolute left-1/4 top-1/4 h-96 w-96 animate-pulse rounded-full bg-cyan-500/10 blur-3xl" />
        <div className="absolute right-1/4 top-1/3 h-96 w-96 animate-pulse rounded-full bg-violet-500/10 blur-3xl" style={{ animationDelay: '1s' }} />
        <div className="absolute bottom-1/4 left-1/3 h-96 w-96 animate-pulse rounded-full bg-emerald-500/10 blur-3xl" style={{ animationDelay: '2s' }} />
      </div>}

      {/* Floating Mega Trust Product Logos */}
      {ENABLE_LOGIN_AMBIENCE && floatingProducts.map((product, index) => (
        <motion.div
          key={product.name}
          className="absolute hidden lg:block"
          style={{ left: product.x, top: product.y }}
          initial={{ opacity: 0, scale: 0 }}
          animate={{
            opacity: [0, 1, 1, 0],
            scale: [0.8, 1, 1, 0.8],
            y: [0, -30, -60, -90],
            x: [0, 15, -10, 20],
            rotate: [0, 5, -5, 10],
          }}
          transition={{
            duration: 8,
            delay: product.delay,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        >
          <div className={`group relative overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-br ${product.color} shadow-[0_0_30px_rgba(0,0,0,0.3)] backdrop-blur-xl hover:scale-110 transition-transform duration-300`}>
            {/* Product Logo Image */}
            <div className="relative h-20 w-20 p-2">
              <img
                src={product.image}
                alt={product.name}
                className="h-full w-full object-contain rounded-xl"
                onError={(e) => {
                  // Fallback if image fails to load
                  e.currentTarget.style.display = 'none';
                  if (e.currentTarget.nextElementSibling) {
                    (e.currentTarget.nextElementSibling as HTMLElement).style.display = 'flex';
                  }
                }}
              />
              {/* Fallback text (hidden by default) */}
              <div className="hidden h-full w-full items-center justify-center">
                <span className="text-xs font-bold text-white/80 text-center">{product.name}</span>
              </div>
            </div>
            {/* Shimmer effect */}
            <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent translate-x-[-100%] group-hover:translate-x-[100%] transition-transform duration-1000" />
          </div>
        </motion.div>
      ))}

      {/* Floating Tech Icons */}
      {ENABLE_LOGIN_AMBIENCE && floatingIcons.map(({ Icon, color, delay, x, y }, index) => (
        <motion.div
          key={index}
          className="absolute hidden lg:block"
          style={{ left: x, top: y }}
          animate={{
            y: [0, -20, 0],
            rotate: [0, 10, -10, 0],
            scale: [1, 1.1, 1],
          }}
          transition={{
            duration: 6,
            delay,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        >
          <div className={`rounded-2xl border border-white/10 bg-slate-950/40 p-4 shadow-[0_0_30px_rgba(34,211,238,0.15)] backdrop-blur-xl`}>
            <Icon className={`h-8 w-8 ${color}`} />
          </div>
        </motion.div>
      ))}

      {/* Particle System */}
      {ENABLE_LOGIN_AMBIENCE && mounted &&
        particles.map((particle) => (
          <motion.span
            key={particle.id}
            className={`absolute rounded-full ${particle.color} shadow-[0_0_10px_currentColor]`}
            style={{
              left: particle.left,
              top: particle.top,
              width: particle.size,
              height: particle.size,
            }}
            animate={{
              y: [0, -100, 0],
              opacity: [0, 1, 0],
            }}
            transition={{
              duration: parseFloat(particle.duration),
              delay: parseFloat(particle.delay),
              repeat: Infinity,
              ease: 'linear',
            }}
          />
        ))}

      {ENABLE_LOGIN_AMBIENCE && <DataCenterVisualization />}

      <section className="relative z-10 flex min-h-screen items-center justify-center px-4 py-10">
        {/* Top-right controls: theme toggle + language switcher */}
        <div className="absolute right-6 top-6 z-20 flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={language === "ar" ? "تبديل الوضع الداكن والفاتح" : "Toggle dark and light mode"}
            title={language === "ar" ? "تبديل الوضع" : "Toggle theme"}
            className="flex h-10 w-10 items-center justify-center rounded-xl backdrop-blur-sm transition"
            style={{ background: C.chipBg, border: `1px solid ${C.chipBorder}`, color: C.amber }}
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <LanguageSwitcher />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 24, rotateX: 8 }}
          animate={{
            opacity: 1,
            y: 0,
            rotateX: 0,
            x: isShaking ? [0, -10, 10, -8, 8, 0] : 0,
          }}
          transition={{ type: "spring", stiffness: 190, damping: 18 }}
          className="login-card-3d relative w-full max-w-md"
        >
          {/* Glass Card with 3D Effect */}
          <div
            className="relative rounded-[2.5rem] p-8 backdrop-blur-xl transition-colors duration-300"
            style={{ background: C.cardBg, border: `1px solid ${C.cardBorder}`, boxShadow: C.cardShadow }}
          >
            {/* Top Glow Line */}
            <div
              className="pointer-events-none absolute inset-x-12 top-0 h-px"
              style={{ background: `linear-gradient(to right, transparent, ${C.amber}, transparent)` }}
            />

            {/* Corner Accents */}
            <div
              className="pointer-events-none absolute left-0 top-0 h-32 w-32 rounded-tl-[2.5rem]"
              style={{ background: `linear-gradient(to bottom right, ${C.glowAmber}, transparent)` }}
            />
            <div
              className="pointer-events-none absolute bottom-0 right-0 h-32 w-32 rounded-br-[2.5rem]"
              style={{ background: `linear-gradient(to top left, ${C.glowTerracotta}, transparent)` }}
            />

            {/* Ambient Glow Effects */}
            <div
              className="pointer-events-none absolute -right-20 -top-20 h-48 w-48 rounded-full blur-3xl"
              style={{ background: C.glowAmber }}
            />
            <div
              className="pointer-events-none absolute -bottom-20 -left-20 h-48 w-48 rounded-full blur-3xl"
              style={{ background: C.glowTerracotta }}
            />

            {/* Header Section */}
            <div className="relative mb-8 text-center">
              {/* Logo/Icon */}
              <motion.div
                initial={{ scale: 0, rotate: -180 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                className="mx-auto mb-5 flex h-24 w-24 items-center justify-center rounded-3xl p-3"
                style={{
                  background: `linear-gradient(135deg, ${C.amberFill} 0%, ${C.terracottaFill} 100%)`,
                  boxShadow: `0 14px 34px ${C.glowTerracotta}`,
                }}
              >
                <Image
                  src="/mega-trust-logo.png"
                  alt="Mega Trust Group logo"
                  width={72}
                  height={72}
                  className="h-full w-full object-contain"
                  priority
                />
              </motion.div>

              {/* Company Badge */}
              <motion.div
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="mb-3 inline-flex items-center gap-2 rounded-full px-4 py-1.5 backdrop-blur-sm"
                style={{ background: C.chipBg, border: `1px solid ${C.chipBorder}` }}
              >
                <div className="h-2 w-2 animate-pulse rounded-full" style={{ background: C.sage }} />
                <span className="text-xs font-black uppercase tracking-widest" style={{ color: C.textSecondary }}>
                  Mega Trust Group
                </span>
              </motion.div>

              {/* Title */}
              <motion.h1
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.3 }}
                className="mc-login-title mb-3 text-3xl font-black tracking-normal"
                style={{ color: C.textPrimary }}
              >
                {language === 'ar' ? 'بوابة التحكم المركزية' : 'Central Control Portal'}
              </motion.h1>

              {/* Subtitle */}
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.4 }}
                className="text-sm font-semibold leading-6"
                style={{ color: C.textSecondary }}
              >
                {language === 'ar'
                  ? 'ربط تشغيلي آمن بين مراكز البيانات 🇪🇬 ↔ 🇸🇦'
                  : 'Secure operational link between data centers 🇪🇬 ↔ 🇸🇦'
                }
              </motion.p>
            </div>

            {/* Login Form */}
            <form onSubmit={handleSubmit} className="relative space-y-5">
              {/* Email Field */}
              <motion.label
                initial={{ opacity: 0, x: language === 'ar' ? 50 : -50 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.5 }}
                className="floating-field group relative block"
              >
                <Mail
                  className={`pointer-events-none absolute ${language === 'ar' ? 'right-4' : 'left-4'} top-1/2 h-5 w-5 -translate-y-1/2`}
                  style={{ color: C.amber }}
                />
                <input
                  type="text"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className={`peer h-14 w-full rounded-2xl ${language === 'ar' ? 'pr-12 pl-4' : 'pl-12 pr-4'} pb-2 pt-5 text-sm font-bold outline-none transition placeholder:text-transparent`}
                  style={{
                    background: C.inputBg,
                    border: `1px solid ${C.inputBorder}`,
                    color: C.textPrimary,
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = C.inputFocusBorder;
                    e.currentTarget.style.boxShadow = C.inputFocusShadow;
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = C.inputBorder;
                    e.currentTarget.style.boxShadow = "none";
                  }}
                  placeholder={language === 'ar' ? 'البريد الإلكتروني أو اسم المستخدم' : 'Email or Username'}
                  autoComplete="username"
                />
                <span
                  className={`pointer-events-none absolute ${language === 'ar' ? 'right-12' : 'left-12'} top-2 text-xs font-bold transition peer-placeholder-shown:top-4 peer-placeholder-shown:text-sm peer-focus:top-2 peer-focus:text-xs`}
                  style={{ color: C.textMuted }}
                >
                  {language === 'ar' ? 'البريد الإلكتروني أو اسم المستخدم' : 'Email or Username'}
                </span>
              </motion.label>

              {/* Password Field */}
              <motion.label
                initial={{ opacity: 0, x: language === 'ar' ? 50 : -50 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.6 }}
                className="floating-field group relative block"
              >
                <LockKeyhole
                  className={`pointer-events-none absolute ${language === 'ar' ? 'right-4' : 'left-4'} top-1/2 h-5 w-5 -translate-y-1/2`}
                  style={{ color: C.amber }}
                />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className={`peer h-14 w-full rounded-2xl ${language === 'ar' ? 'pr-12 pl-12' : 'pl-12 pr-12'} pb-2 pt-5 text-sm font-bold outline-none transition placeholder:text-transparent`}
                  style={{
                    background: C.inputBg,
                    border: `1px solid ${C.inputBorder}`,
                    color: C.textPrimary,
                  }}
                  onFocus={(e) => {
                    e.currentTarget.style.borderColor = C.inputFocusBorder;
                    e.currentTarget.style.boxShadow = C.inputFocusShadow;
                  }}
                  onBlur={(e) => {
                    e.currentTarget.style.borderColor = C.inputBorder;
                    e.currentTarget.style.boxShadow = "none";
                  }}
                  placeholder="Password"
                  autoComplete="current-password"
                />
                <span
                  className={`pointer-events-none absolute ${language === 'ar' ? 'right-12' : 'left-12'} top-2 text-xs font-bold transition peer-placeholder-shown:top-4 peer-placeholder-shown:text-sm peer-focus:top-2 peer-focus:text-xs`}
                  style={{ color: C.textMuted }}
                >
                  {language === 'ar' ? 'كلمة المرور' : 'Password'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className={`absolute ${language === 'ar' ? 'left-4' : 'right-4'} top-1/2 -translate-y-1/2 rounded-lg p-2 transition`}
                  style={{ color: C.textSecondary }}
                  aria-label={showPassword ? (language === 'ar' ? 'إخفاء كلمة المرور' : 'Hide password') : (language === 'ar' ? 'إظهار كلمة المرور' : 'Show password')}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </motion.label>

              {/* Error Message */}
              <AnimatePresence>
                {error && (
                  <motion.p
                    initial={{ opacity: 0, y: -10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -10, scale: 0.95 }}
                    className="rounded-2xl border border-red-400/40 bg-red-500/15 px-4 py-3 text-center text-sm text-red-100 shadow-[0_0_30px_rgba(239,68,68,0.2)] backdrop-blur-sm"
                  >
                    {error}
                  </motion.p>
                )}
              </AnimatePresence>

              {/* Submit Button */}
              <motion.button
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.7 }}
                type="submit"
                disabled={!isReady || isSubmitting}
                className="group relative h-14 w-full overflow-hidden rounded-2xl text-base font-black transition-all duration-300 hover:-translate-y-1 disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0"
                style={{
                  background: `linear-gradient(135deg, ${C.amberFill} 0%, ${C.terracottaFill} 100%)`,
                  color: C.ink,
                  boxShadow: `0 16px 34px ${C.glowTerracotta}`,
                }}
              >
                {/* Shimmer Effect */}
                <span className="absolute inset-0 translate-x-full bg-gradient-to-r from-transparent via-white/30 to-transparent transition-transform duration-700 group-hover:-translate-x-full" />

                {/* Button Content */}
                <span className="relative z-10 inline-flex items-center justify-center gap-2">
                  {isSubmitting ? (
                    <>
                      <motion.div
                        animate={{ rotate: 360 }}
                        transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                        className="h-5 w-5 rounded-full border-2"
                        style={{ borderColor: `${C.ink}4D`, borderTopColor: C.ink }}
                      />
                      {language === 'ar' ? 'جارى التحقق...' : 'Verifying...'}
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-5 w-5" />
                      {language === 'ar' ? 'ولوج النظام' : 'System Access'}
                    </>
                  )}
                </span>
              </motion.button>
            </form>

            {/* Footer Badge */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.9 }}
              className="mt-6 text-center"
            >
              <div
                className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold backdrop-blur-sm"
                style={{ background: C.chipBg, border: `1px solid ${C.chipBorder}`, color: C.textSecondary }}
              >
                <div className="h-2 w-2 rounded-full" style={{ background: C.sage }} />
                {language === 'ar' ? 'نظام آمن ومشفر' : 'Secure & Encrypted System'}
              </div>
            </motion.div>
          </div>
        </motion.div>
      </section>

      <style jsx global>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,600;1,9..144,500&display=swap');
      `}</style>
      <style jsx>{`
        .login-card-3d {
          transform-style: preserve-3d;
          perspective: 1500px;
        }

        @keyframes particleDrift {
          0%, 100% {
            transform: translate3d(0, 0, 0) scale(0.8);
            opacity: 0;
          }
          50% {
            transform: translate3d(-20px, -40px, 0) scale(1.2);
            opacity: 1;
          }
        }

        .mc-login-title {
          font-family: 'Fraunces', inherit;
        }

        /* Custom Scrollbar */
        ::-webkit-scrollbar {
          width: 8px;
        }

        ::-webkit-scrollbar-track {
          background: rgba(27, 22, 32, 0.5);
        }

        ::-webkit-scrollbar-thumb {
          background: rgba(227, 169, 76, 0.3);
          border-radius: 10px;
        }

        ::-webkit-scrollbar-thumb:hover {
          background: rgba(227, 169, 76, 0.5);
        }
      `}</style>
    </main>
  );
}
