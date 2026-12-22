import { parseArgs } from "node:util";
import { startServer } from "./server";

const HELP =
  "ModelShape\n  bun start [--port 4398]\nEnvironment: MAGPIE_FINGERPRINT_GATEWAY, MAGPIE_FINGERPRINT_API_KEY, MAGPIE_FINGERPRINT_DATA_DIR, MAGPIE_FINGERPRINT_BANK_SOURCE";

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    help: { type: "boolean", short: "h" },
    port: { type: "string" },
  },
});

if (values.help) {
  console.log(HELP);
  process.exit(0);
}

const service = await startServer(
  values.port === undefined ? {} : { port: Number(values.port) },
);
console.log(`ModelShape: http://127.0.0.1:${service.port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await service.close();
    process.exit(0);
  });
}
