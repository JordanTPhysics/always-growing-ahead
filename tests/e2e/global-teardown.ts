import fs from "node:fs";
import { sweepTestUsers } from "../helpers/env";
import { closePool } from "../helpers/fixture";
import { statePath } from "./state-path";

export default async function globalTeardown() {
  try {
    await sweepTestUsers();
    if (fs.existsSync(statePath)) fs.unlinkSync(statePath);
  } finally {
    await closePool();
  }
}
