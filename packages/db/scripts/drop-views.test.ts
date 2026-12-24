import { describe, expect, it } from "vitest";

import { dropViews } from "./drop-views";

const pulled = `import { pgTable, pgView, text, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const routines = pgView("routines", {
  id: uuid(),
  name: text(),
})
  .with({ securityInvoker: true })
  .as(sql\`SELECT id, name FROM workouts\`);

export const workouts = pgTable("workouts", {
  id: uuid().primaryKey().notNull(),
  name: text().notNull(),
});
`;

describe(dropViews, () => {
  it("drops every view declaration and keeps the tables", () => {
    const schema = dropViews(pulled);

    expect(schema).not.toContain("pgView(");
    expect(schema).not.toContain("export const routines");
    expect(schema).toContain('export const workouts = pgTable("workouts"');
  });

  it("drops a view of another schema and keeps that schema's tables", () => {
    const schema =
      dropViews(`import { pgSchema, uuid } from "drizzle-orm/pg-core";

export const private = pgSchema("private");

export const progressInPrivate = private.view("progress", {
  id: uuid(),
}).with({ securityInvoker: true }).as(sql\`SELECT id FROM private.counts\`);

export const countsInPrivate = private.table("counts", { id: uuid() });
`);

    expect(schema).not.toContain("progressInPrivate");
    expect(schema).toContain('export const private = pgSchema("private")');
    expect(schema).toContain(
      'export const countsInPrivate = private.table("counts"'
    );
  });

  it("drops pgView from the import, wherever it sits in the list", () => {
    expect(dropViews(pulled)).toContain(
      'import { pgTable, text, uuid } from "drizzle-orm/pg-core";'
    );
    expect(
      dropViews('import { pgTable, pgView } from "drizzle-orm/pg-core";\n')
    ).toBe('import { pgTable } from "drizzle-orm/pg-core";\n');
    expect(
      dropViews('import { pgView, pgTable } from "drizzle-orm/pg-core";\n')
    ).toBe('import { pgTable } from "drizzle-orm/pg-core";\n');
  });

  it("drops an import of pgView alone", () => {
    expect(
      dropViews(
        'import { pgView } from "drizzle-orm/pg-core";\nimport { sql } from "drizzle-orm";\n'
      )
    ).toBe('import { sql } from "drizzle-orm";\n');
  });

  it("leaves a schema without views as it is", () => {
    const tablesOnly = `import { pgTable, uuid } from "drizzle-orm/pg-core";

export const workouts = pgTable("workouts", { id: uuid() });
`;

    expect(dropViews(tablesOnly)).toBe(tablesOnly);
  });
});
