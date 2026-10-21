import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// bootstrap-admin keeps its permission catalog in module-private constants, so
// this guards against drift from the seed script by comparing source text.
const root = process.cwd();
const route = readFileSync(join(root, 'src/app/api/superadmin/companies/[id]/bootstrap-admin/route.ts'), 'utf8');
const seed = readFileSync(join(root, 'scripts/seed-platform-permissions.mjs'), 'utf8');

const seedCodes = [...seed.matchAll(/code: "(platform\.[a-z.]+)"/g)].map((m) => m[1]);

describe('bootstrap-admin platform permissions', () => {
  it('seed script lists the platform codes', () => {
    expect(seedCodes.length).toBeGreaterThanOrEqual(10);
  });

  it.each(seedCodes)('defines %s in the starter catalog', (code) => {
    expect(route).toContain(`code: '${code}'`);
  });

  it('gives company-admin and hr-admin the platform catalog', () => {
    expect(route).toMatch(/ALL_PERMISSIONS: PermDef\[\] = \[[^\]]*PLATFORM_PERMISSIONS/);
    expect(route).toMatch(/HR_ADMIN_CODES = \[[^\]]*PLATFORM_PERMISSIONS/);
  });

  it('gives hr-viewer workflow view/act so the lifecycle pages load', () => {
    expect(route).toContain("'platform.workflow.view'");
    expect(route).toContain("'platform.workflow.act'");
  });
});
