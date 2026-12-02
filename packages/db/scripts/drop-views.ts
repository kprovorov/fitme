/**
 * Drops the views `drizzle-kit pull` writes into the schema (`pgView(…)`),
 * and `pgView` from its import. The only views in the database are the
 * compatibility views a rename puts beside a table for the length of its
 * transition (ADR 0029: the old-name views, `workouts` over the `routines`
 * table and the like), and the services query the tables, so the generated
 * schema lists tables only.
 */

const DECLARATION_START = /\n(?=export const )/u;
const VIEW_DECLARATION = /^export const \w+ = pgView\(/u;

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
