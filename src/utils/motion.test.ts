import { describe, expect, test } from "bun:test";
import {
  createBezierEase,
  easeInOutCubic,
  easeOutExpo,
  easeOutQuint,
} from "./motion";

describe("bezier-easing motion curves", () => {
  test("boundary values are exact at 0 and 1", () => {
    for (const fn of [easeOutExpo, easeOutQuint, easeInOutCubic]) {
      expect(fn(0)).toBe(0);
      expect(fn(1)).toBe(1);
    }
  });

  test("easeOutExpo accelerates fast early and decelerates smoothly", () => {
    expect(easeOutExpo(0.25)).toBeGreaterThan(0.6);
    expect(easeOutExpo(0.5)).toBeGreaterThan(0.85);
    expect(easeOutExpo(0.5)).toBeLessThan(1);
  });

  test("easeInOutCubic is symmetric around 0.5", () => {
    expect(Math.abs(easeInOutCubic(0.5) - 0.5)).toBeLessThan(0.01);
    expect(easeInOutCubic(0.2)).toBeLessThan(0.2);
    expect(easeInOutCubic(0.8)).toBeGreaterThan(0.8);
  });

  test("createBezierEase builds custom monotonic curves", () => {
    const custom = createBezierEase(0.25, 0.1, 0.25, 1);
    expect(custom(0)).toBe(0);
    expect(custom(1)).toBe(1);
    expect(custom(0.5)).toBeGreaterThan(0.5);
  });
});
