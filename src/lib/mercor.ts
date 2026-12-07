// ─── Mercor job listings: live sync + resume matching ───────────────────────
// Sources:
//  1. Mercor careers (salaried roles) — public Ashby API, no auth required:
//     https://api.ashbyhq.com/posting-api/job-board/mercor
//  2. Mercor Expert Network (work.mercor.com) — Cloudflare-protected, so we
//     ship curated standing expert pools with verified listing URLs.

export interface MercorJob {
  id: string;
  title: string;
  department: string;
  location: string;
  employmentType: string;
  isRemote: boolean;
  jobUrl: string;
  applyUrl: string;
  description: string;
  source: "careers" | "expert";
  payRange?: string;
}

export interface JobMatch {
  job: MercorJob;
  matchScore: number;
  matchedKeywords: string[];
  missingKeywords: string[];
  reasons: string[];
}

// ─── Curated Expert Network pools (work.mercor.com standing listings) ───────
const EXPERT_JOBS: MercorJob[] = [
  {
    id: "expert-software-engineering",
    title: "Software Engineering Expert",
    department: "Expert Network",
    location: "Remote",
    employmentType: "Contract",
    isRemote: true,
    jobUrl: "https://work.mercor.com/jobs/list_AAABoKOP6g9ZUjU9LdNBCqS7/software-engineering-expert",
    applyUrl: "https://work.mercor.com/jobs/list_AAABoKOP6g9ZUjU9LdNBCqS7/software-engineering-expert",
    source: "expert",
    payRange: "$70–150/hr",
    description:
      "Mercor partners with leading AI labs to train frontier models using human expertise. This is a standing listing for software engineers who want AI training and evaluation work. You will write engineering problems from systems you have shipped, grade model-written code and design, and flag where a model's code would fail in production given concurrency, scale, error handling, or operating cost. Software engineering listings on Mercor have posted at $70 to $150 an hour. This pool spans frontend (React, TypeScript, Next.js); backend (Java, Go, Node.js); full-stack; mobile (Android, iOS); DevOps and platform engineering; systems and performance engineering; QA and automation; security engineering. Apply with your resume, then take a short AI interview (about 20 minutes).",
  },
  {
    id: "expert-generalist",
    title: "Generalist Expert",
    department: "Expert Network",
    location: "Remote",
    employmentType: "Contract",
    isRemote: true,
    jobUrl: "https://work.mercor.com/jobs/list_AAABoKORCF2dakrez4FCAo_G/generalist-expert",
    applyUrl: "https://work.mercor.com/jobs/list_AAABoKORCF2dakrez4FCAo_G/generalist-expert",
    source: "expert",
    payRange: "$40–70/hr",
    description:
      "A standing listing for generalists who want AI training and evaluation work. You will write prompts and reference answers on everyday questions, grade model output on general reasoning, and flag where a model is confidently wrong or contradicts itself. Most contracts in this field have paid $40 to $70 an hour. Requirements: careful reading and sound judgment from a professional or academic background in any field, clear written communication, comfort with ambiguous tasks. Apply with your resume, then take an assessment.",
  },
  {
    id: "expert-mercor-generalist",
    title: "Mercor Generalist",
    department: "Expert Network",
    location: "Remote",
    employmentType: "Contract",
    isRemote: true,
    jobUrl: "https://work.mercor.com/jobs/list_AAABmfCrEA8Ox8FCdHNK0qpQ/mercor-generalist",
    applyUrl: "https://work.mercor.com/jobs/list_AAABmfCrEA8Ox8FCdHNK0qpQ/mercor-generalist",
    source: "expert",
    payRange: "$40–70/hr",
    description:
      "Mercor connects professionals to AI training projects with leading AI companies. Work involves reviewing LLM outputs related to your area of expertise, creating examples that teach models how experts think, and evaluating quality using clear standards. Compensation depends on expertise, complexity, and demand. Minimum qualifications typically require undergraduate-level expertise; many projects require years of professional experience or an advanced degree. No prior AI experience needed.",
  },
  {
    id: "expert-rubrics-generalist",
    title: "Rubrics Expert — Generalist",
    department: "Expert Network",
    location: "Remote",
    employmentType: "Contract",
    isRemote: true,
    jobUrl: "https://work.mercor.com/jobs/list_AAABoh_5IzK-FjrYsTBDUpmc/rubrics-expert-generalist",
    applyUrl: "https://work.mercor.com/jobs/list_AAABoh_5IzK-FjrYsTBDUpmc/rubrics-expert-generalist",
    source: "expert",
    payRange: "$40–70/hr",
    description:
      "Standing listing for experts who design evaluation rubrics and grade AI model output against them. You will write operating problems from real work, grade model-written analysis for correctness and completeness, and flag where a model's recommendation would fail in practice. Requires professional experience, clear written communication, and sound judgment. Apply with your resume and take a short AI interview.",
  },
];

