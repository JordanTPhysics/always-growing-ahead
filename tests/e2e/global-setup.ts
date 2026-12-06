import fs from "node:fs";
import { sweepTestUsers } from "../helpers/env";
import { closePool, seedBrowserFixture } from "../helpers/fixture";
import { statePath } from "./state-path";

export default async function globalSetup() {
  try {
    await sweepTestUsers();
    const state = await seedBrowserFixture();
    fs.writeFileSync(statePath, JSON.stringify(state));
  } finally {
    await closePool();
  }
}
