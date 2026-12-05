// Properties of the tap geometry over random containers, images, points and
// regions: the image box fits and is centred, a point survives the trip to
// the screen and back, taps off the image are refused, and the region drawn
// on top wins a tap.
import { describe, expect, it } from "@effect/vitest";
import { Option, Schema } from "effect";

import {
  NormalizedPointSchema,
  NormalizedRectSchema,
  hitTest,
  renderedImageBox,
  toNormalizedPoint,
  toScreenPoint,
  toScreenRect,
} from "./assessment-geometry";
import type { NormalizedRect } from "./assessment-geometry";

// Screen sizes from a small phone's sliver to a large monitor, in any unit.
const LengthSchema = Schema.Finite.check(
  Schema.isBetween({ maximum: 4000, minimum: 1 })
);

const SizeSchema = Schema.Struct({
  height: LengthSchema,
  width: LengthSchema,
});

const FitSchema = Schema.Literals(["contain", "fill"]);

// Relative to the box's own size, so a round trip is compared in box units.
const tolerance = 1e-9;

const boxOf = (
  container: typeof SizeSchema.Type,
  image: typeof SizeSchema.Type,
  fit: typeof FitSchema.Type
) => Option.getOrThrow(renderedImageBox(container, image, fit));

const contains = (rect: NormalizedRect, point: { x: number; y: number }) =>
  point.x >= rect.x &&
  point.x <= rect.x + rect.width &&
  point.y >= rect.y &&
  point.y <= rect.y + rect.height;

const screenSpace = {
  container: SizeSchema,
  fit: FitSchema,
  image: SizeSchema,
};

describe("tap geometry, over random screens and images", () => {
  it.prop(
    "the image box sits inside the container, centred, at the image's shape",
    screenSpace,
    ({ container, fit, image }) => {
      const box = boxOf(container, image, fit);
      const slack = tolerance * Math.max(container.width, container.height);

      expect(box.left).toBeGreaterThanOrEqual(-slack);
      expect(box.top).toBeGreaterThanOrEqual(-slack);
      expect(box.left + box.width).toBeLessThanOrEqual(container.width + slack);
      expect(box.top + box.height).toBeLessThanOrEqual(
        container.height + slack
      );
      // Equal margins on both sides of each axis.
      expect(box.left).toBeCloseTo(container.width - box.width - box.left, 6);
      expect(box.top).toBeCloseTo(container.height - box.height - box.top, 6);

      if (fit === "contain") {
        // Same shape as the image, and it fills at least one axis.
        expect(box.width / box.height).toBeCloseTo(
          image.width / image.height,
          6
        );
        expect(
          Math.abs(box.width - container.width) < slack ||
            Math.abs(box.height - container.height) < slack
        ).toBe(true);
      }
    }
  );

  it.prop(
    "a point on the image goes to the screen and back unchanged",
    { ...screenSpace, point: NormalizedPointSchema },
    ({ container, fit, image, point }) => {
      const box = boxOf(container, image, fit);

      const back = Option.getOrThrow(
        toNormalizedPoint(toScreenPoint(point, box), box)
      );

      expect(back.x).toBeCloseTo(point.x, 9);
      expect(back.y).toBeCloseTo(point.y, 9);
      expect(back.x).toBeGreaterThanOrEqual(0);
      expect(back.x).toBeLessThanOrEqual(1);
      expect(back.y).toBeGreaterThanOrEqual(0);
      expect(back.y).toBeLessThanOrEqual(1);
    }
  );

  it.prop(
    "a tap off the image (letterbox or outside) is refused, never clamped",
    {
      ...screenSpace,
      // How far off the image, in image widths/heights, and which side.
      offBy: Schema.Finite.check(
        Schema.isBetween({ maximum: 2, minimum: 0.01 })
      ),
      side: Schema.Literals(["left", "right", "above", "below"]),
      along: Schema.Finite.check(Schema.isBetween({ maximum: 1, minimum: 0 })),
    },
    ({ along, container, fit, image, offBy, side }) => {
      const box = boxOf(container, image, fit);

      // In image units: off one edge by `offBy`, at `along` on the other axis.
      const offImage = {
        above: { x: along, y: -offBy },
        below: { x: along, y: 1 + offBy },
        left: { x: -offBy, y: along },
        right: { x: 1 + offBy, y: along },
      };

      const normalizedTap = offImage[side];

      const tap = {
        x: box.left + normalizedTap.x * box.width,
        y: box.top + normalizedTap.y * box.height,
      };

      expect(toNormalizedPoint(tap, box)).toEqual(Option.none());
    }
  );

  it.prop(
    "a region's border on screen lines up with its normalized rect",
    { ...screenSpace, rect: NormalizedRectSchema },
    ({ container, fit, image, rect }) => {
      const box = boxOf(container, image, fit);
      const onScreen = toScreenRect(rect, box);
      const corner = toScreenPoint({ x: rect.x, y: rect.y }, box);

      expect(onScreen.left).toBeCloseTo(corner.x, 6);
      expect(onScreen.top).toBeCloseTo(corner.y, 6);
      expect(onScreen.width).toBeCloseTo(rect.width * box.width, 6);
      expect(onScreen.height).toBeCloseTo(rect.height * box.height, 6);
    }
  );
});

