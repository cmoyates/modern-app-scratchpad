import { Option, Schema } from "effect";

// Shared tap geometry for web, mobile and the session Durable Object: a tap is
// stored as a point on the image itself (0..1 on each axis, origin top-left),
// so it means the same spot whatever size or shape the screen showing it is.
// Pure: no DOM, no Cloudflare, no Effect runtime.

const UnitIntervalSchema = Schema.Finite.check(
  Schema.isBetween({ maximum: 1, minimum: 0 })
);

export const NormalizedPointSchema = Schema.Struct({
  x: UnitIntervalSchema,
  y: UnitIntervalSchema,
});

export type NormalizedPoint = typeof NormalizedPointSchema.Type;

// A target region: a rectangle in normalized image space that stays inside
// the image and has a non-zero area.
export const NormalizedRectSchema = Schema.Struct({
  height: UnitIntervalSchema.check(Schema.isGreaterThan(0)),
  width: UnitIntervalSchema.check(Schema.isGreaterThan(0)),
  x: UnitIntervalSchema,
  y: UnitIntervalSchema,
}).check(
  Schema.makeFilter(
    (rect) =>
      (rect.x + rect.width <= 1 && rect.y + rect.height <= 1) ||
      "region must stay inside the image"
  )
);

export type NormalizedRect = typeof NormalizedRectSchema.Type;

// Sizes and positions on the screen, in any unit (CSS px, points, dp), as long
// as one call uses the same unit throughout.
export interface Size {
  readonly height: number;
  readonly width: number;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

// Where the image's pixels actually land inside its container.
export interface ImageBox {
  readonly height: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
}

// `contain`: scaled to fit whole, centred, letterboxed on one axis (CSS
// `object-fit: contain`, the assessment default). `fill`: stretched to the
// container, no letterbox.
export type ImageFit = "contain" | "fill";

// `image` is the size as displayed, after EXIF orientation is applied (what a
// browser reports as `naturalWidth`/`naturalHeight`), so rotated photos need
// no special case here.
export const renderedImageBox = (
  container: Size,
  image: Size,
  fit: ImageFit = "contain"
) => {
  const hasArea =
    container.width > 0 &&
    container.height > 0 &&
    image.width > 0 &&
    image.height > 0;

  if (!hasArea) {
    return Option.none<ImageBox>();
  }

  if (fit === "fill") {
    const filled: ImageBox = {
      height: container.height,
      left: 0,
      top: 0,
      width: container.width,
    };

    return Option.some(filled);
  }

  const scale = Math.min(
    container.width / image.width,
    container.height / image.height
  );

  const width = image.width * scale;
  const height = image.height * scale;

  const contained: ImageBox = {
    height,
    left: (container.width - width) / 2,
    top: (container.height - height) / 2,
    width,
  };

  return Option.some(contained);
};

const clampToUnit = (value: number) => Math.min(1, Math.max(0, value));

// Container-relative tap → normalized image point. Taps on the letterbox or
// outside the container are `none` (rejected, never clamped). The image's own
// edges count as inside; only float error past them is clamped.
export const toNormalizedPoint = (tap: ScreenPoint, box: ImageBox) => {
  const x = (tap.x - box.left) / box.width;
  const y = (tap.y - box.top) / box.height;
  const edgeTolerance = 1e-9;

  const isOnImage =
    x >= -edgeTolerance &&
    x <= 1 + edgeTolerance &&
    y >= -edgeTolerance &&
    y <= 1 + edgeTolerance;

  if (!isOnImage) {
    return Option.none<NormalizedPoint>();
  }

  const point: NormalizedPoint = { x: clampToUnit(x), y: clampToUnit(y) };

  return Option.some(point);
};

// Normalized image point → container-relative position, for drawing markers.
export const toScreenPoint = (point: NormalizedPoint, box: ImageBox) =>
  ({
    x: box.left + point.x * box.width,
    y: box.top + point.y * box.height,
  }) satisfies ScreenPoint;

// Normalized region → container-relative box, for drawing region borders.
export const toScreenRect = (rect: NormalizedRect, box: ImageBox) =>
  ({
    height: rect.height * box.height,
    left: box.left + rect.x * box.width,
    top: box.top + rect.y * box.height,
    width: rect.width * box.width,
  }) satisfies ImageBox;

// Edges are inclusive, so a tap exactly on a border hits the region.
export const rectContains = (rect: NormalizedRect, point: NormalizedPoint) =>
  point.x >= rect.x &&
  point.x <= rect.x + rect.width &&
  point.y >= rect.y &&
  point.y <= rect.y + rect.height;

export interface Region<Id> {
  readonly id: Id;
  readonly rect: NormalizedRect;
}

// The region a tap selects. Overlaps (and shared edges) go to the region listed
// last, the one drawn on top. `none` is a valid "no target" answer, not an error.
export const hitTest = <Id>(
  regions: readonly Region<Id>[],
  point: NormalizedPoint
) => {
  // Last match wins; a plain loop (not `findLast`) so ES2022 targets compile.
  let hit: Option.Option<Id> = Option.none();

  for (const region of regions) {
    if (rectContains(region.rect, point)) {
      hit = Option.some(region.id);
    }
  }

  return hit;
};
