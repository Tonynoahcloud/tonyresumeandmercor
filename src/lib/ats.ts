// ─── ATS Engine: parsing, scoring & optimization ────────────────────────────

export interface ParsedResume {
  name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  linkedin: string | null;
  summary: string | null;
  skills: string[];
  experience: { title: string; company: string; period: string; bullets: string[] }[];
  education: { degree: string; school: string; period: string }[];
  projects: { name: string; description: string }[];
  sectionsFound: string[];
  rawText: string;
}

export interface AtsBreakdown {
  label: string;
  score: number; // 0-100
  max: number;
  detail: string;
  issues: string[];
  tips: string[];
}

export interface AtsResult {
  score: number;
  grade: string;
  breakdown: AtsBreakdown[];
  matchedKeywords: string[];
  missingKeywords: string[];
  keywordMatchPercent: number;
  strengths: string[];
  issues: string[];
  recommendations: string[];
  wordCount: number;
  charCount: number;
}

const SKILLS_DB = [
  "javascript","typescript","react","next.js","node.js","python","java","c++","c#","sql","postgresql","mysql","mongodb","redis",
  "aws","azure","gcp","docker","kubernetes","terraform","ci/cd","git","linux","rest api","graphql","microservices",
  "html","css","tailwind","vue","angular","svelte","express","django","flask","spring","laravel",
  "machine learning","deep learning","tensorflow","pytorch","pandas","numpy","scikit-learn","nlp","computer vision",
  "figma","ui/ux","design","agile","scrum","jira","confluence","product management","stakeholder","roadmap",
  "data analysis","excel","tableau","power bi","etl","spark","hadoop","kafka","airflow",
  "testing","jest","cypress","selenium","unit testing","tdd","code review",
  "leadership","communication","teamwork","problem solving","time management","mentoring","recruitment",
  "sales","marketing","seo","content","crm","hubspot","salesforce",
  "finance","accounting","budget","forecasting","risk management",
  "customer service","support","training","onboarding",
  "project management","pmp","waterfall","kanban",
  "security","penetration testing","encryption","oauth","jwt",
  "mobile","react native","flutter","swift","kotlin","android","ios",
  "devops","monitoring","prometheus","grafana","elk","nginx",
  "blockchain","web3","solidity","ethereum",
  "cloud","serverless","lambda","api gateway","s3","ec2","rds",
  "communication","collaboration","analytical","detail-oriented","fast learner",
];

const ACTION_VERBS = [
  "led","built","developed","designed","implemented","launched","managed","improved","optimized","reduced","increased",
  "automated","migrated","refactored","architected","delivered","created","streamlined","scaled","mentored","collaborated",
  "analyzed","engineered","shipped","drove","grew","transformed","modernized","integrated","deployed","configured",
  "tested","debugged","monitored","maintained","supported","negotiated","presented","trained","recruited","planned",
];

const SECTION_PATTERNS: Record<string, RegExp> = {
  "Summary": /\b(summary|profile|objective|about)\b/i,
  "Experience": /\b(experience|work history|employment|professional experience)\b/i,
  "Education": /\b(education|academic|qualifications|degree)\b/i,
  "Skills": /\b(skills|technical skills|competencies|expertise|technologies)\b/i,
  "Projects": /\b(projects|portfolio|personal projects)\b/i,
  "Certifications": /\b(certifications|certificates|licenses)\b/i,
  "Languages": /\b(languages|language proficiency)\b/i,
};

function extractKeywords(text: string): string[] {
  const lower = text.toLowerCase();
  const found = new Set<string>();
  for (const skill of SKILLS_DB) {
    // word-boundary-ish match
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
    if (re.test(lower)) found.add(skill);
  }
  return Array.from(found);
}

