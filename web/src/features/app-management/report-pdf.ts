"use client";

/**
 * Any report's grid, on paper.
 *
 * One printer for all nine screens rather than nine layouts: a report that
 * prints differently from the one beside it makes a reader check which one
 * they are holding, and the whole point of the paper copy is that it can be
 * read without the app open.
 *
 * Columns are measured from the text that is actually in them, so a sheet of
 * `7h 46m` does not get the same width as a sheet of designations. What will
 * not fit is truncated with an ellipsis rather than wrapped — a day grid with
 * wrapping rows loses the one thing it has, which is that every row is a line.
 */

import dayjs from "dayjs";

type RGB = [number, number, number];
const INK: RGB = [23, 23, 28];
const MUTED: RGB = [106, 109, 120];
const HAIRLINE: RGB = [226, 226, 234];
const HEAD_BG: RGB = [242, 246, 252];
const ZEBRA: RGB = [250, 250, 252];

const MARGIN = 28;
const ROW_H = 16;
const HEAD_H = 20;

export type ReportPdfInput = {
  title: string;
  /** The window and filters, printed under the title. */
  subtitle?: string;
  teamName?: string;
  head: string[];
  body: (string | number)[][];
  /** Columns to right-align — the numeric ones. */
  numeric?: number[];
  /** Portrait for the narrow reports. Landscape otherwise. */
  portrait?: boolean;
};

/**
 * jsPDF's built-in Helvetica only covers WinAnsi, so anything outside it is
 * replaced rather than drawn as garbage. The rupee sign and the en dash are
 * the two that actually turn up in these reports.
 */
function safe(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/₹/g, "Rs ")
    .replace(/[‒-―−]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/[^\x00-\xff]/g, "");
}

/** Cuts a string to a width, with an ellipsis when it had to cut. */
function fit(
  doc: import("jspdf").jsPDF,
  text: string,
  width: number,
): string {
  if (doc.getTextWidth(text) <= width) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (doc.getTextWidth(`${text.slice(0, mid)}...`) <= width) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo)}...`;
}

/**
 * Column widths from the content.
 *
 * Measured at the size each column is actually printed in, then scaled to the
 * page. A column of empty cells still gets its heading's width, because a
 * narrow empty column reads as a mistake rather than as "nobody did this".
 */
function measure(
  doc: import("jspdf").jsPDF,
  head: string[],
  body: (string | number)[][],
  available: number,
): number[] {
  doc.setFontSize(8);
  const wanted = head.map((h, i) => {
    doc.setFont("helvetica", "bold");
    let w = doc.getTextWidth(safe(h));
    doc.setFont("helvetica", "normal");
    // A sample rather than the whole body: a thousand rows measured per
    // column is a visible pause, and the widest cell is almost never row 847.
    const step = Math.max(1, Math.floor(body.length / 120));
    for (let r = 0; r < body.length; r += step) {
      w = Math.max(w, doc.getTextWidth(safe(body[r][i])));
    }
    return Math.min(Math.max(w + 10, 28), 150);
  });
  const total = wanted.reduce((a, b) => a + b, 0);
  if (total <= available) {
    // Spread what is left over the widest columns, so the grid fills the page.
    const slack = (available - total) / wanted.length;
    return wanted.map((w) => w + slack);
  }
  const scale = available / total;
  return wanted.map((w) => Math.max(w * scale, 20));
}

/** Builds the document. Kept apart from the download so it can be inspected. */
export async function buildReportPdf(
  input: ReportPdfInput,
): Promise<import("jspdf").jsPDF> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({
    unit: "pt",
    format: "a4",
    orientation: input.portrait ? "portrait" : "landscape",
  });
  doc.setProperties({
    title: `${input.title}${input.subtitle ? ` — ${input.subtitle}` : ""}`,
    subject: input.title,
    creator: "Cubes",
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const contentW = pageW - MARGIN * 2;
  const widths = measure(doc, input.head, input.body, contentW);
  const numeric = new Set(input.numeric ?? []);

  let y = 0;

  const band = () => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...INK);
    doc.text(safe(input.title), MARGIN, MARGIN + 12);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    const line = [input.teamName, input.subtitle].filter(Boolean).map(safe);
    if (line.length) doc.text(line.join("  ·  "), MARGIN, MARGIN + 26);
    y = MARGIN + 38;
  };

  const headRow = () => {
    doc.setFillColor(...HEAD_BG);
    doc.rect(MARGIN, y, contentW, HEAD_H, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    let x = MARGIN;
    input.head.forEach((h, i) => {
      const text = fit(doc, safe(h), widths[i] - 8);
      if (numeric.has(i)) doc.text(text, x + widths[i] - 4, y + 13, { align: "right" });
      else doc.text(text, x + 4, y + 13);
      x += widths[i];
    });
    doc.setDrawColor(...HAIRLINE);
    doc.line(MARGIN, y + HEAD_H, MARGIN + contentW, y + HEAD_H);
    y += HEAD_H;
  };

  band();
  headRow();

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  input.body.forEach((row, r) => {
    if (y + ROW_H > pageH - MARGIN - 14) {
      doc.addPage();
      band();
      headRow();
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
    }
    if (r % 2 === 1) {
      doc.setFillColor(...ZEBRA);
      doc.rect(MARGIN, y, contentW, ROW_H, "F");
    }
    let x = MARGIN;
    row.forEach((cell, i) => {
      doc.setTextColor(...(i < 2 ? INK : MUTED));
      const text = fit(doc, safe(cell), widths[i] - 8);
      if (numeric.has(i)) doc.text(text, x + widths[i] - 4, y + 11, { align: "right" });
      else doc.text(text, x + 4, y + 11);
      x += widths[i];
    });
    doc.setDrawColor(...HAIRLINE);
    doc.line(MARGIN, y + ROW_H, MARGIN + contentW, y + ROW_H);
    y += ROW_H;
  });

  if (input.body.length === 0) {
    doc.setTextColor(...MUTED);
    doc.text("No rows for these filters.", MARGIN + 4, y + 14);
  }

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(
      `Generated ${dayjs().format("DD MMM YYYY, hh:mm A")}`,
      MARGIN,
      pageH - MARGIN + 8,
    );
    doc.text(`Page ${p} of ${pages}`, pageW - MARGIN, pageH - MARGIN + 8, {
      align: "right",
    });
  }

  return doc;
}

/** Builds the PDF and hands it to the browser. */
export async function downloadReportPdf(input: ReportPdfInput): Promise<void> {
  const doc = await buildReportPdf(input);
  const slug = input.title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  await doc.save(`${slug}-${dayjs().format("YYYY-MM-DD")}.pdf`, {
    returnPromise: true,
  });
}
