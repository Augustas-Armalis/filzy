import { describe, expect, it } from "vitest";
import { poseOf, steady, turned } from "./motion";

const at = (alpha, beta, gamma, side) => poseOf({ alpha, beta, gamma }, side);
const degrees = (value) => Math.round((value * 180) / Math.PI) + 0;

describe("looking by moving the phone", () => {
  it("turns left when the upright phone turns left", () => {
    const { yaw, pitch } = turned(at(0, 80, 0), at(20, 80, 0));
    expect([degrees(yaw), degrees(pitch)]).toEqual([20, 0]);
  });
  it("looks up when the top of the phone leans back", () => {
    const { yaw, pitch } = turned(at(40, 70, 0), at(40, 85, 0));
    expect([degrees(yaw), degrees(pitch)]).toEqual([0, 15]);
  });
  it("takes the short way past north", () => {
    expect(degrees(turned(at(355, 80, 0), at(5, 80, 0)).yaw)).toBe(10);
  });
  it("turns the same way with the phone on its side", () => {
    const { yaw, pitch } = turned(at(0, 0, -80, 90), at(15, 0, -80, 90));
    expect([degrees(yaw), degrees(pitch)]).toEqual([15, 0]);
  });
  it("stays calm with the phone nearly flat", () => {
    const { yaw, pitch } = turned(at(0, 8, 0), at(0, 14, 0));
    expect([degrees(yaw), degrees(pitch)]).toEqual([0, 6]);
  });
  it("ignores a trembling hand", () => {
    expect(steady(0.02, 0.03)).toBe(0);
    expect(steady(-0.13, 0.03)).toBeCloseTo(-0.1);
  });
});