// ─── Ashby sync (with in-memory cache) ──────────────────────────────────────
const ASHBY_URL = "https://api.ashbyhq.com/posting-api/job-board/mercor";
let cache: { jobs: MercorJob[]; at: number } | null = null;
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

interface AshbyJob {
  id: string;
  title: string;
  department: string;
  employmentType?: string;
  location?: string;
  isRemote?: boolean;
  jobUrl?: string;
  applyUrl?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  isListed?: boolean;
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function fetchMercorJobs(force = false): Promise<{ jobs: MercorJob[]; fetchedAt: string; live: boolean }> {
  if (!force && cache && Date.now() - cache.at < CACHE_TTL) {
    return { jobs: cache.jobs, fetchedAt: new Date(cache.at).toISOString(), live: true };
  }
  try {
    // The upstream response can exceed Next.js' data-cache item limit. Use a
    // short per-instance cache instead, and bound slow upstream requests.
    const res = await fetch(ASHBY_URL, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`Ashby ${res.status}`);
    const data = (await res.json()) as { jobs: AshbyJob[] };
    // Ashby returns the same role once per location — dedupe by title + department
    const seen = new Set<string>();
    const uniqueJobs = (data.jobs || []).filter((j) => {
      const key = `${(j.title || "").trim().toLowerCase()}|${(j.department || "").trim().toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const careers: MercorJob[] = uniqueJobs
      .filter((j) => j.isListed !== false)
      .map((j) => ({
        id: j.id,
        title: j.title,
        department: (j.department || "General").trim(),
        location: j.location || "San Francisco",
        employmentType: j.employmentType || "FullTime",
        isRemote: !!j.isRemote,
        jobUrl: j.jobUrl || `https://jobs.ashbyhq.com/mercor/${j.id}`,
        applyUrl: j.applyUrl || `https://jobs.ashbyhq.com/mercor/${j.id}/application`,
        description: j.descriptionPlain || stripHtml(j.descriptionHtml || ""),
        source: "careers" as const,
      }));
    const jobs = [...EXPERT_JOBS, ...careers];
    cache = { jobs, at: Date.now() };
    return { jobs, fetchedAt: new Date().toISOString(), live: true };
  } catch (e) {
    console.error("Ashby fetch failed, serving curated expert pools:", e);
    // Graceful degradation: expert pools still work for matching
    return { jobs: EXPERT_JOBS, fetchedAt: new Date().toISOString(), live: false };
  }
}

// ─── Matching engine ────────────────────────────────────────────────────────
const SKILLS_DB = [
  "javascript","typescript","react","next.js","node.js","python","java","go","c++","sql","postgresql","mysql","mongodb","redis",
  "aws","azure","gcp","docker","kubernetes","terraform","ci/cd","git","linux","rest api","graphql","microservices",
  "html","css","tailwind","vue","angular","express","django","flask","spring",
  "machine learning","deep learning","tensorflow","pytorch","pandas","numpy","scikit-learn","nlp","llm","ai","data analysis",
  "figma","ui/ux","design","agile","scrum","jira","product management","roadmap","stakeholder",
  "excel","tableau","power bi","etl","spark","kafka","airflow","finance","accounting","budget","forecasting",
  "sales","marketing","seo","crm","hubspot","salesforce","recruitment","hr","operations","logistics","procurement",
  "testing","jest","cypress","selenium","security","encryption","oauth","mobile","react native","flutter","swift","kotlin",
  "devops","monitoring","grafana","prometheus","blockchain","web3","solidity","cloud","serverless","lambda",
  "communication","leadership","mentoring","project management","strategy","consulting","research","writing","analysis",
];

