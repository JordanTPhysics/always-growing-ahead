import { after, before } from "node:test";
import { sweepTestUsers } from "../helpers/env";
import { closePool } from "../helpers/fixture";

before(async () => {
  await sweepTestUsers();
});

after(async () => {
  await closePool();
});
