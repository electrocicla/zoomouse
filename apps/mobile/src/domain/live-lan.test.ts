import { describe, expect, it } from "vitest";
import {
  connectionEndpoint,
  parseLiveSnapshot,
  shouldRefreshDiscovery,
  viewportSize,
} from "./live-lan";

const initial = {
  phase: "idle",
  code: "",
  error: null,
  hosts: [],
  discoveryPhase: "complete",
  discoveryError: null,
  streamFrames: 0,
};

describe("native live LAN snapshots", () => {
  it("refreshes discovery after a host disappears without interrupting a session or backgrounding", () => {
    for (const phase of ["idle", "error"] as const) {
      expect(shouldRefreshDiscovery({ phase, discoveryPhase: "complete" }, true, 15000)).toBe(true);
      expect(shouldRefreshDiscovery({ phase, discoveryPhase: "idle" }, true, 14999)).toBe(false);
      expect(shouldRefreshDiscovery({ phase, discoveryPhase: "scanning" }, true, 30000)).toBe(false);
      expect(shouldRefreshDiscovery({ phase, discoveryPhase: "complete" }, false, 30000)).toBe(false);
    }
    for (const phase of ["connecting", "pending", "approved"] as const) {
      expect(shouldRefreshDiscovery({ phase, discoveryPhase: "complete" }, true, 30000)).toBe(false);
    }
  });
  it("validates acknowledged text progress without imposing an editor length cap", () => {
    expect(
      parseLiveSnapshot({
        ...initial,
        textSent: 123456,
        textTotal: 987654,
        textSending: true,
      }).textTotal,
    ).toBe(987654);
    for (const progress of [
      { textSent: -1, textTotal: 10 },
      { textSent: 11, textTotal: 10 },
      { textSent: 0.5, textTotal: 10 },
      { textSent: 0, textTotal: 10, textSending: "yes" },
    ])
      expect(() => parseLiveSnapshot({ ...initial, ...progress })).toThrow();
  });
  it("accepts actual private locators and native pending/approved codes", () => {
    const result = parseLiveSnapshot({
      ...initial,
      phase: "pending",
      code: "AB12-CD34-EF56",
      hosts: [{ name: "PC", ip: "192.168.1.19", port: 53337 }],
    });
    expect(result.hosts[0]?.ip).toBe("192.168.1.19");
  });
  it("rejects forged shape, WAN locators and malformed approval observations", () => {
    for (const value of [
      null,
      { ...initial, phase: "approved", code: "" },
      { ...initial, phase: "pending", code: "123456" },
      { ...initial, hosts: [{ name: "PC", ip: "8.8.8.8", port: 1 }] },
      { ...initial, streamFrames: -1 },
      { ...initial, discoveryPhase: "approved" },
    ]) {
      expect(() => parseLiveSnapshot(value)).toThrow();
    }
  });
  it("accepts direct private endpoints and rejects ambiguous port syntax", () => {
    expect(connectionEndpoint(" 192.168.1.19 ", "53337")).toEqual({
      ip: "192.168.1.19",
      port: 53337,
    });
    for (const port of ["", "0", "65536", "5e3", "2.5", "-1"])
      expect(() => connectionEndpoint("192.168.1.19", port)).toThrow();
    expect(() => connectionEndpoint("8.8.8.8", "53337")).toThrow();
  });
  it("bounds portrait and landscape frames while preserving useful aspect ratios", () => {
    expect(viewportSize(1080, 1920)).toEqual({ width: 404, height: 720 });
    expect(viewportSize(1920, 1080)).toEqual({ width: 720, height: 404 });
    expect(() => viewportSize(0, 400)).toThrow();
    expect(() => viewportSize(Number.NaN, 400)).toThrow();
  });
});
