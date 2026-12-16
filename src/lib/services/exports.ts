import ExcelJS from "exceljs";
import Papa from "papaparse";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { formatDateIN } from "@/lib/date";

function formatPdfINR(paise: number): string {
  const rupees = (paise / 100).toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `INR ${rupees}`;
}

export function escapeCsvCell(
  cell: string | number | boolean | null | undefined
): string {
  if (cell == null) return "";
  const str = String(cell);
  if (str.length === 0) return "";
  const trimmedLeading = str.replace(/^[\s\u0000]+/, "");
  if (
    /^[=+\-@\t\r]/.test(str) ||
    (trimmedLeading.length > 0 && /^[=+\-@]/.test(trimmedLeading))
  ) {
    return `'${str}`;
  }
  return str;
}

export function generateCsvString(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  return Papa.unparse({
    fields: headers.map((h) => escapeCsvCell(h)),
    data: rows.map((r) => r.map((cell) => escapeCsvCell(cell))),
  });
}

export async function generateExcelBuffer(
  sheetName: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31));
  sheet.addRow(headers.map((h) => escapeCsvCell(h)));
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  for (const row of rows) {
    sheet.addRow(
      row.map((cell) => {
        if (cell == null) return "";
        if (typeof cell === "string") return escapeCsvCell(cell);
        return cell;
      })
    );
  }
  sheet.columns.forEach((col) => {
    col.width = 20;
  });
  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function generateInvoicePdfBuffer(input: {
  orgName: string;
  propertyName: string;
  invoiceNumber: string;
  cycleKey: string;
  residentName: string;
  bedCode: string;
  issuedAt: Date;
  dueDate: Date;
  status: string;
  totalPaise: number;
  paidPaise: number;
  lines: Array<{ category: string; description: string; amountPaise: number }>;
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]); // A4
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let y = 785;
  page.drawText(input.orgName, { x: 48, y, size: 16, font: bold, color: rgb(0.11, 0.25, 0.55) });
  y -= 18;
  page.drawText(`Property: ${input.propertyName}`, { x: 48, y, size: 10, font });
  y -= 28;

  page.drawText(`TAX / RENT INVOICE: ${input.invoiceNumber}`, {
    x: 48,
    y,
    size: 13,
    font: bold,
  });
  y -= 20;

  const meta = [
    `Resident: ${input.residentName}   |   Bed: ${input.bedCode}`,
    `Cycle: ${input.cycleKey}   |   Status: ${input.status}`,
    `Issued: ${formatDateIN(input.issuedAt)}   |   Due: ${formatDateIN(input.dueDate)}`,
  ];
  for (const line of meta) {
    page.drawText(line, { x: 48, y, size: 10, font });
    y -= 16;
  }

  y -= 12;
  page.drawLine({
    start: { x: 48, y },
    end: { x: 547, y },
    thickness: 1,
    color: rgb(0.8, 0.84, 0.9),
  });
  y -= 18;

  page.drawText("Description", { x: 48, y, size: 10, font: bold });
  page.drawText("Amount", { x: 440, y, size: 10, font: bold });
  y -= 16;

  for (const item of input.lines) {
    page.drawText(`[${item.category}] ${item.description}`.slice(0, 68), {
      x: 48,
      y,
      size: 10,
      font,
    });
    page.drawText(formatPdfINR(item.amountPaise), {
      x: 440,
      y,
      size: 10,
      font,
    });
    y -= 16;
  }

  y -= 10;
  page.drawLine({
    start: { x: 48, y },
    end: { x: 547, y },
    thickness: 1,
    color: rgb(0.8, 0.84, 0.9),
  });
  y -= 20;

  page.drawText(`Total Billed: ${formatPdfINR(input.totalPaise)}`, {
    x: 340,
    y,
    size: 11,
    font: bold,
  });
  y -= 16;
  page.drawText(`Paid to Date: ${formatPdfINR(input.paidPaise)}`, {
    x: 340,
    y,
    size: 10,
    font,
  });
  y -= 16;
  page.drawText(
    `Balance Due: ${formatPdfINR(Math.max(0, input.totalPaise - input.paidPaise))}`,
    {
      x: 340,
      y,
      size: 11,
      font: bold,
      color: rgb(0.75, 0.12, 0.12),
    }
  );

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export async function generateReceiptPdfBuffer(input: {
  orgName: string;
  propertyName: string;
  receiptNumber: string;
  residentName: string;
  method: string;
  category: string;
  status: string;
  amountPaise: number;
  reference: string;
  paidAt: Date;
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 500]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let y = 445;
  page.drawText(`${input.orgName} — PAYMENT RECEIPT`, {
    x: 48,
    y,
    size: 15,
    font: bold,
    color: rgb(0.08, 0.35, 0.25),
  });
  y -= 22;

  const lines = [
    `Receipt Number: ${input.receiptNumber}`,
    `Property: ${input.propertyName}`,
    `Resident: ${input.residentName}`,
    `Category: ${input.category}`,
    `Method: ${input.method}   |   Status: ${input.status}`,
    `Reference / UTR: ${input.reference}`,
    `Date: ${formatDateIN(input.paidAt)}`,
    `Amount Received: ${formatPdfINR(input.amountPaise)}`,
  ];

  for (const line of lines) {
    page.drawText(line, { x: 48, y, size: 11, font: line.startsWith("Amount") ? bold : font });
    y -= 22;
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}

export async function generateReportSummaryPdfBuffer(input: {
  title: string;
  subtitle: string;
  rows: Array<{ label: string; value: string }>;
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let y = 785;
  page.drawText(input.title, { x: 48, y, size: 16, font: bold });
  y -= 18;
  page.drawText(input.subtitle, { x: 48, y, size: 10, font });
  y -= 28;

  for (const row of input.rows) {
    page.drawText(row.label, { x: 48, y, size: 11, font });
    page.drawText(row.value, { x: 360, y, size: 11, font: bold });
    y -= 20;
  }

  const bytes = await pdfDoc.save();
  return Buffer.from(bytes);
}
