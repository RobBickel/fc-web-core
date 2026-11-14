import { describe, expect, it } from "vitest";
import { moveFocus, type Focus } from "../src/focus";

// Home screen: rows of tiles. Row lengths differ, like real rails.
const rows = [3, 5, 2];
const at = (row: number, col: number): Focus => ({ row, col });

describe("moveFocus (D-pad over rails)", () => {
  it("moves right and left within a rail", () => {
    expect(moveFocus(at(0, 0), "ArrowRight", rows)).toEqual(at(0, 1));
    expect(moveFocus(at(0, 1), "ArrowLeft", rows)).toEqual(at(0, 0));
  });

  it("stops at rail edges instead of wrapping", () => {
    expect(moveFocus(at(0, 0), "ArrowLeft", rows)).toEqual(at(0, 0));
    expect(moveFocus(at(0, 2), "ArrowRight", rows)).toEqual(at(0, 2));
  });

  it("moves between rails and clamps the column to the shorter rail", () => {
    expect(moveFocus(at(1, 4), "ArrowDown", rows)).toEqual(at(2, 1));
    expect(moveFocus(at(0, 1), "ArrowDown", rows)).toEqual(at(1, 1));
  });

  it("stops at the top and bottom rails", () => {
    expect(moveFocus(at(0, 1), "ArrowUp", rows)).toEqual(at(0, 1));
    expect(moveFocus(at(2, 0), "ArrowDown", rows)).toEqual(at(2, 0));
  });

  it("ignores keys that are not D-pad directions", () => {
    expect(moveFocus(at(1, 1), "Enter", rows)).toEqual(at(1, 1));
  });
});
