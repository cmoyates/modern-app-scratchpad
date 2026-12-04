// The assessment image with its regions and taps, shared by both screens.
// Taps become normalized image points through the shared geometry (#25): a
// tap on the letterbox sends nothing. Overlays are placed in CSS pixels from
// the rendered image box, so they track any size and orientation.
import {
  renderedImageBox,
  toNormalizedPoint,
  toScreenPoint,
  toScreenRect,
} from "@repo/domain/assessment-geometry";
import type {
  ImageBox,
  NormalizedPoint,
  NormalizedRect,
  Size,
} from "@repo/domain/assessment-geometry";
import { cn } from "cn";
import { Option } from "effect";
import { useEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";

interface StageRegion {
  readonly rect: NormalizedRect;
  // `selected`: holds the current answer (green on both screens).
  readonly look: "idle" | "selected";
}

export interface StageMarker {
  readonly id: string;
  readonly point: NormalizedPoint;
  // Who entered it, e.g. "P" or "V".
  readonly label: string;
  // `answer`: the latest tap, the question's answer; `earlier`: replaced.
  readonly look: "answer" | "earlier";
}

interface StimulusStageProps {
  // Signed; never log it. `null` while it's on its way.
  readonly imageUrl: string | null;
  readonly regions: readonly StageRegion[];
  readonly markers?: readonly StageMarker[];
  // Absent: read-only (no taps).
  readonly onTap?: (point: NormalizedPoint) => void;
}

const noMarkers: readonly StageMarker[] = [];

const useElementSize = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ height: 0, width: 0 });

  useEffect(() => {
    const element = ref.current;

    if (element === null) {
      return;
    }

    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) {
        const { height, width } = entry.contentRect;
        setSize({ height, width });
      }
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, []);

  return { ref, size };
};

const Region = ({ box, region }: { box: ImageBox; region: StageRegion }) => {
  const { height, left, top, width } = toScreenRect(region.rect, box);

  return (
    <div
      className={cn(
        "pointer-events-none absolute top-(--region-top) left-(--region-left) h-(--region-height) w-(--region-width) rounded-sm",
        region.look === "selected"
          ? "border-selection bg-selection/20 ring-background border-4 ring-1"
          : "border-border border"
      )}
      data-look={region.look}
      style={{
        "--region-height": `${height}px`,
        "--region-left": `${left}px`,
        "--region-top": `${top}px`,
        "--region-width": `${width}px`,
      }}
    />
  );
};

const Marker = ({ box, marker }: { box: ImageBox; marker: StageMarker }) => {
  const { x, y } = toScreenPoint(marker.point, box);

  return (
    <span
      className={cn(
        "pointer-events-none absolute top-(--marker-y) left-(--marker-x) flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xs font-semibold",
        marker.look === "answer"
          ? "bg-primary text-primary-foreground"
          : "bg-background/80 text-muted-foreground ring-border ring-1"
      )}
      data-look={marker.look}
      style={{ "--marker-x": `${x}px`, "--marker-y": `${y}px` }}
    >
      {marker.label}
    </span>
  );
};

const Overlays = ({
  box,
  markers,
  regions,
}: {
  box: ImageBox;
  markers: readonly StageMarker[];
  regions: readonly StageRegion[];
}) => (
  <>
    {regions.map((region, index) => (
      // Regions have no ids on the viewer's side; drawing order is stable
      // for a question.
      // oxlint-disable-next-line react/no-array-index-key -- regions are positional for the viewer
      <Region box={box} key={index} region={region} />
    ))}
    {markers.map((marker) => (
      <Marker box={box} key={marker.id} marker={marker} />
    ))}
  </>
);

interface LoadedImage {
  readonly url: string;
  readonly size: Size;
}

export const StimulusStage = ({
  imageUrl,
  markers = noMarkers,
  onTap,
  regions,
}: StimulusStageProps) => {
  const { ref, size } = useElementSize();
  // The image's own size once loaded (after EXIF rotation, as displayed),
  // for the URL it was loaded from: a new image has none until it loads.
  const [loaded, setLoaded] = useState<LoadedImage | null>(null);

  const box =
    loaded !== null && loaded.url === imageUrl
      ? Option.getOrNull(renderedImageBox(size, loaded.size, "contain"))
      : null;

  // Primary pointer only, one tap per release: a second finger or a right
  // click sends nothing.
  const handlePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!(onTap && box && event.isPrimary && event.button === 0)) {
      return;
    }

    const bounds = event.currentTarget.getBoundingClientRect();

    const tap = {
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    };

    const point = toNormalizedPoint(tap, box);

    if (Option.isSome(point)) {
      onTap(point.value);
    }
  };

  return (
    // A pointer surface, not a control: the answer is where the image is
    // touched, which no button or key stands for.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- a tap's position on the image is the answer
    <div
      className={cn(
        "relative size-full touch-none overflow-hidden select-none [-webkit-touch-callout:none]",
        onTap ? "cursor-crosshair" : null
      )}
      data-testid="stimulus-stage"
      onPointerUp={handlePointerUp}
      ref={ref}
    >
      {imageUrl === null ? null : (
        <img
          alt="Assessment"
          className="pointer-events-none absolute inset-0 size-full object-contain"
          draggable={false}
          onLoad={(event) => {
            setLoaded({
              size: {
                height: event.currentTarget.naturalHeight,
                width: event.currentTarget.naturalWidth,
              },
              url: imageUrl,
            });
          }}
          src={imageUrl}
        />
      )}
      {box === null ? null : (
        <Overlays box={box} markers={markers} regions={regions} />
      )}
    </div>
  );
};
