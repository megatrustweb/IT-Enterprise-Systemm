"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { Headphones, Loader2, PhoneCall, Search, X } from "lucide-react";

const extensionsList = [
  { ext: "007", name: "CTO" },
  { ext: "22", name: "Office Manager" },
  { ext: "81", name: "Buffet" },
  { ext: "88", name: "Rizan HR" },
  { ext: "99", name: "Reception" },
  { ext: "101", name: "CEO" },
  { ext: "102", name: "IT Room" },
  { ext: "105", name: "Eslam Birde" },
  { ext: "107", name: "Yara Ahmed" },
  { ext: "109", name: "Accounting Manager" },
  { ext: "120", name: "Mr. Sherif Elnagar" },
  { ext: "135", name: "YasminFadl" },
  { ext: "136", name: "Esaraa Elshafei" },
  { ext: "219", name: "Rania Essam" },
  { ext: "333", name: "Hoda.Asker" },
  { ext: "340", name: "Manar Khalaf" },
  { ext: "341", name: "Sherif Hassan" },
  { ext: "342", name: "Ayman Mousa" },
  { ext: "343", name: "Meeting Room" },
  { ext: "349", name: "Yahia Saaed" },
  { ext: "350", name: "Esraa Emara" },
  { ext: "360", name: "IT Manager" },
  { ext: "500", name: "Sanad Manager" },
  { ext: "501", name: "Yasser Marghany" },
  { ext: "502", name: "Samar Gamal" },
  { ext: "506", name: "Fady HR" },
  { ext: "510", name: "HR Manager" },
  { ext: "521", name: "Dr. Nessrin" },
  { ext: "555", name: "Yasmin Marketing" },
  { ext: "556", name: "Toqa Marketing" },
  { ext: "557", name: "Mariam Office Manager" },
  { ext: "777", name: "CFO" },
  { ext: "10009", name: "Mariem Mohamed" },
];

export function ClickToCallPortal() {
  const [isOpen, setIsOpen] = useState(false);
  const [loadingExt, setLoadingExt] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");

  const filteredExtensions = extensionsList.filter((user) => {
    const search = searchTerm.trim().toLowerCase();
    if (!search) return true;
    return (
      user.name.toLowerCase().includes(search) ||
      user.ext.toLowerCase().includes(search)
    );
  });

  const handleCall = async (targetExt: string) => {
    setLoadingExt(targetExt);

    try {
      const response = await fetch("/api/voip/click-to-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetExt }),
      });
      const data = (await response.json()) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || !data.success) {
        window.alert(`Call failed: ${data.message || "Unable to execute call command"}`);
        return;
      }

      window.alert("Call initiated. Pick up extension 102 now.");
    } catch (error) {
      console.error("[ClickToCallPortal] Request failed", error);
      window.alert("An error occurred while sending the call command.");
    } finally {
      setLoadingExt(null);
    }
  };

  const popup = isOpen
    ? createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/85 p-5 backdrop-blur-2xl"
          onClick={() => setIsOpen(false)}
        >
          <div
            className="relative flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-[2rem] border border-emerald-300/30 bg-slate-950/98 p-6 text-slate-100 shadow-[0_0_90px_rgba(16,185,129,0.28)]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_18%,rgba(16,185,129,0.16),transparent_34%),radial-gradient(circle_at_88%_8%,rgba(34,211,238,0.12),transparent_30%),linear-gradient(rgba(34,211,238,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.05)_1px,transparent_1px)] bg-[size:auto,auto,28px_28px,28px_28px] opacity-70" />

            <div className="relative mb-5 flex items-start justify-between gap-4 border-b border-white/10 pb-5">
              <div>
                <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-emerald-300/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
                  <Headphones className="h-3.5 w-3.5" />
                  AMI Click-to-Call Directory
                </p>
                <h3 className="text-2xl font-black text-white sm:text-4xl">
                  Internal Extensions Portal
                </h3>
                <p className="mt-2 max-w-3xl text-sm text-slate-400">
                  Extension 102 rings first. After pickup, FreePBX bridges the selected extension automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-slate-300 transition hover:border-rose-300/35 hover:bg-rose-500/10 hover:text-rose-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-lg">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search by name or extension..."
                  className="w-full rounded-2xl border border-cyan-300/20 bg-slate-900/70 px-4 py-3 pl-11 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-300/60"
                />
              </div>
              <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-4 py-2 text-xs font-bold text-cyan-100">
                {filteredExtensions.length} extensions
              </span>
            </div>

            <div className="relative grid flex-1 auto-rows-min grid-cols-1 gap-3 overflow-y-auto pr-2 sm:grid-cols-2 xl:grid-cols-3">
              {filteredExtensions.map((user) => (
                <div
                  key={user.ext}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-4 transition hover:border-emerald-400/45 hover:bg-emerald-500/10"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">{user.name}</p>
                    <p className="text-xs text-slate-400">
                      Extension:{" "}
                      <span className="font-mono text-emerald-300">{user.ext}</span>
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={loadingExt !== null}
                    onClick={() => void handleCall(user.ext)}
                    className={`shrink-0 rounded-xl px-4 py-2 text-sm font-bold text-white transition disabled:cursor-not-allowed disabled:opacity-70 ${
                      loadingExt === user.ext
                        ? "bg-amber-500"
                        : "bg-emerald-500 shadow-[0_0_18px_rgba(16,185,129,0.18)] hover:bg-emerald-600"
                    }`}
                  >
                    <span className="inline-flex items-center gap-2">
                      {loadingExt === user.ext ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Ringing...
                        </>
                      ) : (
                        <>
                          <PhoneCall className="h-4 w-4" />
                          Call
                        </>
                      )}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <div>
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="rounded-2xl border border-emerald-300/50 bg-emerald-500/20 px-6 py-4 text-sm font-bold text-emerald-50 shadow-[0_0_28px_rgba(16,185,129,0.22)] transition hover:-translate-y-0.5 hover:bg-emerald-500/30"
      >
        <span className="inline-flex items-center justify-center gap-2">
          <PhoneCall className="h-5 w-5" />
          Open Internal Call Portal
        </span>
      </button>

      {popup}
    </div>
  );
}