function extractJdKeywords(jd: string): string[] {
  if (!jd.trim()) return [];
  const lower = jd.toLowerCase();
  const found = new Set<string>();
  for (const skill of SKILLS_DB) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
    if (re.test(lower)) found.add(skill);
  }
  // Also extract capitalized phrases that look like tools/tech
  const caps = jd.match(/\b[A-Z][A-Za-z0-9.+#]{2,}\b/g) || [];
  for (const c of caps) {
    const cl = c.toLowerCase();
    if (!["the","and","for","with","you","our","are","this","that","will","from"].includes(cl)) {
      found.add(cl);
    }
  }
  return Array.from(found).slice(0, 60);
}

export function parseResumeText(raw: string): ParsedResume {
  const text = raw.replace(/\r/g, "\n");
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  const email = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0] ?? null;
  const phone = text.match(/(\+?\d[\d\s\-().]{7,}\d)/)?.[0]?.trim() ?? null;
  const linkedin = text.match(/linkedin\.com\/[^\s]+/i)?.[0] ?? null;

  // Name: first non-empty line that looks like a name (2-4 words, title case-ish, no @)
  let name: string | null = null;
  for (const line of lines.slice(0, 5)) {
    if (line.includes("@") || line.length > 50) continue;
    if (/^[A-Z][a-z]+(\s+[A-Z][a-z]+){1,3}$/.test(line)) { name = line; break; }
  }
  if (!name && lines[0] && lines[0].length < 50 && !lines[0].includes("@")) name = lines[0];

  const locationMatch = text.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*,\s*[A-Z]{2})\b/);
  const location = locationMatch?.[1] ?? null;

  const sectionsFound: string[] = [];
  for (const [label, re] of Object.entries(SECTION_PATTERNS)) {
    if (re.test(text)) sectionsFound.push(label);
  }

  const skills = extractKeywords(text);

  // Experience: crude split on lines containing year ranges
  const experience: ParsedResume["experience"] = [];
  const expBlocks = text.split(/(?=\n\s*(?:19|20)\d{2})/);
  for (const block of expBlocks.slice(0, 8)) {
    const period = block.match(/((?:19|20)\d{2}\s*[-–—]\s*(?:(?:19|20)\d{2}|Present|Current))/i)?.[1];
    if (!period) continue;
    const blockLines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const titleLine = blockLines.find((l) => l !== period && l.length > 2 && l.length < 80) || "";
    const bullets = blockLines.filter((l) => /^[•\-\*▪◦]/.test(l)).map((l) => l.replace(/^[•\-\*▪◦]\s*/, ""));
    if (titleLine) experience.push({ title: titleLine, company: "", period, bullets });
  }

  const education: ParsedResume["education"] = [];
  const eduMatch = text.match(/(Bachelor|Master|PhD|B\.?S\.?|M\.?S\.?|B\.?E\.?|M\.?E\.?|Diploma|Associate)[^\n]*/i);
  if (eduMatch) education.push({ degree: eduMatch[0].trim(), school: "", period: "" });

  // Summary: text after Summary/Profile heading
  let summary: string | null = null;
  const sumMatch = text.match(/(?:summary|profile|objective|about)\s*:?\s*\n+([\s\S]{40,600}?)(?=\n\s*(?:experience|education|skills|projects)\b|$)/i);
  if (sumMatch) summary = sumMatch[1].replace(/\s+/g, " ").trim();

  return { name, email, phone, location, linkedin, summary, skills, experience, education, projects: [], sectionsFound, rawText: raw };
}

