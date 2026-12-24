/**
 * Drops the views `drizzle-kit pull` writes into the schema (`pgView(…)`, or
 * `<schema>.view(…)` for one outside `public`), and `pgView` from its import.
 * A view in the database is only ever a compatibility view a rename puts
 * beside a table for the length of its transition (ADR 0029, ADR 0036), and
 * the services query the tables, so the generated schema lists tables only.
 */

const DECLARATION_START = /\n(?=export const )/u;
const VIEW_DECLARATION = /^export const \w+ = (?:pgView|\w+\.view)\(/u;

const PG_VIEW_IMPORT = [
  /^import \{\s*pgView\s*\} from "[^"]+";\n/gmu,
  /\bpgView\s*,\s*/gu,
  /\s*,\s*pgView\b/gu,
] as const;

export const dropViews = (source: string) => {
  const [header, ...declarations] = source.split(DECLARATION_START);

  const kept = declarations.filter(
    (declaration) => !VIEW_DECLARATION.test(declaration)
  );

  let imports = header;

  for (const pattern of PG_VIEW_IMPORT) {
    imports = imports.replaceAll(pattern, "");
  }

  return [imports, ...kept].join("\n");
};
