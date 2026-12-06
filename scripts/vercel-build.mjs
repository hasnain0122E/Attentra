/**
 * Vercel build entry (package.json "vercel-build").
 *
 * Preview deploys share the production database, so migrations run only
 * when VERCEL_ENV === "production": an unmerged PR's migration never
 * reaches production. A failed migration stops the deploy before building.
 * `next build` always runs.
 */

import { spawnSync } from "node:child_process";

const isWindows = process.platform === "win32";

function run(args) {
  const res = spawnSync("npx", args, { stdio: "inherit", shell: isWindows });
  if (res.error) {
    console.error(`[vercel-build] could not start npx ${args.join(" ")}: ${res.error.message}`);
    return 1;
  }
  return res.status ?? 1;
}

const env = process.env.VERCEL_ENV ?? "(unset)";
if (process.env.VERCEL_ENV === "production") {
  console.log("[vercel-build] VERCEL_ENV=production: running prisma migrate deploy");
  const code = run(["prisma", "migrate", "deploy"]);
  if (code !== 0) {
    console.error(`[vercel-build] prisma migrate deploy failed (exit ${code}); stopping the deploy.`);
    process.exit(code);
  }
} else {
  console.log(`[vercel-build] VERCEL_ENV=${env}: skipping migrations (production deploys only)`);
}

process.exit(run(["next", "build"]));
