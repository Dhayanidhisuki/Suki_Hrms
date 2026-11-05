/**
 * Builds the four Recruitment letter templates on the SUKI letterhead. The PDFs carry
 * {{placeholders}}, so Admin > Document Templates fills them like any other upload.
 *
 *   node scripts/build-recruitment-letter-templates.mjs "<path to SUKI logo.svg>"
 *
 * Writes to sample-templates/recruitment-letters/. Touches no database.
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const logoPath = process.argv[2];
if (!logoPath) {
  console.error('Usage: node scripts/build-recruitment-letter-templates.mjs "<path to SUKI logo.svg>"');
  process.exit(1);
}

const OUT = path.join(process.cwd(), 'sample-templates', 'recruitment-letters');
const NAVY = rgb(0.03, 0.1, 0.33);
const BLUE = rgb(0.11, 0.57, 1);
const INK = rgb(0.12, 0.14, 0.2);
const MUTED = rgb(0.38, 0.42, 0.5);
const LINE = rgb(0.84, 0.87, 0.92);
const BAND = rgb(0.95, 0.97, 1);

const COMPANY = 'Suki Software Solutions Pvt Ltd';
const ADDRESS_1 = 'Plot A, No. 9, Prasanth Colony 3rd Street, Thirumalai Nagar,';
const ADDRESS_2 = 'Sembakkam, Tambaram, Chennai, Tamil Nadu 600073, India.';
const CONTACT = '+91 73050 02991 | info@sukisoft.com';
const WEBSITE = 'www.sukisoft.com';
const CIN = 'U72400TN2010PTC078545';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const LEFT = 56;
const RIGHT = PAGE_W - 56;

const LETTERS = [
  {
    file: 'offer-letter.pdf',
    title: 'OFFER LETTER',
    person: 'Candidate Name',
    greeting: 'We are pleased to offer you employment with Suki Software Solutions Pvt Ltd on the terms below.',
    rows: [
      ['Position', '{{Designation}}'],
      ['Department', '{{Department}}'],
      ['Employment Type', '{{Employment Type}}'],
      ['Date of Joining', '{{Joining Date}}'],
      ['Annual CTC', '{{CTC}}'],
      ['Probation', '{{Probation}}'],
      ['Reporting Manager', '{{Reporting Manager}}'],
      ['Place of Work', '{{Work Location}}'],
      ['Offer Valid Until', '{{Offer Valid Until}}'],
    ],
    paragraphs: [
      'This offer is subject to the verification of your documents and references. Your employment will be governed by the company\'s policies and standing orders as in force from time to time.',
      'Please sign and return a copy of this letter on or before the date above to confirm your acceptance.',
    ],
    accept: true,
  },
  {
    file: 'joining-letter.pdf',
    title: 'APPOINTMENT ORDER',
    person: 'Employee Name',
    greeting: 'Further to your acceptance of our offer, you are hereby appointed on the terms below.',
    rows: [
      ['Designation', '{{Designation}}'],
      ['Department', '{{Department}}'],
      ['Employment Type', '{{Employment Type}}'],
      ['Effective From', '{{Effective Date}}'],
      ['Annual CTC', '{{CTC}}'],
      ['Probation', '{{Probation}}'],
      ['Reporting Manager', '{{Reporting Manager}}'],
      ['Place of Work', '{{Work Location}}'],
    ],
    paragraphs: [
      'All other terms of your employment are as per the company\'s standing orders and HR policy as in force from time to time. Please keep the company informed of any change in your personal details.',
      'Please sign and return a copy of this order as your acceptance. We wish you a long and rewarding career with us.',
    ],
    accept: true,
  },
  {
    file: 'internship-acceptance.pdf',
    title: 'INTERNSHIP ACCEPTANCE LETTER',
    person: 'Candidate Name',
    greeting: 'We are pleased to accept your application for an internship with Suki Software Solutions Pvt Ltd.',
    rows: [
      ['Department', '{{Department}}'],
      ['Internship Period', '{{Internship Period}}'],
    ],
    paragraphs: [
      'During the internship you will follow the company\'s rules and keep its information confidential. This internship does not by itself create any right to employment.',
      'Please report to the HR department on your first day with a copy of this letter.',
    ],
    accept: false,
  },
  {
    file: 'internship-completion.pdf',
    title: 'INTERNSHIP COMPLETION CERTIFICATE',
    person: 'Candidate Name',
    greeting: 'This is to certify that the person named above has successfully completed an internship with Suki Software Solutions Pvt Ltd.',
    rows: [
      ['Department', '{{Department}}'],
      ['Internship Period', '{{Internship Period}}'],
    ],
    paragraphs: ['We wish them every success in their future career.'],
    accept: false,
  },
];

function wrap(text, font, size, width) {
  const lines = [];
  let cur = '';
  for (const word of text.split(' ')) {
    const next = cur ? `${cur} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && cur) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

async function build(letter, logoPng) {
  const doc = await PDFDocument.create();
  doc.setTitle(`${letter.title} template`);
  doc.setAuthor(COMPANY);
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const text = (s, x, y, size = 10, font = regular, color = INK) => page.drawText(s, { x, y, size, font, color });
  const rightText = (s, y, size = 8.5, font = regular, color = MUTED) => text(s, RIGHT - font.widthOfTextAtSize(s, size), y, size, font, color);

  // Letterhead
  const logo = await doc.embedPng(logoPng);
  const logoH = 44;
  page.drawImage(logo, { x: LEFT, y: PAGE_H - 40 - logoH, width: (logo.width / logo.height) * logoH, height: logoH });
  rightText(COMPANY, PAGE_H - 48, 10, bold, NAVY);
  rightText(ADDRESS_1, PAGE_H - 61);
  rightText(ADDRESS_2, PAGE_H - 72);
  rightText(CONTACT, PAGE_H - 83);
  page.drawRectangle({ x: LEFT, y: PAGE_H - 96, width: RIGHT - LEFT, height: 2, color: BLUE });

  // Title
  const titleSize = 14;
  text(letter.title, (PAGE_W - bold.widthOfTextAtSize(letter.title, titleSize)) / 2, PAGE_H - 126, titleSize, bold, NAVY);

  // Reference and date
  let y = PAGE_H - 156;
  text('Ref: {{Reference No}}', LEFT, y, 10);
  text('Date: {{Date}}', 400, y, 10);

  // Addressee
  y -= 30;
  text('To,', LEFT, y, 10);
  y -= 15;
  text(`{{${letter.person}}}`, LEFT, y, 11, bold);

  // Opening
  y -= 26;
  for (const line of wrap(letter.greeting, regular, 10.5, RIGHT - LEFT)) {
    text(line, LEFT, y, 10.5);
    y -= 15;
  }

  // Terms
  y -= 8;
  const rowH = 23;
  letter.rows.forEach(([label, value], i) => {
    const top = y - i * rowH;
    if (i % 2 === 0) page.drawRectangle({ x: LEFT, y: top - 7, width: RIGHT - LEFT, height: rowH, color: BAND });
    text(label, LEFT + 10, top, 10, bold, NAVY);
    text(value, LEFT + 170, top, 10);
  });
  const tableBottom = y - letter.rows.length * rowH + rowH - 7;
  page.drawRectangle({ x: LEFT, y: tableBottom, width: RIGHT - LEFT, height: y + rowH - 7 - tableBottom, borderColor: LINE, borderWidth: 0.75 });
  y = tableBottom - 24;

  // Closing paragraphs
  for (const para of letter.paragraphs) {
    for (const line of wrap(para, regular, 10.5, RIGHT - LEFT)) {
      text(line, LEFT, y, 10.5);
      y -= 15;
    }
    y -= 7;
  }

  // Signatures
  y -= 8;
  text(`For ${COMPANY}`, LEFT, y, 10, bold);
  y -= 46;
  page.drawLine({ start: { x: LEFT, y: y + 12 }, end: { x: LEFT + 170, y: y + 12 }, thickness: 0.75, color: MUTED });
  text('Authorised Signatory', LEFT, y, 10);
  if (letter.accept) {
    page.drawLine({ start: { x: RIGHT - 170, y: y + 12 }, end: { x: RIGHT, y: y + 12 }, thickness: 0.75, color: MUTED });
    text('Accepted by (signature and date)', RIGHT - 170, y, 10);
  }

  // Footer
  page.drawRectangle({ x: LEFT, y: 50, width: RIGHT - LEFT, height: 0.75, color: LINE });
  const foot1 = `Registered Office: ${ADDRESS_1} ${ADDRESS_2}`;
  const foot2 = `CIN: ${CIN} | ${WEBSITE}`;
  text(foot1, (PAGE_W - regular.widthOfTextAtSize(foot1, 7.5)) / 2, 38, 7.5, regular, MUTED);
  text(foot2, (PAGE_W - regular.widthOfTextAtSize(foot2, 7.5)) / 2, 27, 7.5, regular, MUTED);

  if (y < 70) throw new Error(`${letter.file}: the content runs into the footer`);
  return doc.save();
}

const logoPng = await sharp(await readFile(logoPath), { density: 300 })
  .flatten({ background: '#ffffff' })
  .trim({ threshold: 4 })
  .resize({ width: 900 })
  .png()
  .toBuffer();

await mkdir(OUT, { recursive: true });
await writeFile(path.join(OUT, 'suki-logo.png'), logoPng);
for (const letter of LETTERS) {
  await writeFile(path.join(OUT, letter.file), await build(letter, logoPng));
  console.log('built', letter.file);
}
