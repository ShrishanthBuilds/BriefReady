import fs from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";
import { BRIEF_SECTION_LABELS, type BriefSections } from "./brief-types";

export interface BriefPdfInput {
  projectTitle: string;
  projectStatus: string;
  versionNumber: number;
  createdAt: Date;
  confirmedAt?: Date | null;
  sections: BriefSections;
  deliverables: Array<{
    name: string;
    description: string;
    status: string;
    isCompleted: boolean;
  }>;
  decisions: Array<{
    requirementStableKey: string;
    decision: string;
    reason?: string | null;
    resolutionStatus?: string | null;
  }>;
}

function loadDejaVuFont(fileName: string): Uint8Array {
  const fontPath = path.resolve(
    process.cwd(),
    "node_modules",
    "dejavu-fonts-ttf",
    "ttf",
    fileName
  );
  return fs.readFileSync(fontPath);
}

function wrapText(
  text: string,
  maxWidth: number,
  font: { widthOfTextAtSize: (t: string, s: number) => number },
  fontSize: number
): string[] {
  const lines: string[] = [];
  const paragraphs = text.split(/\r?\n/);

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push("");
      continue;
    }
    const words = para.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function generateBriefPdf(input: BriefPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);

  const regularFont = await doc.embedFont(loadDejaVuFont("DejaVuSans.ttf"));
  const boldFont = await doc.embedFont(loadDejaVuFont("DejaVuSans-Bold.ttf"));

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;
  const bottomMargin = 54;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < bottomMargin) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  // Title header
  page.drawText(input.projectTitle || "Project Brief", {
    x: margin,
    y,
    size: 18,
    font: boldFont,
    color: rgb(0.11, 0.11, 0.1),
  });
  y -= 22;

  const metaLine = `Brief Version v${input.versionNumber} | Status: ${input.projectStatus} | Generated: ${input.createdAt.toISOString().slice(0, 10)}${
    input.confirmedAt ? ` | Confirmed: ${input.confirmedAt.toISOString().slice(0, 10)}` : ""
  }`;
  page.drawText(metaLine, {
    x: margin,
    y,
    size: 9,
    font: regularFont,
    color: rgb(0.38, 0.38, 0.36),
  });
  y -= 24;

  // Sections
  for (const { key, label } of BRIEF_SECTION_LABELS) {
    const rawVal = (input.sections[key] ?? "").trim();
    if (!rawVal) continue;

    ensureSpace(34);
    page.drawText(label, {
      x: margin,
      y,
      size: 12,
      font: boldFont,
      color: rgb(0.12, 0.12, 0.12),
    });
    y -= 16;

    const lines = wrapText(rawVal, contentWidth, regularFont, 10);
    for (const line of lines) {
      ensureSpace(15);
      if (line) {
        page.drawText(line, {
          x: margin,
          y,
          size: 10,
          font: regularFont,
          color: rgb(0.2, 0.2, 0.18),
        });
      }
      y -= 14;
    }
    y -= 8;
  }

  // Deliverables checklist
  if (input.deliverables.length > 0) {
    ensureSpace(34);
    page.drawText("Deliverables Checklist", {
      x: margin,
      y,
      size: 12,
      font: boldFont,
      color: rgb(0.12, 0.12, 0.12),
    });
    y -= 16;

    for (const d of input.deliverables) {
      const rowText = `[${d.isCompleted ? "x" : " "}] ${d.name} (${d.status}) — ${d.description}`;
      const lines = wrapText(rowText, contentWidth, regularFont, 10);
      for (const line of lines) {
        ensureSpace(15);
        page.drawText(line, {
          x: margin,
          y,
          size: 10,
          font: regularFont,
          color: rgb(0.2, 0.2, 0.18),
        });
        y -= 14;
      }
    }
    y -= 8;
  }

  // Page numbers
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    pages[i].drawText(`BriefReady — Page ${i + 1} of ${pages.length}`, {
      x: margin,
      y: 28,
      size: 8.5,
      font: regularFont,
      color: rgb(0.45, 0.45, 0.43),
    });
  }

  return doc.save();
}
