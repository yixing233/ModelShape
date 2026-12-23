import { createHmac, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { options, type Options } from "./config";

export const VERSION = "0.2.1";

const SALT_FILE = ".service-identity-salt";
const SALT_BYTES = 32;
const saltCache = new Map<string, Buffer>();

function readSalt(path: string): Buffer | undefined {
  try {
    const salt = readFileSync(path);
    return salt.length === SALT_BYTES ? salt : undefined;
  } catch {
    return undefined;
  }
}

function publishSalt(path: string, salt: Buffer): boolean {
  const temporary = `${path}.${process.pid}.${randomBytes(8).toString("hex")}.tmp`;
  let descriptor: number | undefined;

  try {
    descriptor = openSync(temporary, "wx", 0o600);
    let offset = 0;
    while (offset < salt.length) {
      const written = writeSync(descriptor, salt, offset, salt.length - offset);
      if (written <= 0) return false;
      offset += written;
    }
    fsyncSync(descriptor);
    closeSync(descriptor);
    descriptor = undefined;
    linkSync(temporary, path);
    return true;
  } catch {
    return false;
  } finally {
    if (descriptor !== undefined) {
      try {
        closeSync(descriptor);
      } catch {}
    }
    try {
      rmSync(temporary, { force: true });
    } catch {}
  }
}

function identitySalt(dataDir: string): Buffer {
  const directory = resolve(dataDir);
  const cached = saltCache.get(directory);
  if (cached) return cached;

  const path = join(directory, SALT_FILE);
  let salt = readSalt(path);

  if (!salt) {
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      salt = readSalt(path);
      if (!salt) {
        const candidate = randomBytes(SALT_BYTES);
        publishSalt(path, candidate);
        salt = readSalt(path) ?? candidate;
      }
      if (salt) chmodSync(path, 0o600);
    } catch {}
  }

  salt ??= randomBytes(SALT_BYTES);
  saltCache.set(directory, salt);
  return salt;
}

export function serviceIdentity(input: Options = {}) {
  const resolved = options(input);
  const configuration = {
    gateway: resolved.gateway,
    apiKey: resolved.apiKey,
    dataDir: resolve(resolved.dataDir),
    bankSource: resolved.bankSource || null,
    uiDir: resolved.uiDir ? resolve(resolved.uiDir) : null,
  };

  return {
    app: "modelshape",
    protocol: 1,
    version: VERSION,
    configuration: createHmac("sha256", identitySalt(resolved.dataDir))
      .update(JSON.stringify(configuration))
      .digest("hex"),
  };
}
