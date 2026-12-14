import { expect, it } from "vitest";
import { focusKey } from "../src/components/Huddle";

const keys = ["1:camera", "2:camera", "2:screen_share"];

it("the huddle stage shows a shared screen by default, and what the person picked otherwise", () => {
  expect(focusKey(keys, ["2:screen_share"], null)).toBe("2:screen_share"); // a share takes the stage
  expect(focusKey(keys, ["2:screen_share"], "1:camera")).toBe("1:camera"); // a pick wins over it
  expect(focusKey(keys, ["2:screen_share"], "grid")).toBeNull(); // "show everyone"
  expect(focusKey(["1:camera", "2:camera"], [], null)).toBeNull(); // no share: the grid
  expect(focusKey(["1:camera"], [], "2:camera")).toBeNull(); // the picked person left
});
