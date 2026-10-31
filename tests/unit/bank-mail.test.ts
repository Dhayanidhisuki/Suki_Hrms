import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BODY,
  buildMailValues,
  findContact,
  parseEmailList,
  renderBodyHtml,
  renderSubject,
  renderText,
  splitParagraphs,
  summariseBanks,
  unknownPlaceholders,
  MISSING_BANK,
} from '@/lib/payroll/bank-mail';

const values = buildMailValues({
  companyName: 'Acme <Ltd>',
  bankName: 'HDFC Bank',
  run: { id: 7, month: 9, year: 2026 },
  count: 12,
  totalNet: 1245380,
  senderName: 'Priya',
});

describe('bank mail rendering', () => {
  it('fills placeholders, tolerating spaces and case', () => {
    expect(renderText('{{ BANK_NAME }} / {{pay_period}} / {{employee_count}}', values)).toBe('HDFC Bank / September 2026 / 12');
    expect(values.total_net_amount).toBe('Rs. 12,45,380.00');
  });

  it('leaves unknown placeholders visible and reports them', () => {
    expect(renderText('Hi {{nope}}', values)).toBe('Hi {{nope}}');
    expect(unknownPlaceholders('{{bank_name}} {{nope}} {{Typo}}')).toEqual(['nope', 'Typo']);
    expect(unknownPlaceholders(DEFAULT_BODY)).toEqual([]);
  });

  it('keeps the subject on one line', () => {
    expect(renderSubject('A\n{{bank_name}}\r\nB', values)).toBe('A HDFC Bank B');
  });

  it('escapes HTML in values and template text, and builds paragraphs', () => {
    const html = renderBodyHtml('Hello {{company_name}} <script>\n\nSecond\nline', values);
    expect(html).toContain('Acme &lt;Ltd&gt;');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html.match(/<p /g)).toHaveLength(2);
    expect(html).toContain('Second<br>line');
  });

  it('splits paragraphs on blank lines only', () => {
    expect(splitParagraphs('a\nb\n\n\nc')).toEqual([['a', 'b'], ['c']]);
  });
});

describe('parseEmailList', () => {
  it('accepts comma/semicolon/newline lists and de-duplicates', () => {
    const r = parseEmailList('a@x.com; B@y.co.in,\n a@X.com');
    expect(r).toEqual({ ok: true, emails: ['a@x.com', 'B@y.co.in'] });
  });

  it('rejects invalid addresses', () => {
    const r = parseEmailList('a@x.com, not-an-email');
    expect(r.ok).toBe(false);
  });

  it('enforces required and the 10 address cap', () => {
    expect(parseEmailList('', { required: true }).ok).toBe(false);
    expect(parseEmailList('  ').ok).toBe(true);
    const eleven = Array.from({ length: 11 }, (_, i) => `u${i}@x.com`).join(',');
    expect(parseEmailList(eleven).ok).toBe(false);
    expect(parseEmailList(eleven.split(',').slice(0, 10).join(',')).ok).toBe(true);
  });

  it('rejects non-string input', () => {
    expect(parseEmailList(42).ok).toBe(false);
  });
});

describe('bank summary helpers', () => {
  it('groups by bank, buckets missing banks, sorts by total', () => {
    const s = summariseBanks([
      { bank: 'SBI', net: 100.1 },
      { bank: ' HDFC ', net: 500 },
      { bank: null, net: 50 },
      { bank: 'SBI', net: 0.2 },
    ]);
    expect(s.map((b) => b.bank)).toEqual(['HDFC', 'SBI', MISSING_BANK]);
    expect(s[1]).toEqual({ bank: 'SBI', count: 2, totalNet: 100.3 });
  });

  it('matches contacts case-insensitively', () => {
    expect(findContact([{ bankName: 'hdfc bank ' }], 'HDFC Bank')).toBeTruthy();
    expect(findContact([{ bankName: 'SBI' }], 'HDFC Bank')).toBeUndefined();
  });
});

describe('bankKey', () => {
  it('treats spelling variants of one bank as the same bank', async () => {
    const { bankKey } = await import('@/lib/payroll/bank-mail');
    const k = ['IDFC', 'IDFC First Bank', 'IDFC FIRST', 'IDFC Bank'].map(bankKey);
    expect(new Set(k).size).toBe(1);
    expect(bankKey('Icici')).not.toBe(bankKey('IDFC'));
  });
});
