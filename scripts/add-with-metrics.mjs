import { Project, SyntaxKind } from "ts-morph";

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

const project = new Project({ skipAddingFilesFromTsConfig: true });
project.addSourceFilesAtPaths(["app/api/**/route.ts", "src/app/api/**/route.ts"]);

// "/x/app/api/orders/[id]/route.ts" -> "/api/orders/[id]"
const routeOf = (filePath) => {
  const m = filePath.replace(/\\/g, "/").match(/\/app(\/.*)\/route\.ts$/);
  if (!m) return null;
  return m[1]
    .split("/")
    .filter((seg) => seg && !/^\(.*\)$/.test(seg)) // drop route groups like (admin)
    .map((seg) => "/" + seg)
    .join("");
};

let changedFiles = 0;

for (const sf of project.getSourceFiles()) {
  const route = routeOf(sf.getFilePath());
  if (!route) continue;
  if (route === "/api/metrics") {
    console.log(`skip   ${route} (metrics endpoint)`);
    continue;
  }

  let changed = false;

  // export const GET = async (...) => {...}
  for (const stmt of sf.getVariableStatements()) {
    if (!stmt.isExported()) continue;
    for (const decl of stmt.getDeclarations()) {
      if (!METHODS.has(decl.getName())) continue;
      const init = decl.getInitializer();
      if (!init) continue;
      if (init.getKind() === SyntaxKind.CallExpression && init.getText().startsWith("withMetrics(")) continue;
      decl.setInitializer(`withMetrics("${route}", ${init.getText()})`);
      changed = true;
    }
  }

  // export async function GET(...) {...}
  for (const fn of sf.getFunctions()) {
    if (!fn.isExported() || !METHODS.has(fn.getName() ?? "")) continue;
    const name = fn.getName();
    const params = fn.getParameters().map((p) => p.getText()).join(", ");
    const body = fn.getBodyText() ?? "";
    fn.replaceWithText(
      `export const ${name} = withMetrics("${route}", async (${params}) => {\n${body}\n});`,
    );
    changed = true;
  }

  if (changed) {
    const hasImport = sf.getImportDeclarations().some((i) => i.getModuleSpecifierValue() === "@/lib/with-metrics");
    if (!hasImport) {
      sf.addImportDeclaration({ moduleSpecifier: "@/lib/with-metrics", namedImports: ["withMetrics"] });
    }
    changedFiles++;
    console.log(`wrap   ${route}`);
  }
}

await project.save();
console.log(`\nDone. Updated ${changedFiles} file(s).`);