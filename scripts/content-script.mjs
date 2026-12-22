/**
 * Content scripts declared under `content_scripts[].js` are loaded as **classic**
 * scripts - the manifest has no `type` field for them - so a stray `import` or
 * `export` statement aborts parsing of the whole file and nothing runs.
 *
 * TypeScript nevertheless emits `export {};` into a compiled file whose imports
 * were all type-only (`isolatedModules` keeps the module semantics). That is
 * exactly the state of `src/content/post-button.ts`, so the build passes every
 * content script through this helper and refuses to ship one that still contains
 * module syntax.
 */

/** Remove the bare `export {};` marker TypeScript adds for type-only modules. */
export function toClassicScript(code) {
  return code.replace(/^[ \t]*export[ \t]*\{[ \t]*\};?[ \t]*$/gm, '');
}

/** True when the file still contains something a classic script cannot parse. */
export function moduleSyntaxLeft(code) {
  return /^[ \t]*(import|export)[ \t]/m.test(code);
}