export function analyzeATS(raw: string, jobDescription = ""): AtsResult {
  const text = raw;
  const lower = text.toLowerCase();
  const words = text.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const charCount = text.length;

  const resumeKeywords = extractKeywords(text);
  const jdKeywords = extractJdKeywords(jobDescription);
  const matchedKeywords = jdKeywords.filter((k) => resumeKeywords.includes(k) || lower.includes(k));
  const missingKeywords = jdKeywords.filter((k) => !matchedKeywords.includes(k));
  const keywordMatchPercent = jdKeywords.length ? Math.round((matchedKeywords.length / jdKeywords.length) * 100) : Math.min(100, resumeKeywords.length * 4);

  const breakdown: AtsBreakdown[] = [];
  const strengths: string[] = [];
  const issues: string[] = [];
  const recommendations: string[] = [];

  // 1. Contact info (15)
  const hasEmail = /[\w.+-]+@[\w-]+\.[\w.]+/.test(text);
  const hasPhone = /(\+?\d[\d\s\-().]{7,}\d)/.test(text);
  const hasLinkedIn = /linkedin/i.test(text);
  const contactScore = (hasEmail ? 6 : 0) + (hasPhone ? 5 : 0) + (hasLinkedIn ? 4 : 0);
  breakdown.push({
    label: "Contact Information", score: contactScore, max: 15,
    detail: `${[hasEmail && "email", hasPhone && "phone", hasLinkedIn && "LinkedIn"].filter(Boolean).join(", ") || "none"} found`,
    issues: [!hasEmail && "Missing email address", !hasPhone && "Missing phone number", !hasLinkedIn && "Missing LinkedIn URL"].filter(Boolean) as string[],
    tips: ["Add a professional email, phone, and LinkedIn at the top — ATS parsers scan the header first."],
  });
  if (hasEmail && hasPhone) strengths.push("Complete contact header");
  if (!hasEmail) issues.push("No email address detected");

  // 2. Sections (20)
  const foundSections = Object.entries(SECTION_PATTERNS).filter(([, re]) => re.test(text)).map(([k]) => k);
  const sectionScore = Math.min(20, foundSections.length * 4);
  breakdown.push({
    label: "Required Sections", score: sectionScore, max: 20,
    detail: `${foundSections.length}/7 sections found: ${foundSections.join(", ") || "none"}`,
    issues: ["Experience", "Education", "Skills", "Summary"].filter((s) => !foundSections.includes(s)).map((s) => `Missing "${s}" section`),
    tips: ["Use standard headings: Summary, Experience, Education, Skills, Projects. Avoid creative titles like 'My Journey'."],
  });
  if (foundSections.length >= 4) strengths.push(`${foundSections.length} standard sections detected`);
  if (!foundSections.includes("Skills")) issues.push("No Skills section — ATS relies on it heavily");

  // 3. Keywords (30)
  const kwScore = jdKeywords.length ? Math.round((matchedKeywords.length / Math.max(1, jdKeywords.length)) * 30) : Math.min(30, resumeKeywords.length * 2);
  breakdown.push({
    label: "Keyword Match", score: kwScore, max: 30,
    detail: jdKeywords.length ? `${matchedKeywords.length}/${jdKeywords.length} job keywords matched (${keywordMatchPercent}%)` : `${resumeKeywords.length} skills detected (add a job description for precise matching)`,
    issues: missingKeywords.slice(0, 6).map((k) => `Missing keyword: "${k}"`),
    tips: ["Mirror the exact wording from the job description. If the JD says 'React.js', write 'React.js' — not just 'React'."],
  });
  if (keywordMatchPercent >= 70 && jdKeywords.length) strengths.push(`Strong keyword match (${keywordMatchPercent}%)`);
  if (missingKeywords.length > 5 && jdKeywords.length) issues.push(`${missingKeywords.length} job keywords missing`);

  // 4. Experience quality (20)
  const bullets = (text.match(/^[•\-\*▪◦]\s+/gm) || []).length;
  const quantified = (text.match(/\d+\s?%|\$\s?\d+|\b\d+\s?(users|customers|requests|ms|seconds|hours|days|team|engineers)\b/gi) || []).length;
  const actionHits = ACTION_VERBS.filter((v) => new RegExp(`\\b${v}\\b`, "i").test(text)).length;
  const expScore = Math.min(20, Math.min(8, bullets * 1.5) + Math.min(7, quantified * 2) + Math.min(5, actionHits * 0.8));
  breakdown.push({
    label: "Experience & Impact", score: Math.round(expScore), max: 20,
    detail: `${bullets} bullet points, ${quantified} quantified results, ${actionHits} action verbs`,
    issues: [bullets < 4 && "Fewer than 4 bullet points", quantified === 0 && "No quantified achievements (%, $, numbers)", actionHits < 3 && "Weak action verbs — start bullets with Led, Built, Improved…"].filter(Boolean) as string[],
    tips: ["Use the formula: Action verb + what you did + measurable result. e.g. 'Reduced API latency by 40% for 2M daily users.'"],
  });
  if (quantified >= 2) strengths.push(`${quantified} quantified achievements`);
  if (quantified === 0) issues.push("No numbers or metrics in achievements");

  // 5. Formatting & readability (15)
  const hasTables = /\t{2,}|\s{4,}\S/.test(text);
  const lines = text.split("\n");
  const longLines = lines.filter((l) => l.length > 140).length;
  const fmtScore = Math.max(0, 15 - (hasTables ? 4 : 0) - Math.min(6, longLines));
  breakdown.push({
    label: "Formatting & Readability", score: fmtScore, max: 15,
    detail: `${wordCount} words, ${lines.length} lines${hasTables ? ", possible table/column layout" : ""}`,
    issues: [hasTables && "Tables/columns detected — ATS parsers struggle with multi-column layouts", longLines > 3 && `${longLines} overly long lines`].filter(Boolean) as string[],
    tips: ["Single-column layout, standard fonts (Calibri/Arial), no headers/footers, no images or text boxes."],
  });
  if (!hasTables) strengths.push("Clean single-column layout");
  if (wordCount < 150) issues.push("Resume may be too short (<150 words)");
  if (wordCount > 900) issues.push("Resume may be too long (>900 words) — aim for 400–700");

  const total = breakdown.reduce((s, b) => s + b.score, 0);
  const grade = total >= 85 ? "Excellent" : total >= 70 ? "Good" : total >= 50 ? "Fair" : "Needs Work";

  if (resumeKeywords.length >= 8) strengths.push(`${resumeKeywords.length} technical skills detected`);
  if (!jobDescription.trim()) recommendations.push("Paste a target job description to unlock precise keyword matching.");
  recommendations.push(
    "Tailor your Summary to the role using keywords from the job posting.",
    "Rewrite 2–3 bullets to include measurable outcomes.",
    "Ensure your Skills section lists tools exactly as named in the JD.",
    "Export as PDF from a single-column template (no tables, no graphics)."
  );

  return {
    score: total, grade, breakdown,
    matchedKeywords, missingKeywords, keywordMatchPercent,
    strengths, issues, recommendations,
    wordCount, charCount,
  };
}

