import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BIRDIE_OUTBOUND_ROUTE_EXAMPLES,
  buildBirdieOutboundRoute,
  normalizeSaudiLocalMobileNumber,
} from "./birdie-call-center";

describe("Birdie KSA outbound routing", () => {
  for (const example of BIRDIE_OUTBOUND_ROUTE_EXAMPLES) {
    it(`${example.input} -> local ${example.phone}, route ${example.route}`, () => {
      assert.equal(normalizeSaudiLocalMobileNumber(example.input), example.phone);
      assert.equal(buildBirdieOutboundRoute(example.input), example.route);
    });
  }
});