// The round trip's worst corner within the generated ranges: a 4000×1 image
// in a 1×4000 container (and the reverse) squeezes the box to a sliver, so
// float error is largest relative to it. Pinned so a fresh seed reaching it
// can't turn an unrelated change red.
describe("round trip at the extreme shapes", () => {
  it.each([
    {
      container: { height: 4000, width: 1 },
      image: { height: 1, width: 4000 },
    },
    {
      container: { height: 1, width: 4000 },
      image: { height: 4000, width: 1 },
    },
  ])("$container.width×$container.height container", ({ container, image }) => {
    const box = boxOf(container, image, "contain");

    for (const point of [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 0.123456789, y: 0.987654321 },
      { x: 0.999999999, y: 0.000000001 },
    ]) {
      const back = Option.getOrThrow(
        toNormalizedPoint(toScreenPoint(point, box), box)
      );

      expect(back.x).toBeCloseTo(point.x, 9);
      expect(back.y).toBeCloseTo(point.y, 9);
    }
  });
});

// Regions big enough to overlap, so the drawn-on-top rule is exercised: with
// the tap aimed inside one of them, 529 of 1,000 taps land in two or more
// (measured). Schema-generated rects are mostly too small to meet.
const between = (minimum: number, maximum: number) =>
  Schema.Finite.check(Schema.isBetween({ maximum, minimum }));

const RegionsSchema = Schema.Array(
  Schema.Struct({
    height: between(0.15, 0.4),
    width: between(0.15, 0.4),
    x: between(0, 0.6),
    y: between(0, 0.6),
  })
).check(Schema.isBetweenLength(2, 6));

// The oracle: the last listed region containing the tap.
const lastContaining = (
  regions: readonly NormalizedRect[],
  point: { x: number; y: number }
) => {
  let hit = Option.none<number>();

  for (const [index, rect] of regions.entries()) {
    if (contains(rect, point)) {
      hit = Option.some(index);
    }
  }

  return hit;
};

const listed = (regions: readonly NormalizedRect[]) =>
  regions.map((rect, id) => ({ id, rect }));

// Where across a region the tap lands: often exactly on an edge (borders are
// inclusive), otherwise anywhere inside.
const onEdgeOrInside = Schema.Union([Schema.Literals([0, 1]), between(0, 1)]);

describe("hit testing, over random regions", () => {
  it.prop(
    "a tap inside a region hits it or a region drawn after it: the last one containing the tap",
    {
      aim: Schema.Struct({
        across: onEdgeOrInside,
        down: onEdgeOrInside,
        which: Schema.Int.check(Schema.isBetween({ maximum: 5, minimum: 0 })),
      }),
      regions: RegionsSchema,
    },
    ({ aim, regions }) => {
      const index = aim.which % regions.length;
      const target = regions[index];

      if (target === undefined) {
        return;
      }

      const point = {
        x: target.x + aim.across * target.width,
        y: target.y + aim.down * target.height,
      };

      const hit = Option.getOrThrow(hitTest(listed(regions), point));

      expect(hit).toBeGreaterThanOrEqual(index);
      expect(Option.some(hit)).toEqual(lastContaining(regions, point));
    }
  );

  it.prop(
    "anywhere on the image: the last region containing the tap, or none",
    { point: NormalizedPointSchema, regions: RegionsSchema },
    ({ point, regions }) => {
      expect(hitTest(listed(regions), point)).toEqual(
        lastContaining(regions, point)
      );
    }
  );
});
