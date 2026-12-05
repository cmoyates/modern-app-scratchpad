import { Option, Schema } from "effect";
import { describe, expect, test } from "vitest";

import {
  NormalizedPointSchema,
  NormalizedRectSchema,
  hitTest,
  renderedImageBox,
  toNormalizedPoint,
  toScreenPoint,
  toScreenRect,
} from "./assessment-geometry";
import type { ImageBox, NormalizedRect } from "./assessment-geometry";

// Round trip (screen → normalized → screen) must land within this many units.
const roundTripTolerance = 1e-6;

const landscapeImage = { height: 600, width: 1200 };
const portraitImage = { height: 1200, width: 600 };
const landscapeContainer = { height: 600, width: 1000 };
const portraitContainer = { height: 1000, width: 600 };

const boxOf = (
  container: { height: number; width: number },
  image: { height: number; width: number }
) => Option.getOrThrow(renderedImageBox(container, image));

describe("renderedImageBox (object-fit: contain)", () => {
  test.each([
    {
      case: "landscape image, landscape container: bars top and bottom",
      container: landscapeContainer,
      expected: { height: 500, left: 0, top: 50, width: 1000 },
      image: landscapeImage,
    },
    {
      case: "landscape image, portrait container: bars top and bottom",
      container: portraitContainer,
      expected: { height: 300, left: 0, top: 350, width: 600 },
      image: landscapeImage,
    },
    {
      case: "portrait image, landscape container: bars left and right",
      container: landscapeContainer,
      expected: { height: 600, left: 350, top: 0, width: 300 },
      image: portraitImage,
    },
    {
      case: "portrait image, portrait container: bars top and bottom",
      container: portraitContainer,
      expected: { height: 1000, left: 50, top: 0, width: 500 },
      image: portraitImage,
    },
    {
      case: "same aspect ratio: no bars",
      container: { height: 300, width: 600 },
      expected: { height: 300, left: 0, top: 0, width: 600 },
      image: landscapeImage,
    },
  ])("$case", ({ container, expected, image }) => {
    expect(boxOf(container, image)).toEqual(expected);
  });

  test("fill stretches to the container", () => {
    expect(
      Option.getOrThrow(
        renderedImageBox(portraitContainer, landscapeImage, "fill")
      )
    ).toEqual({ height: 1000, left: 0, top: 0, width: 600 });
  });

  test.each([
    {
      case: "container with no width",
      container: { height: 100, width: 0 },
      image: landscapeImage,
    },
    {
      case: "container with no height",
      container: { height: 0, width: 100 },
      image: landscapeImage,
    },
    {
      case: "image with no width",
      container: landscapeContainer,
      image: { height: 100, width: 0 },
    },
    {
      case: "image with no height",
      container: landscapeContainer,
      image: { height: 0, width: 100 },
    },
    {
      case: "negative container width",
      container: { height: 100, width: -100 },
      image: landscapeImage,
    },
    {
      case: "negative image height",
      container: landscapeContainer,
      image: { height: -100, width: 100 },
    },
  ])("no area → none: $case", ({ container, image }) => {
    expect(Option.isNone(renderedImageBox(container, image))).toBe(true);
  });
});

describe("toNormalizedPoint", () => {
  // Portrait image in a landscape container: image spans x 350..650, y 0..600.
  const pillarbox = boxOf(landscapeContainer, portraitImage);
  // Landscape image in a landscape container: image spans x 0..1000, y 50..550.
  const letterbox = boxOf(landscapeContainer, landscapeImage);

  test.each([
    {
      box: pillarbox,
      case: "centre",
      expected: { x: 0.5, y: 0.5 },
      tap: { x: 500, y: 300 },
    },
    {
      box: pillarbox,
      case: "top-left corner",
      expected: { x: 0, y: 0 },
      tap: { x: 350, y: 0 },
    },
    {
      box: pillarbox,
      case: "bottom-right corner",
      expected: { x: 1, y: 1 },
      tap: { x: 650, y: 600 },
    },
    {
      box: letterbox,
      case: "left edge",
      expected: { x: 0, y: 0.5 },
      tap: { x: 0, y: 300 },
    },
    {
      box: letterbox,
      case: "quarter point",
      expected: { x: 0.25, y: 0.25 },
      tap: { x: 250, y: 175 },
    },
  ])("on image: $case", ({ box, expected, tap }) => {
    const point = Option.getOrThrow(toNormalizedPoint(tap, box));

    expect(point.x).toBeCloseTo(expected.x, 12);
    expect(point.y).toBeCloseTo(expected.y, 12);
  });

  test.each([
    { box: pillarbox, case: "left pillar bar", tap: { x: 100, y: 300 } },
    { box: pillarbox, case: "right pillar bar", tap: { x: 651, y: 300 } },
    { box: letterbox, case: "top letterbox bar", tap: { x: 500, y: 49 } },
    { box: letterbox, case: "bottom letterbox bar", tap: { x: 500, y: 551 } },
    { box: letterbox, case: "outside the container", tap: { x: -5, y: 300 } },
  ])("rejected, not clamped: $case", ({ box, tap }) => {
    expect(Option.isNone(toNormalizedPoint(tap, box))).toBe(true);
  });

  test("results always decode as NormalizedPoint", () => {
    const point = Option.getOrThrow(
      toNormalizedPoint({ x: 650, y: 600 }, pillarbox)
    );

    expect(Schema.decodeSync(NormalizedPointSchema)(point)).toEqual(point);
  });
});

