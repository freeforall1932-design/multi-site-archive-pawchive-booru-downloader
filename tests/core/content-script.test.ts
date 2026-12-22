/**
 * Content scripts are classic scripts.
 *
 * `manifest.json` has no `type` field for `content_scripts`, so Chrome loads those
 * files as classic scripts. TypeScript still emits `export {};` into a compiled
 * file whose imports were all type-only, and that single line aborted parsing of
 * the whole file - the post-page button never appeared on any site.
 *
 * The build strips the marker and refuses to ship a file that still contains
 * module syntax; these tests lock both halves of that contract.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { moduleSyntaxLeft, toClassicScript } from '../../scripts/content-script.mjs';

const root = process.cwd();

function parsesAsClassicScript(code: string): boolean {
  try {
    new vm.Script(code, { filename: 'content-script.js' });
    return true;
  } catch {
    return false;
  }
}

describe('toClassicScript', () => {
  it('removes the bare export marker TypeScript leaves behind', () => {
    const compiled = 'const HOST_ID = "x";\nvoid boot();\nexport {};\n';
    const classic = toClassicScript(compiled);
    expect(classic).not.toContain('export');
    expect(parsesAsClassicScript(compiled)).toBe(false); // the bug
    expect(parsesAsClassicScript(classic)).toBe(true); // the fix
  });

  it('leaves real code untouched', () => {
    const code = 'async function boot() { return 1; }\nvoid boot();\n';
    expect(toClassicScript(code)).toBe(code);
  });

  it('reports leftover module syntax so the build can fail', () => {
    expect(moduleSyntaxLeft('import { x } from "./y.js";')).toBe(true);
    expect(moduleSyntaxLeft('export const a = 1;')).toBe(true);
    expect(moduleSyntaxLeft('export {};')).toBe(true);
    expect(moduleSyntaxLeft('const a = 1;')).toBe(false);
  });
});

describe('the shipped manifest', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, 'src', 'manifest.json'), 'utf8')) as { content_scripts?: Array<{ js?: string[] }> };
  const declared = Array.isArray(manifest.content_scripts) ? manifest.content_scripts : [];
  const contentScripts = [...new Set(declared.flatMap((entry) => entry.js ?? []))];

  it('declares at least one content script', () => {
    expect(contentScripts.length).toBeGreaterThan(0);
  });

  it('has only type-only imports in the content-script source (so tsc adds the marker)', () => {
    for (const script of contentScripts) {
      const source = readFileSync(path.join(root, 'src', script.replace(/\.js$/, '.ts')), 'utf8');
      const imports = source.split('\n').filter((line) => line.trim().startsWith('import '));
      for (const line of imports) expect(line.trim().startsWith('import type ')).toBe(true);
    }
  });
});
