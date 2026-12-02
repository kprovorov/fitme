/* eslint-disable unicorn/no-array-sort -- ES2022 types lack toSorted; each sort uses a fresh copy. */
import ts from "typescript";

const byName = (a: string, b: string) => (a < b ? -1 : Number(a > b));

const isStaticProperty = (
  property: ts.ObjectLiteralElementLike
): property is ts.PropertyAssignment =>
  ts.isPropertyAssignment(property) &&
  (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name));

// The name of a `foreignKey({ …, name })…` entry in a table's config array,
// or undefined for any other entry
const foreignKeyName = (node: ts.Expression): string | undefined => {
  let call: ts.Expression = node;

  while (
    ts.isCallExpression(call) &&
    ts.isPropertyAccessExpression(call.expression)
  ) {
    call = call.expression.expression;
  }

  if (
    !(ts.isCallExpression(call) && ts.isIdentifier(call.expression)) ||
    call.expression.text !== "foreignKey"
  ) {
    return;
  }

  const [options] = call.arguments;

  if (!(options && ts.isObjectLiteralExpression(options))) {
    return;
  }

  for (const property of options.properties) {
    if (
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      property.name.text === "name" &&
      ts.isStringLiteral(property.initializer)
    ) {
      return property.initializer.text;
    }
  }
};

// Pull lists a table's foreign keys in no fixed order (two to the same table
// swap between databases), so they're sorted by name in the slots they hold.
// Every other entry keeps its place.
const sortForeignKeys = (elements: readonly ts.Expression[]) => {
  const keys = elements.filter(
    (element) => foreignKeyName(element) !== undefined
  );

  const sortedKeys = [...keys].sort((a, b) =>
    byName(foreignKeyName(a) ?? "", foreignKeyName(b) ?? "")
  );

  let next = 0;

  return elements.map((element) => {
    if (foreignKeyName(element) === undefined) {
      return element;
    }

    const key = sortedKeys[next];
    next += 1;

    return key ?? element;
  });
};

/** Drizzle's import, object member and foreign key order varies between local databases. */
export const sortGeneratedMembers = (source: string): string => {
  const file = ts.createSourceFile(
    "schema.ts",
    source,
    ts.ScriptTarget.Latest,
    true
  );

  const result = ts.transform(file, [
    (context) => {
      const visit: ts.Visitor = (node) => {
        const visited = ts.visitEachChild(node, visit, context);

        if (ts.isNamedImports(visited)) {
          return context.factory.updateNamedImports(
            visited,
            [...visited.elements].sort((a, b) =>
              byName(a.name.text, b.name.text)
            )
          );
        }

        if (ts.isArrayLiteralExpression(visited)) {
          return context.factory.updateArrayLiteralExpression(
            visited,
            sortForeignKeys(visited.elements)
          );
        }

        // Generated object members are independent column/relationship definitions.
        // Leave spreads, methods and computed keys alone: their order can matter.
        if (
          ts.isObjectLiteralExpression(visited) &&
          visited.properties.every(isStaticProperty)
        ) {
          return context.factory.updateObjectLiteralExpression(
            visited,
            [...visited.properties].sort((a, b) =>
              byName(a.name.getText(file), b.name.getText(file))
            )
          );
        }

        return visited;
      };

      return (root) => ts.visitEachChild(root, visit, context);
    },
  ]);

  try {
    return ts
      .createPrinter({ newLine: ts.NewLineKind.LineFeed })
      .printFile(result.transformed[0]);
  } finally {
    result.dispose();
  }
};