// ─── Optimization ────────────────────────────────────────────────────────────
// Keep the candidate's original claims and sections. Only change formatting and
// suggest missing role terms separately; never invent skills or achievements.
export function optimizeResume(raw: string, jobDescription = ""): { optimized: string; changes: string[] } {
  const headings: Record<string, string> = {
    "profile": "SUMMARY", "professional profile": "SUMMARY", "professional summary": "SUMMARY",
    "objective": "SUMMARY", "summary": "SUMMARY", "about me": "SUMMARY",
    "work history": "EXPERIENCE", "professional experience": "EXPERIENCE", "employment history": "EXPERIENCE", "experience": "EXPERIENCE",
    "technical skills": "SKILLS", "key skills": "SKILLS", "skills": "SKILLS", "competencies": "SKILLS",
    "education": "EDUCATION", "academic background": "EDUCATION",
    "projects": "PROJECTS", "personal projects": "PROJECTS",
    "certifications": "CERTIFICATIONS", "certificates": "CERTIFICATIONS", "languages": "LANGUAGES",
  };
  let headingsChanged = 0;
  let bulletsChanged = 0;
  const lines = raw.replace(/\r\n?/g, "\n").replace(/\f/g, "\n").split("\n").map((line) => {
    const clean = line.trim();
    const heading = headings[clean.replace(/:$/, "").toLowerCase()];
    if (heading) {
      if (clean !== heading) headingsChanged++;
      return heading;
    }
    if (/^[•▪◦*]\s*/.test(clean)) {
      bulletsChanged++;
      return clean.replace(/^[•▪◦*]\s*/, "- ");
    }
    return clean;
  });
  const optimized = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const resumeSkills = new Set(extractKeywords(raw));
  const missing = extractKeywords(jobDescription).filter((term) => !resumeSkills.has(term));
  const changes = ["Preserved your original experience, education, and claims."];
  if (headingsChanged) changes.push(`Standardized ${headingsChanged} section heading${headingsChanged === 1 ? "" : "s"}.`);
  if (bulletsChanged) changes.push("Converted bullets to a simple, ATS-readable format.");
  if (missing.length) changes.push(`Review role terms only if they reflect your experience: ${missing.slice(0, 8).join(", ")}.`);
  if (!jobDescription.trim()) changes.push("Choose a role to see relevant keyword suggestions.");
  return { optimized, changes };
}

export const SAMPLE_RESUME = `Alex Carter
alex.carter@email.com | +1 (415) 555-0132 | San Francisco, CA | linkedin.com/in/alexcarter

SUMMARY
Software engineer with experience building web applications.

EXPERIENCE
Software Engineer — 2021 - Present
• Worked on the frontend of a SaaS platform
• Fixed bugs and helped the team
• Built dashboards using React

Junior Developer — 2019 - 2021
• Wrote code in JavaScript
• Attended meetings

EDUCATION
Bachelor of Science in Computer Science — UC Berkeley

SKILLS
JavaScript, React, HTML, CSS, Git`;

export const SAMPLE_JD = `We are hiring a Senior Frontend Engineer to join our product team.

Requirements:
- 4+ years of experience with React, TypeScript, and Next.js
- Strong knowledge of REST API and GraphQL
- Experience with testing frameworks like Jest and Cypress
- Familiarity with AWS, Docker, and CI/CD pipelines
- Excellent communication and collaboration skills
- Experience with agile methodologies and code review

Nice to have: Tailwind CSS, performance optimization, mentoring junior engineers.`;
