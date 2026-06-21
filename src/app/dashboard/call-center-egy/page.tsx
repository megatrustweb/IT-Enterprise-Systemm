"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Headphones,
  Phone,
  PhoneCall,
  RadioTower,
  ShieldCheck,
  Users2,
} from "lucide-react";
import { motion } from "framer-motion";

const quickTargets = [
  { label: "IT Manager", ext: "360" },
  { label: "Reception", ext: "99" },
  { label: "Meeting Room", ext: "343" },
  { label: "Call Center Lead", ext: "10005" },
];

function getSessionValue(key: string, fallback = "") {
  if (typeof window === "undefined") return fallback;
  return window.localStorage.getItem(key) || fallback;
}

export default function CallCenterEgyPage() {
  const [mobileDialNumber, setMobileDialNumber] = useState("");
  const [agentName, setAgentName] = useState("Call Center Agent");
  const [agentExtension, setAgentExtension] = useState("10009");
  const [lastDialed, setLastDialed] = useState<string | null>(null);

  useEffect(() => {
    setAgentName(getSessionValue("ops_matrix_display_name", "Call Center Agent"));
    setAgentExtension(getSessionValue("ops_matrix_sip_extension", "10009"));
  }, []);

  const extensionLabel = useMemo(
    () => `Outbound line: Extension ${agentExtension}`,
    [agentExtension],
  );

  const dispatchSipCall = (target: string, name: string) => {
    const cleanedTarget = target.replace(/[^\d*#]/g, "");
    if (!cleanedTarget) return;

    window.dispatchEvent(
      new CustomEvent("ops:sip-outbound-call", {
        detail: {
          ext: cleanedTarget,
          name,
        },
      }),
    );
    setLastDialed(`${name} (${cleanedTarget})`);
  };

  const handleExternalMobileCall = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const cleanedNumber = mobileDialNumber.replace(/[^\d]/g, "");
    if (!cleanedNumber) return;

    dispatchSipCall(`8${cleanedNumber}`, `Mobile ${cleanedNumber}`);
    setMobileDialNumber("");
  };

  return (
    <div className="space-y-6 text-left" dir="ltr">
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_20%,rgba(34,211,238,0.16),transparent_32%),radial-gradient(circle_at_82%_12%,rgba(168,85,247,0.14),transparent_30%),radial-gradient(circle_at_50%_90%,rgba(16,185,129,0.12),transparent_36%)]" />
        <div className="relative grid gap-6 xl:grid-cols-[1fr_340px] xl:items-center">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-100">
              <Headphones className="h-3.5 w-3.5" />
              Egyptian Call Center Console
            </p>
            <h1 className="neon-title text-3xl font-black text-slate-50 sm:text-5xl">
              Call Center EGY
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-200/85">
              A clean outbound workspace for Egyptian call-center agents, using the
              mapped SIP extension for each logged-in user.
            </p>
          </div>

          <div className="rounded-3xl border border-emerald-300/25 bg-slate-950/55 p-4 shadow-[0_0_32px_rgba(16,185,129,0.14)] backdrop-blur-xl">
            <p className="text-xs uppercase tracking-[0.24em] text-slate-400">
              Active agent
            </p>
            <p className="mt-2 text-lg font-black text-white">{agentName}</p>
            <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-100">
              <RadioTower className="h-3.5 w-3.5" />
              {extensionLabel}
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        {[
          {
            label: "Line state",
            value: "Outbound only",
            icon: PhoneCall,
            glow: "from-emerald-500/20",
          },
          {
            label: "Incoming calls",
            value: "Disabled here",
            icon: ShieldCheck,
            glow: "from-cyan-500/20",
          },
          {
            label: "Dial routing",
            value: "Prefix 8 enabled",
            icon: Activity,
            glow: "from-violet-500/20",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <motion.div
              key={item.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`rounded-3xl border border-white/10 bg-gradient-to-br ${item.glow} to-slate-950/70 p-5 shadow-[0_0_28px_rgba(15,23,42,0.24)] backdrop-blur-xl`}
            >
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-[0.24em] text-slate-400">
                  {item.label}
                </p>
                <Icon className="h-5 w-5 text-cyan-200" />
              </div>
              <p className="mt-5 text-2xl font-black text-white">{item.value}</p>
              <p className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-bold text-emerald-100">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Ready
              </p>
            </motion.div>
          );
        })}
      </section>

      <section className="glass-panel rounded-3xl p-5">
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-emerald-300/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
              <Phone className="h-3.5 w-3.5" />
              Outbound Dialer
            </p>
            <h2 className="text-2xl font-black text-white">Direct Mobile Calling</h2>
            <p className="mt-2 text-sm text-slate-400">
              Enter the mobile number only. The system routes it with prefix 8 behind the scenes.
            </p>
          </div>

          <form
            onSubmit={handleExternalMobileCall}
            className="flex min-h-14 w-full max-w-xl items-center gap-2 rounded-2xl border border-emerald-300/45 bg-slate-950/55 p-2 shadow-[0_0_28px_rgba(16,185,129,0.16)] backdrop-blur-xl"
          >
            <input
              type="text"
              value={mobileDialNumber}
              onChange={(event) => setMobileDialNumber(event.target.value)}
              placeholder="Enter Mobile Number..."
              inputMode="tel"
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm font-semibold text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-emerald-300/60 focus:shadow-[0_0_18px_rgba(16,185,129,0.2)]"
            />
            <button
              type="submit"
              className="group inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-300/55 bg-emerald-500/20 px-4 text-sm font-black text-emerald-100 transition hover:-translate-y-0.5 hover:bg-emerald-500/30"
              title="Call mobile number"
            >
              <Phone className="h-4 w-4 transition-transform group-hover:scale-110" />
              Call
            </button>
          </form>
        </div>

        {lastDialed && (
          <div className="mb-5 rounded-2xl border border-cyan-300/25 bg-cyan-500/10 px-4 py-3 text-sm font-semibold text-cyan-100">
            Last call request: {lastDialed}
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {quickTargets.map((target) => (
            <button
              key={target.ext}
              type="button"
              onClick={() => dispatchSipCall(target.ext, target.label)}
              className="group flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/55 p-4 text-left transition hover:-translate-y-0.5 hover:border-emerald-300/45 hover:bg-emerald-500/10"
            >
              <span>
                <span className="block text-sm font-black text-white">{target.label}</span>
                <span className="mt-1 block font-mono text-xs text-emerald-300">
                  Extension {target.ext}
                </span>
              </span>
              <span className="rounded-xl border border-emerald-300/30 bg-emerald-500/10 p-2 text-emerald-100">
                <PhoneCall className="h-4 w-4 transition-transform group-hover:scale-110" />
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="glass-panel rounded-3xl p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-100">
              <Users2 className="h-3.5 w-3.5" />
              Agent Activity
            </p>
            <h2 className="text-xl font-black text-white">Call Center EGY Session</h2>
          </div>
          <span className="rounded-full border border-emerald-300/25 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-100">
            Live
          </span>
        </div>

        <div className="mt-5 rounded-2xl border border-dashed border-white/10 bg-slate-950/35 p-8 text-center text-sm text-slate-300">
          No active call records yet. Start a call to begin the session timeline.
        </div>
      </section>
    </div>
  );
}
