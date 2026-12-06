# TonyNoah ResumeATS × Mercor

A full-stack Next.js app for extracting PDF resume text, comparing it with Mercor roles, and preparing a readable ATS draft. It needs server-side API routes and PostgreSQL. **GitHub Pages is static-only and cannot run this app**; GitHub may still host the source repository while Vercel hosts the application.

## Deploy on Vercel

1. Push this project to a GitHub repository. Do **not** commit `.env` or `.env.local`; `.gitignore` excludes them.
2. In [Vercel](https://vercel.com/new), choose **Add New → Project**, import the repository, leave the framework preset as **Next.js**, and use the project root as the root directory.
3. Create or connect a hosted PostgreSQL database through Vercel's Marketplace (for example, Neon), or use another PostgreSQL provider. The local `127.0.0.1` database cannot be reached from Vercel.
4. In the Vercel project’s **Settings → Environment Variables**, set `DATABASE_URL` to the hosted PostgreSQL connection string for **Production** and, if desired, **Preview**. Include the SSL parameters required by your provider. Do not prefix it with `NEXT_PUBLIC_`. For application traffic, `DATABASE_URL_POOLED` is optional and takes precedence when present.
5. Deploy the project. You can deploy directly from the imported Git repository; subsequent pushes deploy automatically. If you add or change environment variables after a deployment, redeploy for them to take effect.
6. Initialize the database schema **once for each separate database**. From a local copy of this project with Node.js 22 installed, run:

   ```bash
   npm ci
   npx vercel login
   npx vercel link
   npx vercel env pull .env.local --environment=production
   npx drizzle-kit push
   ```

   Alternatively, put the hosted connection string in your local `.env.local` and run `npx drizzle-kit push`. If your provider recommends a direct (non-pooled) connection for schema changes, set `DIRECT_DATABASE_URL` locally to that URL. The schema command uses `DIRECT_DATABASE_URL` first, then `DATABASE_URL`. `drizzle-kit push` changes the selected database: review its prompts and use a dedicated application database.
7. Open the Vercel URL and check `/api/health` (it should return `{"ok":true}`). Test a PDF or pasted resume, job matching, optimization, and browser history.

GitHub is optional: after linking and configuring the environment, `npx vercel --prod` deploys from the CLI without GitHub Pages. A Vercel account and an accessible PostgreSQL database are still required. Creating the repository, Vercel project, and hosted database requires access to your own accounts; this project cannot provision them automatically.

## Local development

Copy `.env.example` to `.env.local` and set your PostgreSQL connection string, then run:

```bash
npm ci
npx drizzle-kit push
npm run dev
```

Visit `http://localhost:3000`. Never commit real credentials. The application prefers `DATABASE_URL_POOLED` over `DATABASE_URL`; Drizzle Kit uses `DIRECT_DATABASE_URL` over `DATABASE_URL`. Environment variables provided by your shell take precedence over `.env.local`, which takes precedence over `.env`.

## Important deployment notes

- **PDF size:** uploads are capped at 4 MB to leave room under Vercel Functions’ default 4.5 MB request-body limit. Larger files can be compressed or pasted as text. Image-only scanned PDFs require OCR first.
- **Privacy:** extracted resume text and optional target job descriptions are stored in PostgreSQL. History is isolated to a random, HttpOnly browser cookie. Clearing cookies or switching devices loses access to that browser's history; this is not an account/login system. Legacy records from before browser isolation are not shown. The app does not store the uploaded PDF file itself.
- **Mercor data:** salaried careers listings come from Mercor's public Ashby board. Expert Network entries are curated, not a live or complete listing of the `work.mercor.com` marketplace. Verify the current role and eligibility on Mercor before applying. This independent app is not affiliated with Mercor.
- **ATS guidance:** scores are heuristics, not guarantees. Review the generated draft and include suggested keywords only when accurate; the optimizer does not verify qualifications.
- **Database security:** use a dedicated database, a pooled connection for serverless traffic, provider-enforced TLS, backups, and appropriate access controls. Configure authentication, retention, deletion, rate limiting, and a privacy policy before broad public or multi-user use. Anonymous browser sessions do not provide account recovery.

More information: [Next.js on Vercel](https://vercel.com/docs/frameworks/full-stack/nextjs), [Postgres on Vercel](https://vercel.com/docs/postgres), and [Vercel Functions limits](https://vercel.com/docs/functions/limitations).
# tonyresumeandmercor
