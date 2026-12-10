import Anthropic from "@anthropic-ai/sdk";
import { parseLocatedPage, type LocatedPage } from "@/lib/taxLocate";
import { TAX_LOCATE_PROMPT, TAX_LOCATE_SCHEMA } from "./taxTools";

// The tax_locate read: one page image in, the parcel blocks on it and
// where a note fits beside each out (lib/taxLocate.ts). Shared by
// /api/extract and the live check in lib/taxLocate.live.test.ts.
//
// Pixel positions are the whole job here, so this read uses the current
// Opus model (the high-resolution image tier, about 200 dots per inch on
// a letter page) where the statement readers use Sonnet. The reply is
// held to a schema with structured output. If the model declines a page,
// the request falls back to another model on the server
// (fallbacks "default"); a page that still comes back refused is
// reported as not read.

export const LOCATE_MODEL = "claude-opus-5-5";

export class LocateRefusedError extends Error {
  constructor() {
    super("The reader declined this page.");
  }
}

export class LocateTruncatedError extends Error {
  constructor() {
    super("The reply was cut off before the page was fully read.");
  }
}

export type LocateMediaType = "image/jpeg" | "image/png" | "image/webp";

export async function locatePage(
  client: Anthropic,
  image: { bytes: Buffer; mediaType: LocateMediaType; width: number; height: number },
  page: number
): Promise<LocatedPage> {
  const response = await client.beta.messages.create({
    model: LOCATE_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: TAX_LOCATE_SCHEMA } },
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.bytes.toString("base64") } },
          { type: "text", text: TAX_LOCATE_PROMPT(image.width, image.height) },
        ],
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new LocateRefusedError();
  if (response.stop_reason === "max_tokens") throw new LocateTruncatedError();
  const text = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")?.text ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The page reply was not readable.");
  }
  return parseLocatedPage(parsed, page, image.width, image.height);
}

// Width and height of a PNG or JPEG from its bytes, so the server can
// tell the model the size of the image it was handed without trusting a
// number sent beside it. Null when the bytes are neither.
export function imageSize(bytes: Buffer): { width: number; height: number } | null {
  // PNG: 8-byte signature, then the IHDR chunk (width and height at 16).
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes.toString("latin1", 1, 4) === "PNG") {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  // JPEG: walk the segments to the first start-of-frame marker.
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      if (marker === 0xff) {
        i++;
        continue;
      }
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) return { width: bytes.readUInt16BE(i + 7), height: bytes.readUInt16BE(i + 5) };
      // Markers with no length field.
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      i += 2 + bytes.readUInt16BE(i + 2);
    }
  }
  return null;
}
