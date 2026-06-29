/**
 * Seed a handful of ad creatives so the resonance/yield demos have inventory.
 *   npm run db:seed
 */
import "dotenv/config";
import { createCreativeFromBrief } from "../src/lib/engine";
import { closePool } from "../src/lib/db";

const BRIEFS = [
  { advertiser: "Aurora Coffee", topic: "a calm morning ritual", targetTone: "warm, comforting, hopeful", bid_cpm: 14 },
  { advertiser: "Northwind Travel", topic: "weekend getaways", targetTone: "uplifting, adventurous, joyful", bid_cpm: 18 },
  { advertiser: "Sentinel Insurance", topic: "family protection", targetTone: "reassuring, steady, trustworthy", bid_cpm: 22 },
  { advertiser: "Lumen Fitness", topic: "morning workouts", targetTone: "energetic, motivating, bright", bid_cpm: 11 },
];

async function main() {
  console.log("Seeding ad creatives…");
  for (const b of BRIEFS) {
    const c = await createCreativeFromBrief(b);
    console.log(`  ✓ ${c.advertiser} — ${c.emotion_label} (${c.id})`);
  }
  await closePool();
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("seed failed:", e);
    process.exit(1);
  });
