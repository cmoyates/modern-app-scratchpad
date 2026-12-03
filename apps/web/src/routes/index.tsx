import {
  Await,
  Link,
  createFileRoute,
  getRouteApi,
} from "@tanstack/react-router";

import { getNoteStats, listNotes } from "../server/notes.functions";

const routeApi = getRouteApi("/");
const recentNotesLimit = 3;

const HomePage = () => {
  const { recentNotes, deferredStats } = routeApi.useLoaderData();

  return (
    <main>
      <h1>Modern App Scratchpad</h1>

      <h2>Stats</h2>
      <Await promise={deferredStats} fallback={<p>Streaming stats…</p>}>
        {(stats) => (
          <p>
            {stats.total} notes (computed {stats.generatedAt})
          </p>
        )}
      </Await>

      <h2>Recent notes</h2>
      {recentNotes.length === 0 ? (
        <p>
          None yet. <Link to="/notes">Add one</Link>.
        </p>
      ) : (
        <ul>
          {recentNotes.map((note) => (
            <li key={note.id}>{note.title}</li>
          ))}
        </ul>
      )}
    </main>
  );
};

// SSR mode: full (default). Recent notes render in the first HTML chunk; the
// slow stats promise is left unawaited so it streams in afterwards.
export const Route = createFileRoute("/")({
  component: HomePage,
  loader: async () => {
    const deferredStats = getNoteStats();
    const recentNotes = await listNotes({ data: { sort: "newest" } });

    return {
      deferredStats,
      recentNotes: recentNotes.slice(0, recentNotesLimit),
    };
  },
});