describe("round trip", () => {
  const boxes: { box: ImageBox; case: string }[] = [
    { box: boxOf(landscapeContainer, landscapeImage), case: "letterboxed" },
    { box: boxOf(landscapeContainer, portraitImage), case: "pillarboxed" },
    {
      box: boxOf({ height: 677, width: 391 }, { height: 4032, width: 3024 }),
      case: "phone photo on a phone",
    },
  ];

  test.each(boxes)("screen → normalized → screen: $case", ({ box }) => {
    for (const fx of [0, 0.13, 0.5, 0.87, 1]) {
      for (const fy of [0, 0.29, 0.5, 0.71, 1]) {
        const tap = {
          x: box.left + fx * box.width,
          y: box.top + fy * box.height,
        };

        const back = toScreenPoint(
          Option.getOrThrow(toNormalizedPoint(tap, box)),
          box
        );

        expect(Math.abs(back.x - tap.x)).toBeLessThan(roundTripTolerance);
        expect(Math.abs(back.y - tap.y)).toBeLessThan(roundTripTolerance);
      }
    }
  });

  test("toScreenRect places a region on the rendered image", () => {
    const box = boxOf(landscapeContainer, landscapeImage);

    expect(
      toScreenRect({ height: 0.5, width: 0.5, x: 0.5, y: 0 }, box)
    ).toEqual({
      height: 250,
      left: 500,
      top: 50,
      width: 500,
    });
  });
});

describe("hitTest", () => {
  const left: NormalizedRect = { height: 1, width: 0.5, x: 0, y: 0 };
  const right: NormalizedRect = { height: 1, width: 0.5, x: 0.5, y: 0 };
  const middle: NormalizedRect = { height: 0.2, width: 0.2, x: 0.4, y: 0.4 };

  const regions = [
    { id: "left", rect: left },
    { id: "right", rect: right },
    { id: "middle", rect: middle },
  ];

  test.each([
    { case: "inside one region", expected: "left", point: { x: 0.1, y: 0.1 } },
    {
      case: "region corner (inclusive)",
      expected: "left",
      point: { x: 0, y: 0 },
    },
    {
      case: "far corner (inclusive)",
      expected: "right",
      point: { x: 1, y: 1 },
    },
    {
      case: "shared edge goes to the later region",
      expected: "right",
      point: { x: 0.5, y: 0.1 },
    },
    {
      case: "overlap goes to the later region",
      expected: "middle",
      point: { x: 0.45, y: 0.5 },
    },
    {
      case: "overlap edge (inclusive)",
      expected: "middle",
      point: { x: 0.6, y: 0.6 },
    },
  ])("$case", ({ expected, point }) => {
    expect(hitTest(regions, point)).toEqual(Option.some(expected));
  });

  test("tap outside every region is a valid 'no target'", () => {
    expect(
      hitTest([{ id: "middle", rect: middle }], { x: 0.1, y: 0.9 })
    ).toEqual(Option.none());
  });

  test("no regions → no target", () => {
    expect(hitTest([], { x: 0.5, y: 0.5 })).toEqual(Option.none());
  });
});

describe("schemas", () => {
  test.each([
    {
      case: "past the right edge",
      rect: { height: 0.5, width: 0.6, x: 0.5, y: 0 },
    },
    {
      case: "past the bottom edge",
      rect: { height: 0.6, width: 0.5, x: 0, y: 0.5 },
    },
    { case: "zero width", rect: { height: 0.5, width: 0, x: 0, y: 0 } },
    {
      case: "negative origin",
      rect: { height: 0.5, width: 0.5, x: -0.1, y: 0 },
    },
  ])("NormalizedRect rejects $case", ({ rect }) => {
    expect(() => Schema.decodeSync(NormalizedRectSchema)(rect)).toThrow();
  });

  test("a region past the image says why", () => {
    expect(() =>
      Schema.decodeSync(NormalizedRectSchema)({
        height: 0.6,
        width: 0.5,
        x: 0,
        y: 0.5,
      })
    ).toThrow("region must stay inside the image");
  });

  test.each([
    { x: 1.01, y: 0 },
    { x: 0, y: Number.NaN },
    { x: Number.POSITIVE_INFINITY, y: 0 },
  ])("NormalizedPoint rejects %o", (point) => {
    expect(() => Schema.decodeSync(NormalizedPointSchema)(point)).toThrow();
  });
});
