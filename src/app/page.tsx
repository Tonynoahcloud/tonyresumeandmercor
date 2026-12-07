"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileText, Upload, Sparkles, CheckCircle2, XCircle, AlertTriangle, Download,
  Copy, Check, Trash2, History, Briefcase, Target, ShieldCheck, Zap,
  FileCheck2, RefreshCw, ChevronDown, Lightbulb, ListChecks, Wand2,
  Building2, ExternalLink, Search, MapPin, DollarSign, Crosshair, X,
} from "lucide-react";
import type { AtsResult, ParsedResume } from "@/lib/ats";
import { SAMPLE_RESUME, SAMPLE_JD, analyzeATS } from "@/lib/ats";
import type { MercorJob, JobMatch } from "@/lib/mercor";
import { matchResumeToJobs } from "@/lib/mercor";
import { MAX_PDF_BYTES, MAX_PDF_LABEL, MAX_RESUME_TEXT_CHARS, MAX_JOB_DESCRIPTION_CHARS } from "@/lib/limits";

interface Diagnostics { pages: number; chars: number; words: number; method: string; warnings: string[] }
interface ParseResponse { ok: boolean; id: string | null; rawText: string; parsed: ParsedResume; ats: AtsResult; diagnostics: Diagnostics; mercorMatches?: JobMatch[] }
interface OptimizeResponse { ok: boolean; optimized: string; changes: string[]; before: AtsResult; after: AtsResult; historySaved?: boolean }
interface HistoryItem { id: string; fileName: string | null; atsScore: number | null; optimizedScore: number | null; createdAt: string }

const ROLES_PAGE_SIZE = 30;

