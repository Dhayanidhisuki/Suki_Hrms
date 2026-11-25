/**
 * Generates src/lib/pageAccess/apiWrites.generated.ts: for every page in
 * src/app, the API paths its own code WRITES to (POST/PUT/PATCH/DELETE).
 * The proxy uses it to refuse a write when every page that makes that write
 * is set to "View" or "No access" for the caller's role (Admin > Roles).
 *
 * Run after adding a page or a new write call:
 *   node scripts/gen-page-api-writes.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)('typescript');
const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src');
const OUT = path.join(SRC, 'lib/pageAccess/apiWrites.generated.ts');
const HOLE = '\u0000';

const walk = (d, out = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

const resolveImport = (from, spec) => {
  const base = spec.startsWith('@/') ? path.join(SRC, spec.slice(2)) : spec.startsWith('.') ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
  }
  return null;
};

/** Shell / shared code that every page pulls in: its calls belong to no page. */
const SKIP = [/[\\/]components[\\/](ui|layout)[\\/]/, /[\\/]src[\\/]lib[\\/]/, /[\\/]src[\\/]app[\\/]api[\\/]/];
const VERB = /^['"](POST|PUT|PATCH|DELETE)['"]$/;

/** `/api/x/${id}/y?z` becomes `/api/x/:/y`; null when the text isn't an API path. */
const normalise = (text) => {
  // A path whose API name itself is computed says nothing about what is written.
  if (!text.startsWith('/api/') || text.startsWith(`/api/${HOLE}`)) return null;
  const p = text.split('?')[0].replace(/\/+$/, '');
  return p.split('/').map((s) => (s.includes(HOLE) ? (s === HOLE ? ':' : s.replace(new RegExp(`${HOLE}+$`), '') || ':') : s)).join('/');
};

const cache = new Map();
function scan(file) {
  if (cache.has(file)) return cache.get(file);
  const r = { imports: [], writes: new Set() };
  cache.set(file, r);
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const consts = new Map();
  /** Every path an expression may evaluate to. */
  const paths = (n, depth = 0) => {
    if (!n || depth > 6) return [];
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return [n.text];
    if (ts.isTemplateExpression(n)) {
      let heads = [n.head.text];
      for (const s of n.templateSpans) {
        const inner = heads[0] === '' ? paths(s.expression, depth + 1).filter((x) => x.startsWith('/api/')) : [];
        heads = (inner.length ? inner : heads.map((h) => h + HOLE)).map((h) => h + s.literal.text);
      }
      return heads;
    }
    if (ts.isConditionalExpression(n)) return [...paths(n.whenTrue, depth + 1), ...paths(n.whenFalse, depth + 1)];
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken) return paths(n.left, depth + 1).map((l) => l + HOLE);
    if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n)) return paths(n.expression, depth + 1);
    if (ts.isIdentifier(n) && consts.has(n.text)) return consts.get(n.text).flatMap((x) => paths(x, depth + 1));
    return [];
  };
  const collect = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) consts.set(n.name.text, [...(consts.get(n.name.text) ?? []), n.initializer]);
    ts.forEachChild(n, collect);
  };
  collect(sf);
  const add = (n) => {
    for (const t of paths(n)) {
      const p = normalise(t);
      if (p) r.writes.add(p);
    }
  };
  const visit = (n) => {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && !(n.importClause && n.importClause.isTypeOnly)) r.imports.push(n.moduleSpecifier.text);
    if (ts.isCallExpression(n)) {
      if (n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) r.imports.push(n.arguments[0].text);
      const callee = n.expression.getText(sf);
      const [url, opts] = n.arguments;
      if (/fetch$/i.test(callee)) {
        // A GET has no options or no `method`; a method held in a variable counts as a write.
        const t = opts ? opts.getText(sf) : '';
        const literal = opts && ts.isObjectLiteralExpression(opts);
        if ((literal && /\bmethod\b/.test(t) && !/method:\s*['"](GET|HEAD)['"]/.test(t)) || (opts && !literal)) add(url);
      } else if (n.arguments.some((a) => VERB.test(a.getText(sf))) || /^(post|put|patch|del|delete|save|submit|mutate|send|upload|act|call|run)/i.test(callee)) {
        // helpers: send('/api/x', 'POST'), postJson('/api/x', body) ...
        n.arguments.forEach(add);
      }
    }
    // Config-driven pages: <MasterPage apiPath="/api/masters/x" /> or { apiPath: '/api/masters/x' }
    if (ts.isJsxAttribute(n) && /(api|url|endpoint|path)/i.test(n.name.getText(sf)) && n.initializer) add(ts.isJsxExpression(n.initializer) ? n.initializer.expression : n.initializer);
    if (ts.isPropertyAssignment(n) && /(api|url|endpoint|path)/i.test(n.name.getText(sf))) add(n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return r;
}

const closure = (entry, skip = SKIP) => {
  const seen = new Set();
  const out = new Set();
  const go = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    const s = scan(f);
    s.writes.forEach((w) => out.add(w));
    for (const spec of s.imports) {
      const t = resolveImport(f, spec);
      if (t && /\.tsx?$/.test(t) && !skip.some((re) => re.test(t))) go(t);
    }
  };
  go(entry);
  return out;
};

export function generate() {
  const pages = walk(path.join(SRC, 'app')).filter((f) => /[\\/]page\.tsx$/.test(f) && !/[\\/]app[\\/]api[\\/]/.test(f));
  const map = new Map();
  for (const f of pages) {
    const segs = path.relative(path.join(SRC, 'app'), path.dirname(f)).split(path.sep).filter((s) => s && !/^\(.*\)$/.test(s));
    const route = `/${segs.map((s) => (s.startsWith('[') ? ':' : s)).join('/')}`;
    for (const w of closure(f)) {
      if (!map.has(w)) map.set(w, new Set());
      map.get(w).add(route);
    }
  }
  // The shell around every page (top bar, chat, popups): its writes are never refused per page.
  const shell = [path.join(SRC, 'app/layout.tsx'), path.join(SRC, 'components/layout/AppShell.tsx')].filter((f) => fs.existsSync(f));
  for (const f of shell) {
    for (const w of closure(f, [/[\\/]src[\\/]app[\\/]api[\\/]/])) {
      if (!map.has(w)) map.set(w, new Set());
      map.get(w).add('*');
    }
  }
  const q = (s) => `'${s.replace(/'/g, "\\'")}'`;
  const body = [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `  ${q(k)}: [${[...v].sort().map(q).join(', ')}],`)
    .join('\n');
  return `/**\n * GENERATED by scripts/gen-page-api-writes.mjs. Do not edit by hand.\n * API path written (":" = any one segment) -> pages whose code writes it ("*" = the shell).\n */\nexport const API_WRITES: Record<string, string[]> = {\n${body}\n};\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, generate());
  console.log('written', path.relative(ROOT, OUT));
}
