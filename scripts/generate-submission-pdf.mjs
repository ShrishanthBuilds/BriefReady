import fs from "node:fs";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb } from "pdf-lib";

async function main() {
  const md = fs.readFileSync("HACKATHON_SUBMISSION.md", "utf8");
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);

  const regular = await doc.embedFont(
    fs.readFileSync(
      path.resolve("node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf")
    )
  );
  const bold = await doc.embedFont(
    fs.readFileSync(
      path.resolve("node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf")
    )
  );

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  const bottom = 52;

  let page = doc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensure = (h) => {
    if (y - h < bottom) {
      page = doc.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  const wrap = (text, font, size) => {
    const out = [];
    for (const word of text.split(/\s+/)) {
      if (!word) continue;
      const last = out[out.length - 1];
      const cand = last ? `${last} ${word}` : word;
      if (last && font.widthOfTextAtSize(cand, size) <= maxWidth) {
        out[out.length - 1] = cand;
      } else {
        out.push(word);
      }
    }
    return out.length ? out : [""];
  };

  for (const rawLine of md.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      y -= 8;
      continue;
    }
    if (line.startsWith("# ")) {
      ensure(28);
      for (const l of wrap(line.slice(2).replace(/\*\*/g, ""), bold, 16)) {
        page.drawText(l, {
          x: margin,
          y,
          size: 16,
          font: bold,
          color: rgb(0.1, 0.1, 0.1),
        });
        y -= 22;
      }
    } else if (line.startsWith("## ")) {
      y -= 6;
      ensure(22);
      for (const l of wrap(line.slice(3).replace(/\*\*/g, ""), bold, 13)) {
        page.drawText(l, {
          x: margin,
          y,
          size: 13,
          font: bold,
          color: rgb(0.12, 0.12, 0.12),
        });
        y -= 18;
      }
    } else if (line.startsWith("### ")) {
      y -= 4;
      ensure(18);
      for (const l of wrap(line.slice(4).replace(/\*\*/g, ""), bold, 11)) {
        page.drawText(l, {
          x: margin,
          y,
          size: 11,
          font: bold,
          color: rgb(0.15, 0.15, 0.15),
        });
        y -= 15;
      }
    } else if (line.startsWith("---")) {
      y -= 6;
    } else {
      const clean = line.replace(/\*\*/g, "").replace(/`/g, "");
      for (const l of wrap(clean, regular, 9.5)) {
        ensure(14);
        page.drawText(l, {
          x: margin,
          y,
          size: 9.5,
          font: regular,
          color: rgb(0.2, 0.2, 0.2),
        });
        y -= 13.5;
      }
    }
  }

  const pages = doc.getPages();
  pages.forEach((p, idx) => {
    p.drawText(
      `BriefReady Hackathon Submission — Page ${idx + 1} of ${pages.length}`,
      {
        x: margin,
        y: 26,
        size: 8.5,
        font: regular,
        color: rgb(0.45, 0.45, 0.45),
      }
    );
  });

  const bytes = await doc.save();
  fs.writeFileSync("HACKATHON_SUBMISSION.pdf", bytes);
  console.log(
    `Generated HACKATHON_SUBMISSION.pdf (${bytes.byteLength} bytes, ${pages.length} pages)`
  );
}

main();