function ScoreGauge({ score }: { score: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const offset = c - (score / 100) * c;
  const color = score >= 85 ? "#059669" : score >= 70 ? "#65a30d" : score >= 50 ? "#d97706" : "#dc2626";
  return (
    <div className="relative h-36 w-36">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="#e2e8f0" strokeWidth="10" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={offset} className="transition-all duration-700" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-extrabold text-slate-900">{score}</span>
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">/ 100</span>
      </div>
    </div>
  );
}

function matchColor(s: number) {
  return s >= 70 ? "bg-emerald-100 text-emerald-800 ring-emerald-200" : s >= 45 ? "bg-amber-100 text-amber-800 ring-amber-200" : "bg-slate-100 text-slate-600 ring-slate-200";
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [mode, setMode] = useState<"pdf" | "text">("pdf");
  const [pastedText, setPastedText] = useState("");
  const [jd, setJd] = useState("");
  const [loading, setLoading] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [error, setError] = useState<{ code: string; message: string; hint: string } | null>(null);
  const [result, setResult] = useState<ParseResponse | null>(null);
  const [opt, setOpt] = useState<OptimizeResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── Mercor state ──
  const [jobs, setJobs] = useState<MercorJob[]>([]);
  const [jobsLive, setJobsLive] = useState(true);
  const [jobsFetchedAt, setJobsFetchedAt] = useState<string>("");
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobSearch, setJobSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("All");
  const [sourceFilter, setSourceFilter] = useState<"all" | "careers" | "expert">("all");
  const [visibleRoles, setVisibleRoles] = useState(ROLES_PAGE_SIZE);
  const [selectedRole, setSelectedRole] = useState<MercorJob | null>(null);
  const [matches, setMatches] = useState<JobMatch[]>([]);

  const loadHistory = useCallback(async () => {
    try {
      const r = await fetch("/api/resumes");
      const j = await r.json();
      if (!r.ok) throw new Error(j.message || "History is unavailable.");
      setHistory(j.resumes || []);
      setHistoryError(null);
    } catch {
      setHistoryError("History is unavailable. Check your database connection and schema.");
    }
  }, []);

  const loadJobs = useCallback(async (refresh = false) => {
    setJobsLoading(true);
    try {
      const r = await fetch(`/api/mercor/jobs${refresh ? "?refresh=1" : ""}`);
      const j = await r.json();
      if (j.ok) {
        setJobs(j.jobs);
        setJobsLive(j.live);
        setJobsFetchedAt(j.fetchedAt);
      }
    } catch { /* ignore */ }
    finally { setJobsLoading(false); }
  }, []);

  useEffect(() => { loadHistory(); loadJobs(); }, [loadHistory, loadJobs]);

  // Match scores for every job once a resume is loaded
  const matchMap = useMemo(() => {
    if (!result || !jobs.length) return new Map<string, JobMatch>();
    const all = matchResumeToJobs(result.rawText, jobs, jobs.length);
    return new Map(all.map((m) => [m.job.id, m]));
  }, [result, jobs]);

  const departments = useMemo(() => {
    const set = new Set(jobs.map((j) => j.department));
    return ["All", ...Array.from(set).sort()];
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = jobSearch.toLowerCase().trim();
    const filtered = jobs.filter((j) => {
      if (deptFilter !== "All" && j.department !== deptFilter) return false;
      if (sourceFilter !== "all" && j.source !== sourceFilter) return false;
      if (q && !`${j.title} ${j.department} ${j.location}`.toLowerCase().includes(q)) return false;
      return true;
    });
    // With a resume loaded, list the strongest matches first.
    if (!matchMap.size) return filtered;
    return [...filtered].sort((a, b) => (matchMap.get(b.id)?.matchScore ?? 0) - (matchMap.get(a.id)?.matchScore ?? 0));
  }, [jobs, jobSearch, deptFilter, sourceFilter, matchMap]);

  const onFile = (f: File | null) => {
    setError(null); setResult(null); setOpt(null); setMatches([]); setFile(null);
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".pdf")) {
      setError({ code: "WRONG_TYPE", message: `"${f.name}" is not a PDF file.`, hint: "Export your resume as PDF, or switch to the 'Paste text' tab." });
      return;
    }
    if (f.size > MAX_PDF_BYTES) {
      setError({ code: "FILE_TOO_LARGE", message: `File is ${(f.size / 1024 / 1024).toFixed(1)} MB — limit is ${MAX_PDF_LABEL}.`, hint: "Compress the PDF or paste your resume text instead." });
      return;
    }
    setFile(f);
  };

  const parse = async () => {
    setLoading(true); setError(null); setOpt(null);
    try {
      const form = new FormData();
      if (mode === "pdf" && file) form.append("file", file);
      if (mode === "text") form.append("text", pastedText);
      form.append("jobDescription", jd);
      const res = await fetch("/api/parse", { method: "POST", body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const tooLarge = res.status === 413;
        setError({
          code: json.error || (tooLarge ? "FILE_TOO_LARGE" : "ERROR"),
          message: json.message || (tooLarge ? `Upload exceeds the ${MAX_PDF_LABEL} PDF limit.` : "Parsing failed."),
          hint: json.hint || (tooLarge ? "Compress the PDF or paste your resume text instead." : "Try a different file or paste your text directly."),
        });
        return;
      }
      setResult(json);
      setMatches(json.mercorMatches || []);
      loadHistory();
    } catch {
      setError({ code: "NETWORK", message: "Network error while uploading.", hint: "Check your connection and try again." });
    } finally { setLoading(false); }
  };

  const selectRole = (job: MercorJob) => {
    setSelectedRole(job);
    setJd(job.description.slice(0, MAX_JOB_DESCRIPTION_CHARS));
    setOpt(null);
    // Re-score instantly against the Mercor role (client-side ATS engine)
    if (result) {
      const ats = analyzeATS(result.rawText, job.description);
      setResult({ ...result, ats });
      setMatches(matchResumeToJobs(result.rawText, jobs.length ? jobs : [job], 6));
    }
    document.getElementById("jd-box")?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const clearRole = () => {
    setSelectedRole(null);
    setJd("");
    if (result) setResult({ ...result, ats: analyzeATS(result.rawText, "") });
  };

  const optimize = async (role?: MercorJob) => {
    if (!result) return;
    const target = role || selectedRole;
    if (target && target.id !== selectedRole?.id) {
      setSelectedRole(target);
      setJd(target.description.slice(0, MAX_JOB_DESCRIPTION_CHARS));
    }
    setOptimizing(true);
    try {
      const res = await fetch("/api/optimize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: result.rawText,
          jobDescription: target ? target.description.slice(0, MAX_JOB_DESCRIPTION_CHARS) : jd,
          resumeId: result.id,
          targetRole: target ? target.title : undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) { setOpt(json); loadHistory(); }
      else setError({ code: json.error || "OPTIMIZE_FAILED", message: json.message || "Optimization failed.", hint: "Try again or select a different role." });
    } catch {
      setError({ code: "NETWORK", message: "Could not optimize the resume.", hint: "Check your connection and try again." });
    } finally { setOptimizing(false); }
  };

  const copyText = async (t: string) => {
    await navigator.clipboard.writeText(t);
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  const downloadTxt = (t: string, name: string) => {
    const blob = new Blob([t], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPdf = async (t: string) => {
    const { jsPDF } = await import("jspdf");
    const doc = new jsPDF({ unit: "pt", format: "a4" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    const lines: string[] = doc.splitTextToSize(t.replace(/[•▪◦]/g, "-"), 500);
    let y = 48;
    for (const line of lines) {
      if (y > doc.internal.pageSize.getHeight() - 48) { doc.addPage(); y = 48; }
      doc.text(line, 48, y);
      y += 14;
    }
    doc.save("ats-optimized-resume.pdf");
  };

  const loadSample = () => {
    setMode("text"); setPastedText(SAMPLE_RESUME); setJd(SAMPLE_JD);
    setSelectedRole(null);
    setError(null); setResult(null); setOpt(null); setMatches([]);
  };

  const loadFromHistory = async (id: string) => {
    const r = await fetch(`/api/resumes/${id}`);
    const j = await r.json();
    if (r.ok) {
      setResult({ ok: true, id: j.resume.id, rawText: j.resume.rawText, parsed: j.parsed, ats: j.ats, diagnostics: { pages: 1, chars: j.resume.rawText.length, words: j.resume.rawText.split(/\s+/).length, method: "from history", warnings: [] } });
      setJd(j.resume.jobDescription || "");
      setSelectedRole(null);
      setMatches(matchResumeToJobs(j.resume.rawText, jobs, 6));
      setOpt(null); setShowHistory(false);
    }
  };

  const deleteHistory = async (id: string) => {
    await fetch(`/api/resumes/${id}`, { method: "DELETE" });
    loadHistory();
  };

  const ats = useMemo(() => result ? analyzeATS(result.rawText, jd) : undefined, [result, jd]);

  return (
    <div className="min-h-screen bg-slate-100">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white sm:h-10 sm:w-10">
              <FileCheck2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[13px] font-extrabold leading-snug text-slate-900 sm:text-base"><span className="text-emerald-700">TonyNoah</span> ResumeATS <span className="text-emerald-600">× Mercor</span></p>
              <p className="hidden text-xs text-slate-500 sm:block">Fixed PDF parser · ATS optimizer · Mercor role matching</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 md:flex">
              <span className={`h-2 w-2 rounded-full ${jobsLive ? "bg-emerald-500" : "bg-amber-500"}`} />
              {jobs.length ? `${jobs.length} ${jobsLive ? "available roles" : "curated roles"}` : "Mercor roles loading…"}
            </span>
            <button onClick={() => setShowHistory(!showHistory)} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              <History className="h-4 w-4" /> <span className="hidden sm:inline">History</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Hero strip */}
        <section className="mb-6 rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900 p-6 text-white sm:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h1 className="text-2xl font-extrabold sm:text-3xl">Upload your resume. Get matched to the best Mercor roles.</h1>
              <p className="mt-2 text-sm text-slate-300 sm:text-base">
                Compare your experience with Mercor careers listings and curated expert pools, then prepare a resume draft for the role you choose. Match scores are estimates, not hiring decisions.
              </p>
              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                {["Robust PDF parsing", "Live Mercor roles", "Match % per role", "1-click optimize", "Apply links"].map((t) => (
                  <span key={t} className="rounded-full bg-white/10 px-3 py-1 font-medium ring-1 ring-white/20">{t}</span>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 text-center">
              {[
                { k: jobs.length ? String(jobs.length) : "—", v: "Mercor roles" },
                { k: "4 MB", v: "max PDF size" },
                { k: "1-click", v: "optimize" },
              ].map((s) => (
                <div key={s.v} className="rounded-2xl bg-white/10 p-4 ring-1 ring-white/15">
                  <p className="text-xl font-extrabold">{s.k}</p>
                  <p className="text-[11px] uppercase tracking-wide text-slate-300">{s.v}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* History drawer */}
        {showHistory && (
          <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-slate-900">Recent analyses</h2>
              <button onClick={() => setShowHistory(false)} className="text-sm text-slate-500 hover:text-slate-800">Close</button>
            </div>
            <p className="mb-3 text-xs text-slate-500">History belongs to this browser. Clearing its cookies or changing devices removes access.</p>
            {historyError ? (
              <p className="text-sm text-amber-700">{historyError}</p>
            ) : history.length === 0 ? (
              <p className="text-sm text-slate-500">No saved resumes yet. Upload one to get started.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {history.map((h) => (
                  <div key={h.id} className="flex items-center justify-between gap-3 py-2.5">
                    <button onClick={() => loadFromHistory(h.id)} className="min-w-0 flex-1 text-left">
                      <p className="truncate text-sm font-semibold text-slate-800">{h.fileName || "Resume"}</p>
                      <p className="text-xs text-slate-500">{new Date(h.createdAt).toLocaleString()}</p>
                    </button>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                      ATS {h.atsScore ?? "—"}{h.optimizedScore ? ` → ${h.optimizedScore}` : ""}
                    </span>
                    <button onClick={() => deleteHistory(h.id)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <div className="grid gap-6 lg:grid-cols-5">
          {/* ── Left: input ── */}
          <section className="space-y-4 lg:col-span-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-bold text-slate-900"><Upload className="h-4 w-4 text-emerald-600" /> 1 · Your resume</h2>
                <button onClick={loadSample} className="flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200">
                  <Sparkles className="h-3.5 w-3.5" /> Try sample
                </button>
              </div>

              <div className="mb-4 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
                {(["pdf", "text"] as const).map((m) => (
                  <button key={m} onClick={() => setMode(m)}
                    className={`rounded-lg py-2 text-sm font-semibold transition ${mode === m ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
                    {m === "pdf" ? "Upload PDF" : "Paste text"}
                  </button>
                ))}
              </div>

              {mode === "pdf" ? (
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => { e.preventDefault(); setDragOver(false); onFile(e.dataTransfer.files[0] || null); }}
                  onClick={() => fileRef.current?.click()}
                  className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition ${dragOver ? "border-emerald-500 bg-emerald-50" : "border-slate-300 hover:border-emerald-400 hover:bg-emerald-50/50"}`}
                >
                  <input ref={fileRef} type="file" accept=".pdf,application/pdf" className="hidden" onChange={(e) => onFile(e.target.files?.[0] || null)} />
                  <FileText className="mx-auto h-10 w-10 text-emerald-600" />
                  <p className="mt-3 text-sm font-semibold text-slate-800">{file ? file.name : "Drag & drop your PDF here"}</p>
                  <p className="mt-1 text-xs text-slate-500">{file ? `${(file.size / 1024).toFixed(0)} KB · click to change` : "or click to browse · PDF only · max 4 MB"}</p>
                  {file && <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" /> Ready to parse</p>}
                </div>
              ) : (
                <textarea value={pastedText} onChange={(e) => setPastedText(e.target.value)} rows={10} maxLength={MAX_RESUME_TEXT_CHARS}
                  placeholder="Paste your resume text here… (fallback when a PDF can't be parsed — e.g. scanned files)"
                  className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100" />
              )}

              <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                Resume text is saved to your browser’s history in the configured database. Your PDF file is not stored.
              </p>
            </div>

            <div id="jd-box" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-2 flex items-center gap-2 font-bold text-slate-900"><Briefcase className="h-4 w-4 text-emerald-600" /> 2 · Target role <span className="text-xs font-medium text-slate-400">(Mercor or custom)</span></h2>
              {selectedRole && (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 ring-1 ring-emerald-200">
                  <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-emerald-800">
                    <Crosshair className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Targeting: {selectedRole.title} · {selectedRole.department}</span>
                  </p>
                  <button onClick={clearRole} className="shrink-0 rounded-full p-1 text-emerald-700 hover:bg-emerald-100"><X className="h-3.5 w-3.5" /></button>
                </div>
              )}
              <textarea value={jd} onChange={(e) => { setJd(e.target.value); setOpt(null); if (selectedRole) setSelectedRole(null); }} rows={7} maxLength={MAX_JOB_DESCRIPTION_CHARS}
                placeholder="Pick a Mercor role below, or paste any job description here…"
                className="w-full rounded-xl border border-slate-300 p-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100" />
              <p className="mt-2 text-xs text-slate-500">Selecting a Mercor role fills this in automatically and re-scores your resume against it.</p>
            </div>

            <button onClick={parse} disabled={loading || (mode === "pdf" ? !file : pastedText.trim().length < 50)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3.5 font-bold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">
              {loading ? <RefreshCw className="h-5 w-5 animate-spin" /> : <Zap className="h-5 w-5" />}
              {loading ? "Parsing PDF…" : "Parse, Score & Match to Mercor"}
            </button>

            {error && (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
                <p className="flex items-center gap-2 text-sm font-bold text-red-800"><XCircle className="h-4 w-4" /> {error.code}</p>
                <p className="mt-1 text-sm text-red-700">{error.message}</p>
                <p className="mt-2 flex items-start gap-1.5 text-xs font-medium text-red-600"><Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error.hint}</p>
              </div>
            )}
          </section>

          {/* ── Right: results ── */}
          <section className="lg:col-span-3">
            {!result || !ats ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <Target className="h-12 w-12 text-slate-300" />
                <h3 className="mt-4 text-lg font-bold text-slate-800">Your ATS report + Mercor matches appear here</h3>
                <p className="mt-1 max-w-md text-sm text-slate-500">
                  Upload a PDF (or paste text) and hit <b>Parse, Score & Match</b> to rank the available roles by estimated fit.
                  Try the <button onClick={loadSample} className="font-semibold text-emerald-700 underline">sample resume</button> to see it in action.
                </p>
                <div className="mt-6 grid max-w-lg grid-cols-2 gap-3 text-left sm:grid-cols-4">
                  {[
                    { icon: FileCheck2, t: "Fixed parser", d: "pdf.js engine" },
                    { icon: Building2, t: "Live Mercor roles", d: "Ashby API" },
                    { icon: Wand2, t: "1-click optimize", d: "per role" },
                    { icon: Download, t: "Export PDF", d: "ATS-ready" },
                  ].map((f) => (
                    <div key={f.t} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
                      <f.icon className="h-5 w-5 text-emerald-600" />
                      <p className="mt-1.5 text-xs font-bold text-slate-800">{f.t}</p>
                      <p className="text-[11px] text-slate-500">{f.d}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {!result.id && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">Analysis succeeded, but this resume could not be saved to history. Check the PostgreSQL connection and apply the schema.</p>}
                {/* Score card */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-col items-center gap-6 sm:flex-row">
                    <ScoreGauge score={ats.score} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-extrabold text-slate-900">ATS Score: {ats.score}/100</h2>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${ats.score >= 85 ? "bg-emerald-100 text-emerald-800" : ats.score >= 70 ? "bg-lime-100 text-lime-800" : ats.score >= 50 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}`}>{ats.grade}</span>
                        {result.parsed.name && <span className="text-sm text-slate-500">· {result.parsed.name}</span>}
                      </div>
                      <p className="mt-1 text-sm text-slate-500">{ats.wordCount} words · {result.parsed.sectionsFound.length} sections · {result.parsed.skills.length} skills detected</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {ats.strengths.slice(0, 4).map((s) => (
                          <span key={s} className="flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-100"><CheckCircle2 className="h-3.5 w-3.5" />{s}</span>
                        ))}
                      </div>
                      {ats.issues.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {ats.issues.slice(0, 4).map((s) => (
                            <span key={s} className="flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 ring-1 ring-red-100"><AlertTriangle className="h-3.5 w-3.5" />{s}</span>
                          ))}
                        </div>
                      )}
                    </div>
                    <button onClick={() => optimize()} disabled={optimizing}
                      className="flex shrink-0 items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 font-bold text-white transition hover:bg-slate-800 disabled:opacity-60">
                      {optimizing ? <RefreshCw className="h-5 w-5 animate-spin" /> : <Wand2 className="h-5 w-5" />}
                      {optimizing ? "Optimizing…" : selectedRole ? `Optimize for ${selectedRole.title.split(",")[0]}` : "Optimize for ATS"}
                    </button>
                  </div>

                  <div className="mt-6 grid gap-3 sm:grid-cols-2">
                    {ats.breakdown.map((b) => (
                      <div key={b.label} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span className="text-slate-700">{b.label}</span>
                          <span className="text-slate-500">{b.score}/{b.max}</span>
                        </div>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200">
                          <div className={`h-full rounded-full ${b.score / b.max >= 0.8 ? "bg-emerald-500" : b.score / b.max >= 0.5 ? "bg-amber-500" : "bg-red-500"}`} style={{ width: `${(b.score / b.max) * 100}%` }} />
                        </div>
                        <p className="mt-1.5 text-[11px] text-slate-500">{b.detail}</p>
                        {b.tips[0] && <p className="mt-1 text-[11px] font-medium text-emerald-700">💡 {b.tips[0]}</p>}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Best Mercor matches */}
                {matches.length > 0 && (
                  <div className="rounded-2xl border-2 border-emerald-200 bg-white p-5 shadow-sm">
                    <h3 className="flex items-center gap-2 font-bold text-slate-900">
                      <Building2 className="h-4 w-4 text-emerald-600" /> Best Mercor matches for your resume
                      <span className="text-xs font-medium text-slate-400">ranked from {jobs.length} live roles</span>
                    </h3>
                    <div className="mt-4 space-y-3">
                      {matches.slice(0, 4).map((m, i) => (
                        <div key={m.job.id} className={`rounded-xl p-4 ring-1 ${i === 0 ? "bg-emerald-50 ring-emerald-200" : "bg-slate-50 ring-slate-100"}`}>
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-bold text-slate-900">{m.job.title}</p>
                                <span className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ring-1 ${matchColor(m.matchScore)}`}>{m.matchScore}% match</span>
                                {m.job.source === "expert" && <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">EXPERT POOL</span>}
                              </div>
                              <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                                <span className="flex items-center gap-1"><Briefcase className="h-3 w-3" />{m.job.department}</span>
                                <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{m.job.location}{m.job.isRemote ? " · Remote" : ""}</span>
                                {m.job.payRange && <span className="flex items-center gap-1 font-semibold text-emerald-700"><DollarSign className="h-3 w-3" />{m.job.payRange}</span>}
                              </p>
                              <p className="mt-1.5 text-xs text-slate-600">{m.reasons[0]}</p>
                              {m.matchedKeywords.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {m.matchedKeywords.slice(0, 6).map((k) => <span key={k} className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-100">{k}</span>)}
                                </div>
                              )}
                            </div>
                            <div className="flex shrink-0 flex-col gap-1.5">
                              <button onClick={() => optimize(m.job)} disabled={optimizing} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                                <Wand2 className="h-3.5 w-3.5" /> Optimize for this
                              </button>
                              <button onClick={() => selectRole(m.job)} className="flex items-center gap-1 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
                                <Crosshair className="h-3.5 w-3.5" /> Target role
                              </button>
                              <a href={m.job.applyUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
                                <ExternalLink className="h-3.5 w-3.5" /> Apply on Mercor
                              </a>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Keywords */}
                {jd.trim() && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h3 className="flex items-center gap-2 font-bold text-slate-900">
                      <Target className="h-4 w-4 text-emerald-600" /> Keyword match: {ats.keywordMatchPercent}%
                      {selectedRole && <span className="text-xs font-medium text-slate-400">vs {selectedRole.title}</span>}
                    </h3>
                    <div className="mt-3">
                      <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Matched ({ats.matchedKeywords.length})</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {ats.matchedKeywords.length ? ats.matchedKeywords.map((k) => (
                          <span key={k} className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">{k}</span>
                        )) : <span className="text-sm text-slate-500">No matching terms detected yet.</span>}
                      </div>
                    </div>
                    <div className="mt-4">
                      <p className="text-xs font-bold uppercase tracking-wide text-red-600">Missing ({ats.missingKeywords.length})</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {ats.missingKeywords.length ? ats.missingKeywords.map((k) => (
                          <span key={k} className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 ring-1 ring-red-100">{k}</span>
                        )) : <span className="text-sm text-emerald-700">All job keywords covered 🎉</span>}
                      </div>
                    </div>
                  </div>
                )}

                {/* Parser diagnostics */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="flex items-center gap-2 font-bold text-slate-900"><ShieldCheck className="h-4 w-4 text-emerald-600" /> Parser diagnostics <span className="text-xs font-medium text-slate-400">— the fix in action</span></h3>
                  <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                    {[
                      { l: "Pages", v: String(result.diagnostics.pages) },
                      { l: "Words", v: String(result.diagnostics.words) },
                      { l: "Characters", v: String(result.diagnostics.chars) },
                      { l: "Engine", v: result.diagnostics.method },
                    ].map((d) => (
                      <div key={d.l} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-100">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{d.l}</p>
                        <p className="mt-0.5 truncate font-bold text-slate-800">{d.v}</p>
                      </div>
                    ))}
                  </div>
                  {result.diagnostics.warnings.length > 0 && (
                    <div className="mt-3 space-y-1.5">
                      {result.diagnostics.warnings.map((w) => (
                        <p key={w} className="flex items-start gap-1.5 text-xs text-amber-700"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{w}</p>
                      ))}
                    </div>
                  )}
                  <button onClick={() => setShowRaw(!showRaw)} className="mt-3 flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline">
                    {showRaw ? "Hide" : "Show"} extracted text <ChevronDown className={`h-3.5 w-3.5 transition ${showRaw ? "rotate-180" : ""}`} />
                  </button>
                  {showRaw && (
                    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-900 p-4 text-xs leading-relaxed text-slate-100">{result.rawText}</pre>
                  )}
                </div>

                {/* Optimized */}
                {opt && (
                  <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/50 p-5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h3 className="flex items-center gap-2 font-bold text-slate-900"><Sparkles className="h-4 w-4 text-emerald-600" /> ATS-Optimized Resume{selectedRole ? ` — for ${selectedRole.title}` : ""}</h3>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-white px-3 py-1 text-sm font-extrabold text-emerald-700 ring-1 ring-emerald-200">
                          {opt.before.score} → {opt.after.score} ({opt.after.score >= opt.before.score ? "+" : ""}{opt.after.score - opt.before.score})
                        </span>
                        <button onClick={() => copyText(opt.optimized)} className="flex items-center gap-1 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
                          {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />} {copied ? "Copied" : "Copy"}
                        </button>
                        <button onClick={() => downloadTxt(opt.optimized, "ats-optimized-resume.txt")} className="flex items-center gap-1 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
                          <Download className="h-3.5 w-3.5" /> TXT
                        </button>
                        <button onClick={() => downloadPdf(opt.optimized)} className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700">
                          <Download className="h-3.5 w-3.5" /> PDF
                        </button>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {opt.changes.map((c) => (
                        <span key={c} className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-100">✓ {c}</span>
                      ))}
                    </div>
                    <label htmlFor="optimized-draft" className="mt-3 block text-xs font-semibold text-slate-600">Review and edit your draft</label>
                    <textarea id="optimized-draft" value={opt.optimized} onChange={(e) => setOpt({ ...opt, optimized: e.target.value, after: analyzeATS(e.target.value, jd) })} maxLength={MAX_RESUME_TEXT_CHARS} rows={16} className="mt-2 w-full rounded-xl bg-white p-4 font-mono text-xs leading-relaxed text-slate-800 ring-1 ring-slate-200 focus:outline-2 focus:outline-emerald-500" />
                    <p className="mt-2 text-xs text-slate-500">Review every claim before applying. Only add suggested keywords if they accurately reflect your experience.</p>
                    {opt.historySaved === false && <p className="mt-2 text-xs text-amber-700">The draft could not be saved to history; copy or download it before leaving.</p>}
                  </div>
                )}

                {/* Recommendations */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h3 className="flex items-center gap-2 font-bold text-slate-900"><Lightbulb className="h-4 w-4 text-amber-500" /> Recommendations</h3>
                  <ul className="mt-2 space-y-1.5">
                    {ats.recommendations.map((r) => (
                      <li key={r} className="flex items-start gap-2 text-sm text-slate-600"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />{r}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* ── Mercor roles browser ── */}
        <section className="mt-8 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-extrabold text-slate-900"><Building2 className="h-5 w-5 text-emerald-600" /> Mercor open roles</h2>
              <p className="mt-0.5 text-sm text-slate-500">
                {jobsLive ? "Live from Mercor's careers board (Ashby) + Expert Network pools" : "Expert Network pools (careers feed temporarily unavailable)"}
                {jobsFetchedAt && ` · updated ${new Date(jobsFetchedAt).toLocaleTimeString()}`}
              </p>
            </div>
            <button onClick={() => loadJobs(true)} disabled={jobsLoading} className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
              <RefreshCw className={`h-4 w-4 ${jobsLoading ? "animate-spin" : ""}`} /> Refresh roles
            </button>
          </div>

          <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={jobSearch} onChange={(e) => { setJobSearch(e.target.value); setVisibleRoles(ROLES_PAGE_SIZE); }} placeholder="Search roles, e.g. 'Software Engineer', 'Research', 'Finance'…"
                className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100" />
            </div>
            <div className="flex rounded-xl bg-slate-100 p-1">
              {(["all", "careers", "expert"] as const).map((s) => (
                <button key={s} onClick={() => { setSourceFilter(s); setVisibleRoles(ROLES_PAGE_SIZE); }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${sourceFilter === s ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"}`}>
                  {s === "all" ? "All" : s === "careers" ? "Mercor Careers" : "Expert Network"}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {departments.map((d) => (
              <button key={d} onClick={() => { setDeptFilter(d); setVisibleRoles(ROLES_PAGE_SIZE); }}
                className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${deptFilter === d ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}>
                {d}
              </button>
            ))}
          </div>

          <p className="mt-4 text-xs font-semibold text-slate-600" aria-live="polite">
            Showing {Math.min(visibleRoles, filteredJobs.length)} of {filteredJobs.length} role{filteredJobs.length === 1 ? "" : "s"}
            {filteredJobs.length !== jobs.length ? ` (filtered from ${jobs.length})` : ""}
            {matchMap.size > 0 ? " · sorted by match" : ""}
          </p>

          {!result && (
            <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
              <Lightbulb className="h-3.5 w-3.5 shrink-0" /> Upload your resume above to see a match % on every role — or browse freely and pick a target.
            </p>
          )}

          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredJobs.slice(0, visibleRoles).map((j) => {
              const m = matchMap.get(j.id);
              const isTarget = selectedRole?.id === j.id;
              return (
                <div key={j.id} className={`flex flex-col rounded-2xl border p-4 transition ${isTarget ? "border-emerald-400 bg-emerald-50/60 ring-2 ring-emerald-200" : "border-slate-200 bg-slate-50/50 hover:border-emerald-300"}`}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold leading-snug text-slate-900">{j.title}</p>
                    {m && <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-extrabold ring-1 ${matchColor(m.matchScore)}`}>{m.matchScore}%</span>}
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><Briefcase className="h-3 w-3" />{j.department}</span>
                    <span className="flex items-center gap-1"><MapPin className="h-3 w-3" />{j.location}{j.isRemote ? " · Remote" : ""}</span>
                    {j.payRange && <span className="flex items-center gap-1 font-semibold text-emerald-700"><DollarSign className="h-3 w-3" />{j.payRange}</span>}
                  </p>
                  {j.source === "expert" && <span className="mt-1.5 w-fit rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-700">EXPERT NETWORK · work.mercor.com</span>}
                  {m && m.matchedKeywords.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {m.matchedKeywords.slice(0, 4).map((k) => <span key={k} className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-100">{k}</span>)}
                    </div>
                  )}
                  <div className="mt-auto flex gap-1.5 pt-3">
                    <button onClick={() => selectRole(j)} className={`flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-bold ${isTarget ? "bg-emerald-600 text-white" : "bg-slate-900 text-white hover:bg-slate-800"}`}>
                      <Crosshair className="h-3.5 w-3.5" /> {isTarget ? "Targeting ✓" : "Target role"}
                    </button>
                    {result && (
                      <button onClick={() => optimize(j)} disabled={optimizing} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                        <Wand2 className="h-3.5 w-3.5" /> Optimize
                      </button>
                    )}
                    <a href={j.applyUrl} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1 rounded-lg bg-white px-2 py-2 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
                      <ExternalLink className="h-3.5 w-3.5" /> Apply
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
          {filteredJobs.length > visibleRoles && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button onClick={() => setVisibleRoles((n) => n + ROLES_PAGE_SIZE)} className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800">
                Show {Math.min(ROLES_PAGE_SIZE, filteredJobs.length - visibleRoles)} more
              </button>
              <button onClick={() => setVisibleRoles(filteredJobs.length)} className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                Show all {filteredJobs.length}
              </button>
            </div>
          )}
          {visibleRoles > ROLES_PAGE_SIZE && filteredJobs.length > ROLES_PAGE_SIZE && filteredJobs.length <= visibleRoles && (
            <div className="mt-5 text-center">
              <button onClick={() => setVisibleRoles(ROLES_PAGE_SIZE)} className="text-sm font-semibold text-emerald-700 hover:underline">Show fewer</button>
            </div>
          )}
          {filteredJobs.length === 0 && !jobsLoading && (
            <p className="mt-6 text-center text-sm text-slate-500">No roles match your filters.</p>
          )}
        </section>

        <footer className="mt-10 border-t border-slate-200 pt-6 text-center text-xs text-slate-500">
          TonyNoah ResumeATS × Mercor — independent tool, not affiliated with Mercor · Careers listings from Ashby; expert pools are curated and may change · Scores are estimates, not guarantees.
        </footer>
      </main>
    </div>
  );
}