function extractSkills(text: string): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  for (const skill of SKILLS_DB) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(lower)) found.add(skill);
  }
  return Array.from(found);
}

// Department affinity signals: resume keywords → Mercor departments
const DEPT_SIGNALS: Record<string, string[]> = {
  Engineering: ["react","typescript","javascript","node.js","python","java","go","aws","docker","kubernetes","backend","frontend","full-stack","api","devops","software","engineer","developer","code","programming"],
  Research: ["machine learning","deep learning","tensorflow","pytorch","nlp","llm","ai","research","data science","statistics","benchmark","evaluation","model"],
  Operations: ["operations","project management","logistics","procurement","supply chain","process","strategy","consulting","stakeholder","coordination","execution"],
  Finance: ["finance","accounting","budget","forecasting","financial","excel","analysis","revenue","cost","audit","tax"],
  Talent: ["recruitment","hr","hiring","talent","onboarding","training","people","interview"],
  "People Team": ["recruitment","hr","hiring","talent","onboarding","training","people","culture"],
  Marketing: ["marketing","seo","content","brand","campaign","growth","social media","copywriting"],
  Security: ["security","encryption","oauth","penetration","compliance","risk","audit"],
  "Enterprise Agents": ["sales","enterprise","client","partnerships","account management","crm","b2b","negotiation"],
  Deeptune: ["operations","project management","coordination","execution","strategy"],
};

function deptAffinity(resumeLower: string, department: string): number {
  const signals = DEPT_SIGNALS[department];
  if (!signals) return 0;
  const hits = signals.filter((s) => resumeLower.includes(s)).length;
  return Math.min(1, hits / 3);
}

export function matchResumeToJobs(resumeText: string, jobs: MercorJob[], limit = 8): JobMatch[] {
  const resumeLower = resumeText.toLowerCase();
  const resumeSkills = new Set(extractSkills(resumeText));
  const resumeWords = new Set(resumeLower.split(/[^a-z0-9+#.]+/).filter((w) => w.length > 3));

  const scored = jobs.map((job) => {
    const jobText = `${job.title} ${job.description}`.toLowerCase();
    const jobSkills = extractSkills(jobText);

    const matched = jobSkills.filter((s) => resumeSkills.has(s));
    const missing = jobSkills.filter((s) => !resumeSkills.has(s));

    // Keyword overlap (skills + title words)
    const titleWords = job.title.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);
    const titleHits = titleWords.filter((w) => resumeWords.has(w)).length;
    const skillCoverage = jobSkills.length ? matched.length / jobSkills.length : 0;
    const titleCoverage = titleWords.length ? titleHits / titleWords.length : 0;

    // Department affinity
    const affinity = deptAffinity(resumeLower, job.department);

    // Expert pools are broad — boost them when the resume has any professional signal
    const expertBoost = job.source === "expert" ? 0.08 : 0;

    const score = Math.round(
      Math.min(98, (skillCoverage * 45 + titleCoverage * 20 + affinity * 27 + expertBoost * 100) * (jobSkills.length ? 1 : 0.6))
    );

    const reasons: string[] = [];
    if (matched.length >= 3) reasons.push(`Matches ${matched.length} key skills: ${matched.slice(0, 4).join(", ")}`);
    else if (matched.length > 0) reasons.push(`Matches skills: ${matched.slice(0, 4).join(", ")}`);
    if (affinity >= 0.5) reasons.push(`Strong ${job.department} background`);
    if (titleHits >= 2) reasons.push(`Title aligns: "${titleWords.filter((w) => resumeWords.has(w)).join(", ")}"`);
    if (job.source === "expert") reasons.push("Open expert pool — no prior AI experience required");
    if (!reasons.length) reasons.push("General profile fit — optimize to strengthen");

    return {
      job,
      matchScore: Math.max(5, score),
      matchedKeywords: matched,
      missingKeywords: missing.slice(0, 10),
      reasons,
    };
  });

  return scored.sort((a, b) => b.matchScore - a.matchScore).slice(0, limit);
}
