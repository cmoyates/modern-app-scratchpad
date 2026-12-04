// The live session screen's frame, for both roles: a bar on top, the
// stimulus, and two video tiles that never overlap it (filled by #32). In
// portrait the tiles sit in a row under the image; in landscape, in a column
// beside it. Fills the viewport (`dvh`, so mobile browser bars don't hide it).
import type { ReactNode } from "react";

interface SessionLayoutProps {
  // Status and title, top.
  readonly header: ReactNode;
  readonly stage: ReactNode;
  // Names of the two tiles: this screen's own camera, then the other side's.
  readonly tiles: readonly [string, string];
  // Controls, bottom (the presenter's); absent for the viewer.
  readonly footer?: ReactNode;
}

const VideoTile = ({ label }: { label: string }) => (
  <figure className="bg-muted text-muted-foreground flex aspect-video min-w-0 flex-1 items-center justify-center rounded-lg text-xs landscape:flex-none">
    <figcaption>{label}</figcaption>
  </figure>
);

export const SessionLayout = ({
  footer,
  header,
  stage,
  tiles,
}: SessionLayoutProps) => (
  <div className="bg-background flex h-dvh flex-col">
    <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-2">
      {header}
    </header>
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 landscape:flex-row">
      <main className="min-h-0 min-w-0 flex-1">{stage}</main>
      <aside
        aria-label="Video"
        className="flex shrink-0 gap-2 landscape:w-40 landscape:flex-col lg:landscape:w-64"
      >
        <VideoTile label={tiles[0]} />
        <VideoTile label={tiles[1]} />
      </aside>
    </div>
    {footer === undefined ? null : (
      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t px-3 py-2">
        {footer}
      </footer>
    )}
  </div>
);
