import { NextRequest, NextResponse } from "next/server";
import { fetchMercorJobs, matchResumeToJobs } from "@/lib/mercor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/mercor/jobs — list live Mercor roles (Ashby careers + expert pools)
export async function GET(req: NextRequest) {
  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const { jobs, fetchedAt, live } = await fetchMercorJobs(refresh);
  return NextResponse.json({
    ok: true,
    live,
    fetchedAt,
    count: jobs.length,
    jobs: jobs.map((j) => ({
      id: j.id,
      title: j.title,
      department: j.department,
      location: j.location,
      employmentType: j.employmentType,
      isRemote: j.isRemote,
      jobUrl: j.jobUrl,
      applyUrl: j.applyUrl,
      source: j.source,
      payRange: j.payRange || null,
      description: j.description.slice(0, 4000),
    })),
  });
}

// POST /api/mercor/jobs — rank Mercor roles against a resume
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const resumeText: string = body.resumeText || "";
    if (resumeText.trim().length < 50) {
      return NextResponse.json({ error: "TOO_SHORT", message: "Resume text too short to match." }, { status: 400 });
    }
    const { jobs } = await fetchMercorJobs();
    const matches = matchResumeToJobs(resumeText, jobs, 10);
    return NextResponse.json({ ok: true, matches });
  } catch (e) {
    console.error("Match error:", e);
    return NextResponse.json({ error: "MATCH_FAILED", message: "Matching failed. Please try again." }, { status: 500 });
  }
}
