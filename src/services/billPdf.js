import PDFDocument from 'pdfkit';
import { CLUB } from '../constants/club.js';

/**
 * The signed bill as a PDF (A4 tax invoice, laid out like the club's printed bill): club header,
 * bill details, the invoice's item lines (item_tran: what the KOTs ordered), charges and taxes,
 * the grand total, then the member's signature drawn on screen, with when it was signed.
 * Without a signature it is the bill the member is asked to sign (an empty signature space).
 *
 *   const pdf = await buildSignedBillPdf(bill, { signature: pngBuffer, signedAt: new Date() });
 *   const preview = await buildSignedBillPdf(bill);
 *
 * @param {object} bill  full bill from getBill (with items, kots, member, waiter)
 * @returns {Promise<Buffer>}
 */

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));
const money = (v) => num(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v) => String(Number(num(v).toFixed(3)));
const round2 = (n) => Math.round(n * 100) / 100;

const TZ = 'Asia/Kolkata';
const dateText = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
const dateTimeText = (d) =>
  d
    ? new Date(d).toLocaleString('en-IN', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
    : '';

const memberName = (m) =>
  m ? [m.prefix && `${m.prefix}.`, m.firstName, m.lastName].filter(Boolean).join(' ').replace(/\.\./g, '.') : '';

/**
 * SGST / CGST (items' GST + GST on Contri, half each), and other taxes by type and rate
 * ("VAT25" items -> { label: 'VAT @25%', amount }).
 */
function taxSplit(bill) {
  let sgst = 0;
  let cgst = 0;
  const others = new Map();
  for (const i of bill.items ?? []) {
    const type = String(i.taxtype ?? '').toUpperCase();
    if (type.startsWith('GST')) {
      sgst += num(i.sgstamt);
      cgst += num(i.cgstamt);
    } else if (num(i.taxamt)) {
      const name = type.replace(/[\d.]+$/, '') || 'TAX';
      const label = num(i.tax) ? `${name} @${num(i.tax)}%` : name;
      others.set(label, round2((others.get(label) ?? 0) + num(i.taxamt)));
    }
  }
  const contriHalf = round2(num(bill.contriGst) / 2);
  return {
    sgst: round2(sgst + contriHalf),
    cgst: round2(cgst + contriHalf),
    others: [...others].map(([label, amount]) => ({ label, amount })),
  };
}

/** "2.5%, 9%": the GST rates on the bill (each half of the item rate, and 9 % on Contri). */
function gstRates(bill) {
  const rates = new Set();
  for (const i of bill.items ?? []) {
    if (String(i.taxtype ?? '').toUpperCase().startsWith('GST') && num(i.tax)) rates.add(num(i.tax) / 2);
  }
  if (num(bill.contriGst)) rates.add(9);
  return [...rates].sort((a, b) => a - b).map((r) => `${r}%`).join(',');
}

export function buildSignedBillPdf(bill, { signature = null, signedAt = new Date() } = {}) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 36,
    info: {
      Title: `Invoice ${[bill.invS, bill.invNo].filter(Boolean).join(' / ')}${signature ? ' (signed)' : ''}`,
      Author: CLUB.name,
      Subject: 'Tax invoice signed by the member',
    },
  });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const L = doc.page.margins.left;
  const R = doc.page.width - doc.page.margins.right;
  const W = R - L;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const rule = (y, dash = true) => {
    doc.save().lineWidth(0.7);
    if (dash) doc.dash(3, { space: 2 });
    doc.moveTo(L, y).lineTo(R, y).stroke().undash().restore();
  };
  // A page after the first starts with which invoice it continues.
  const newPage = () => {
    doc.addPage();
    doc.font('Helvetica').fontSize(8.5).fillColor('#555');
    doc.text(`${CLUB.name} · Invoice ${[bill.invS, bill.invNo].filter(Boolean).join(' / ')} (continued)`, L, doc.page.margins.top, { width: W });
    doc.fillColor('#000');
    y = doc.y + 8;
  };

  /* ---------- header ---------- */
  const top = doc.y;
  doc.font('Helvetica').fontSize(8.5);
  doc.text(`FSSAI No.: ${CLUB.fssai}`, L, top);
  doc.text(`TIN No.: ${CLUB.tin}`);
  doc.text(`CIN : ${CLUB.cin}`);
  doc.text(`GSTIN: ${CLUB.gstin}`, R - 170, top, { width: 170 });
  doc.text(`PAN No.: ${CLUB.pan}`, R - 170, doc.y, { width: 170 });
  doc.text(`Phone: ${CLUB.phone}`, R - 170, doc.y, { width: 170 });

  const midX = L + 150;
  const midW = W - 320;
  doc.font('Helvetica-Bold').fontSize(10).text('TAX INVOICE', midX, top, { width: midW, align: 'center' });
  doc.fontSize(15).text(CLUB.name, midX, doc.y + 3, { width: midW, align: 'center' });
  doc.font('Helvetica').fontSize(8).text(CLUB.address, midX, doc.y + 1, { width: midW, align: 'center' });
  if (bill.invS) doc.font('Helvetica-Bold').fontSize(10).text(bill.invS, midX, doc.y + 2, { width: midW, align: 'center' });

  /* ---------- bill details ---------- */
  let y = Math.max(doc.y, top + 40) + 8;
  doc.font('Helvetica').fontSize(10);
  doc.text(`Table No.: ${bill.tableNo ?? '-'}`, L, y, { width: 120 });
  // Not saved yet (signed before saving): the No is given on saving and is on the saved PDF.
  doc.text(`BILL NO: ${bill.invNo ?? '(on saving)'}${bill.invS ? ` / ${bill.invS}` : ''}`, L + 125, y, { width: 170 });
  doc.text(`DATE: ${dateText(bill.billDateTime)}`, L + 300, y, { width: 110 });
  doc.text(`Cover: ${bill.cover ?? '-'}`, R - 100, y, { width: 100, align: 'right' });
  y = doc.y + 3;
  doc.fontSize(8.5).fillColor('#333');
  const member = bill.member ? `${memberName(bill.member)} (${bill.member.memberId ?? bill.memberId})` : 'Walk-in';
  doc.text(`Member: ${member}${bill.memType ? ` · ${bill.memType}` : ''}`, L, y, { width: W * 0.6 });
  const kotInfo = [
    (bill.kotNos ?? []).length && `KOT No: ${bill.kotNos.join(', ')}`,
    bill.waiter && `Waiter: ${[bill.waiter.waiterNo, bill.waiter.name].filter(Boolean).join(' · ')}`,
  ]
    .filter(Boolean)
    .join('   ');
  doc.text(kotInfo, L + W * 0.6, y, { width: W * 0.4, align: 'right' });
  doc.fillColor('#000');
  y = doc.y + 5;

  /* ---------- items ---------- */
  const cols = [
    { key: 'sno', title: 'Sno', w: 30, align: 'left' },
    { key: 'item', title: 'ITEM', w: W - 30 - 70 - 40 - 70 - 80, align: 'left' },
    { key: 'hsn', title: 'HSN code', w: 70, align: 'right' },
    { key: 'qty', title: 'QTY', w: 40, align: 'right' },
    { key: 'rate', title: 'RATE', w: 70, align: 'right' },
    { key: 'amt', title: 'AMT', w: 80, align: 'right' },
  ];
  const row = (cells, { bold = false, size = 9 } = {}) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    const h = Math.max(...cols.map((c) => doc.heightOfString(String(cells[c.key] ?? ''), { width: c.w - 6 })));
    if (y + h > bottom() - 10) {
      newPage();
    }
    let x = L;
    for (const c of cols) {
      doc.text(String(cells[c.key] ?? ''), x + 3, y, { width: c.w - 6, align: c.align });
      x += c.w;
    }
    y += h + 4;
  };

  rule(y);
  y += 4;
  row(Object.fromEntries(cols.map((c) => [c.key, c.title])), { bold: true, size: 8.5 });
  rule(y - 1);
  y += 3;
  (bill.items ?? []).forEach((i, n) =>
    row({
      sno: i.sno ?? n + 1,
      item: String(i.itemName ?? '').toUpperCase(),
      hsn: CLUB.hsnCode,
      qty: qty(i.qty),
      rate: money(i.rate),
      amt: money(num(i.amt) - num(i.discamt)),
    }),
  );

  /* ---------- totals ---------- */
  const amtX = L + W - 80;
  const labelW = 300;
  const labelX = amtX - labelW - 10;
  const total = (label, value, { bold = false, size = 9 } = {}) => {
    if (y + 16 > bottom()) {
      newPage();
    }
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    doc.text(label, labelX, y, { width: labelW, align: 'right' });
    doc.text(value, amtX, y, { width: 77, align: 'right' });
    y += size + 6;
  };
  doc.save().lineWidth(0.7).dash(3, { space: 2 }).moveTo(amtX, y).lineTo(R, y).stroke().undash().restore();
  y += 4;
  const net = round2(num(bill.grossTotal) - num(bill.lineDiscount));
  total('', money(net));
  if (num(bill.discount)) total('DISCOUNT', `- ${money(bill.discount)}`);
  const contriPer = (bill.items ?? []).map((i) => num(i.cis)).find(Boolean);
  if (num(bill.contri)) total(`CONTRIBUTION TO INCENTIVE SCHEME${contriPer ? ` @ ${contriPer}%` : ''}`, money(bill.contri));
  if (num(bill.packing)) total(`ECO FRIENDLY PACKING CHARGES${num(bill.packRate) ? ` @ ${num(bill.packRate)}%` : ''}`, money(bill.packing));
  const tax = taxSplit(bill);
  const rates = gstRates(bill);
  if (tax.sgst) total(`SGST${rates ? ` @${rates}` : ''}`, money(tax.sgst));
  if (tax.cgst) total(`CGST${rates ? ` @${rates}` : ''}`, money(tax.cgst));
  tax.others.forEach((o) => total(o.label, money(o.amount)));
  if (num(bill.roundOff)) total('Round Off', money(bill.roundOff));
  y += 2;
  rule(y);
  y += 5;
  total('Grand Total', money(bill.total), { bold: true, size: 11 });
  rule(y);
  y += 8;

  const payment = { CA: 'Cash', CR: 'Credit' }[bill.paymentMode] ?? bill.paymentMode;
  doc.font('Helvetica').fontSize(9).text(`Payment: ${payment ?? '-'}`, L, y);
  y = doc.y + 6;

  /* ---------- signature ---------- */
  const sigH = 70;
  if (y + sigH + 70 > bottom()) {
    newPage();
  }
  y += 10;
  // Not signed yet (the preview the member signs): the space stays empty.
  if (signature) doc.image(signature, L, y, { fit: [220, sigH], valign: 'bottom' });
  y += sigH + 4;
  doc.save().lineWidth(0.8).moveTo(L, y).lineTo(L + 220, y).stroke().restore();
  y += 4;
  doc.font('Helvetica-Bold').fontSize(10).text(memberName(bill.member).toUpperCase() || 'GUEST', L, y);
  doc.font('Helvetica').fontSize(8.5).fillColor('#333').text("Member's signature", L, doc.y + 1);
  if (signature) doc.text(`Signed on ${dateTimeText(signedAt)}`, L, doc.y + 1);
  doc.fillColor('#000');

  doc.font('Helvetica').fontSize(9).text(CLUB.footer, L, doc.y + 14, { width: W });

  doc.end();
  return done;
}
