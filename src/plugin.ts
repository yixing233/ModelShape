import { startManagedService } from "./managed-service";
import type { Options } from "./config";
type Service = Awaited<ReturnType<typeof startManagedService>>;
let service: Promise<Service> | undefined;

async function openPageService(_input: unknown, options: Options = {}) {
  const current = service ?? (service = startManagedService(options));
  try {
    await current;
  } catch (error) {
    if (service === current) service = undefined;
    throw error;
  }
  return {};
}

export default {
  id: "modelshape",
  server: openPageService,
};
