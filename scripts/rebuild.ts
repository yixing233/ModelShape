// Bun resolves the parent monorepo's workspaces during install. Build in an
// isolated copy so this package's own frozen lockfile controls every dependency.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const staging = await mkdtemp(join(tmpdir(), "magpie-fingerprint-rebuild-"));
const ignored = new Set(["node_modules", "dist", ".git"]);
const bun = Bun.argv[0];

async function run(args: string[]) {
  const child = Bun.spawn([bun, ...args], {
    cwd: staging,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
    env: {
      ...Bun.env,
      PATH: [dirname(bun), Bun.env.PATH].filter(Boolean).join(delimiter),
    },
  });
  const code = await child.exited;
  if (code !== 0) throw new Error(`bun ${args.join(" ")} exited ${code}`);
}

try {
  await cp(root, staging, {
    recursive: true,
    filter: (path) => !ignored.has(basename(path)),
  });
  await run([
    "install",
    "--frozen-lockfile",
    "--ignore-scripts",
    "--registry",
    "https://registry.npmjs.org",
  ]);
  await run(["run", "check"]);
  await rm(join(root, "dist"), { recursive: true, force: true });
  await cp(join(staging, "dist"), join(root, "dist"), { recursive: true });
} finally {
  await rm(staging, { recursive: true, force: true });
}
