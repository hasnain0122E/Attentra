// Writes src/lib/admin/migrations.generated.json from prisma/migrations so
// the admin console can compare applied migrations with the ones this
// build ships. A test fails if the file is stale: run `npm run admin:migrations`.
import { readdirSync, statSync, writeFileSync } from "fs";
import path from "path";

const dir = path.join("prisma", "migrations");
const migrations = readdirSync(dir)
  .filter((d) => statSync(path.join(dir, d)).isDirectory())
  .sort();
writeFileSync("src/lib/admin/migrations.generated.json", JSON.stringify({ migrations }, null, 2) + "\n");
console.log(`Wrote ${migrations.length} migration names.`);
