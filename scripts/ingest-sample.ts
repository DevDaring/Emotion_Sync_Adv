/**
 * Ingest the bundled sample title (builds its emotional digital twin).
 *   npm run ingest:sample
 */
import "dotenv/config";
import { ingestScript } from "../src/lib/engine";
import { SAMPLE_SCRIPT, SAMPLE_TITLE } from "../src/lib/sample";
import { closePool } from "../src/lib/db";

async function main() {
  console.log(`Ingesting "${SAMPLE_TITLE}"…`);
  const res = await ingestScript(SAMPLE_TITLE, SAMPLE_SCRIPT);
  console.log(`  ✓ ${res.sceneCount} scenes, ~${Math.round(res.durationS / 60)} min  (title ${res.titleId})`);
  await closePool();
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("ingest-sample failed:", e);
    process.exit(1);
  });
