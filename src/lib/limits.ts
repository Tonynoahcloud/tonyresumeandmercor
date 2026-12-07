// Leave headroom under Vercel's default 4.5 MB function payload limit for
// multipart headers and an accompanying job description.
export const MAX_PDF_BYTES = 4 * 1024 * 1024;
export const MAX_PDF_LABEL = "4 MB";
export const MAX_RESUME_TEXT_CHARS = 100_000;
export const MAX_JOB_DESCRIPTION_CHARS = 40_000;
