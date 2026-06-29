/**
 * Create the schema (extensions, tables, HNSW indexes).
 *   npm run db:init
 * Works against either driver (pg or data-api) selected in .env.
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { env } from "../src/lib/env";
import { exec, closePool } from "../src/lib/db";

async function main() {
  let sql = readFileSync(join(process.cwd(), "sql", "schema.sql"), "utf8");

  // Keep the vector dimension in sync with EMBED_DIM without editing schema.sql.
  if (env.ai.embedDim !== 1024) {
    sql = sql.replace(/vector\(1024\)/g, `vector(${env.ai.embedDim})`);
    console.log(`Adjusted vector dimension to ${env.ai.embedDim}.`);
  }

  console.log(`Initialising schema via driver "${env.db.driver}"…`);

  if (env.db.driver === "data-api") {
    // The Data API runs one statement per call. Strip line comments first
    // (otherwise a statement preceded by a -- comment gets misclassified),
    // then split on semicolons. The schema has no ';' inside string literals.
    const stripped = sql
      .split("\n")
      .map((line) => {
        const i = line.indexOf("--");
        return i === -1 ? line : line.slice(0, i);
      })
      .join("\n");
    const statements = stripped
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (const stmt of statements) {
      await exec(stmt);
      console.log("  ✓", stmt.split("\n")[0].slice(0, 70));
    }
  } else {
    await exec(sql);
  }

  console.log("Schema ready.");
  await closePool();
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("init-db failed:", e);
    process.exit(1);
  });
