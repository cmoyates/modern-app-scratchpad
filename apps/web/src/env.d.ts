// Exposed to the client by `envPrefix` in vite.config.ts.
interface ImportMetaEnv {
  readonly POSTHOG_PROJECT_TOKEN?: string;
  /** The commit `alchemy.run.ts` stamps at deploy (`define` in vite.config.ts). */
  readonly SERVICE_VERSION?: string;
}
