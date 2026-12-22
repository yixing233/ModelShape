import { homedir } from "node:os";
import { join } from "node:path";

export interface Options {
  port?: number;
  gateway?: string;
  apiKey?: string;
  dataDir?: string;
  bankSource?: string;
  uiDir?: string;
}

const DEFAULT_GATEWAY = "http://127.0.0.1:3425";
const DEFAULT_PORT = 4398;

export function options(
  input: Options = {},
): Required<Omit<Options, "bankSource" | "uiDir">> &
  Pick<Options, "bankSource" | "uiDir"> {
  const magpieAddress = process.env.MAGPIE_ADDR?.replace(
    /^(?:0\.0\.0\.0|\[::\]):/,
    "127.0.0.1:",
  );
  const gateway = (
    input.gateway ||
    process.env.MAGPIE_FINGERPRINT_GATEWAY ||
    (magpieAddress ? `http://${magpieAddress}` : DEFAULT_GATEWAY)
  ).replace(/\/+$/, "");
  const parsedGateway = new URL(gateway);
  const authority = gateway
    .replace(/^[a-z][a-z\d+.-]*:\/\//i, "")
    .split(/[/?#]/, 1)[0];

  if (
    !["http:", "https:"].includes(parsedGateway.protocol) ||
    parsedGateway.username ||
    parsedGateway.password ||
    authority.includes("@") ||
    /[?#]/.test(gateway) ||
    parsedGateway.search ||
    parsedGateway.hash ||
    (parsedGateway.pathname !== "/" && parsedGateway.pathname !== "")
  ) {
    throw new Error(
      "Gateway must be an HTTP(S) origin without credentials, path, query or fragment.",
    );
  }

  const port =
    input.port ?? Number(process.env.MAGPIE_FINGERPRINT_PORT || DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("Invalid service port.");
  }

  const configHome = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");

  return {
    port,
    gateway,
    apiKey: input.apiKey || process.env.MAGPIE_FINGERPRINT_API_KEY || "",
    dataDir:
      input.dataDir ||
      process.env.MAGPIE_FINGERPRINT_DATA_DIR ||
      join(configHome, "magpie", "magpie-fingerprint"),
    bankSource: input.bankSource || process.env.MAGPIE_FINGERPRINT_BANK_SOURCE,
    uiDir: input.uiDir,
  };
}
