// LIVE check of the tax_locate read (where each parcel block sits on a
// scanned page). Opt in with TAX_LOCATE_LIVE=1 (spends API credits) and
// point TAX_LOCATE_DIR at a folder of PAGE IMAGES (.png or .jpg, one
// page each, drawn at lib/taxLocate.ts locateRenderSize). Writes
// <name>.located.json beside each image, for drawing the notes on the
// page and looking at them.
//   TAX_LOCATE_LIVE=1 TAX_LOCATE_DIR=C:/some/folder npx vitest run lib/taxLocate.live.test.ts
import { describe, expect, it } from "vitest";
import fs from "fs";
import path from "path";
import Anthropic from "@anthropic-ai/sdk";
import { imageSize, locatePage } from "@/app/api/extract/taxLocateCall";

const DIR = (process.env.TAX_LOCATE_DIR ?? "").trim();
const live = process.env.TAX_LOCATE_LIVE === "1";
const files = DIR && fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /\.(png|jpe?g)$/i.test(f)) : [];

// .env.local first, then a pulled Vercel env, as in taxFixtures.live.test.ts.
function loadEnv() {
  for (const name of [".env.local", ".env.vercel.local"]) {
    const p = path.join(process.cwd(), name);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const i = line.indexOf("=");
      if (i < 0 || line.startsWith("#")) continue;
      const k = line.slice(0, i).trim();
      if (!process.env[k]) process.env[k] = line.slice(i + 1).trim().replace(/^"|"$/g, "");
    }
  }
}

describe.skipIf(!live || files.length === 0)("tax locate (live)", () => {
  it("locates the parcel blocks on every page image", async () => {
    loadEnv();
    const client = new Anthropic();
    for (const f of files) {
      const bytes = fs.readFileSync(path.join(DIR, f));
      const size = imageSize(bytes);
      expect(size).not.toBeNull();
      const located = await locatePage(
        client,
        { bytes, mediaType: /\.png$/i.test(f) ? "image/png" : "image/jpeg", width: size!.width, height: size!.height },
        1
      );
      fs.writeFileSync(path.join(DIR, f.replace(/\.(png|jpe?g)$/i, ".located.json")), JSON.stringify(located, null, 2));
    }
  }, 900_000);
});
