// Orphans, cycles and layers. Runs from the repository root.
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-orphans",
      comment:
        "A file that nobody imports is dead code that still compiles and passes the lint.",
      severity: "error",
      from: { orphan: true },
      to: {},
    },
    {
      name: "no-cycles",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "format-is-pure",
      comment:
        "format/ turns bytes into packs and problems: no disk, no terminal, and zlib is the only Node module.",
      severity: "error",
      from: { path: "^src/format/" },
      to: { dependencyTypes: ["core"], pathNot: "^(node:)?zlib$" },
    },
    {
      name: "core-runs-in-a-browser",
      comment:
        "orbitpack/core reads files from a map in any JavaScript runtime: it reaches only src/, yaml and fflate, never a Node module.",
      severity: "error",
      from: { path: "^src/core\\.ts$" },
      to: {
        pathNot: "^src/|(^|/)node_modules/(yaml|fflate)/",
        reachable: true,
      },
    },
    {
      name: "format-is-the-bottom",
      severity: "error",
      from: { path: "^src/format/" },
      to: { path: "^src/", pathNot: "^src/format/" },
    },
    {
      name: "cli-is-the-top",
      comment: "The library works without the CLI.",
      severity: "error",
      from: { path: "^src/", pathNot: "^src/cli/" },
      to: { path: "^src/cli/" },
    },
    {
      name: "only-runtime-dependencies",
      comment:
        "A devDependency is not there when someone installs the package.",
      severity: "error",
      from: { path: "^src/" },
      to: { dependencyTypes: ["npm-dev", "npm-no-pkg", "npm-unknown"] },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "node", "default", "types"],
      extensions: [".ts", ".js", ".mjs", ".cjs", ".json"],
    },
  },
}
