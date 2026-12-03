import assert from "node:assert/strict";
import test from "node:test";
import { parseLanStatus } from "./src/lan-status.ts";

const idle = { available: true, discovery: true, address: "192.168.1.19:53337", ip: "192.168.1.19", port: 53337, discoveryError: null, phase: "idle", phone: "", approvalId: "", code: "", error: null };
test("live native status supports real discovery and approved sessions", () => {
  assert.equal(parseLanStatus(idle).discovery, true);
  assert.equal(parseLanStatus({ ...idle, phase: "approved", phone: "Android", code: "AB12-CD34-EF56" }).phase, "approved");
});
test("malformed status and forged phase/code types remain rejected", () => {
  for (const value of [null, { ...idle, phase: 1 }, { ...idle, phase: "approved", code: "" }, { ...idle, error: true }, { ...idle, port: 65536 }, { ...idle, code: "123456", phase: "pending" }]) {
    assert.throws(() => parseLanStatus(value));
  }
});
