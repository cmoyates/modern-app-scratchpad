import { Config } from "effect";

// The repository the factory works on, `FACTORY_REPOSITORY` as `owner/name`.
export const repositoryConfig = Config.String("FACTORY_REPOSITORY").pipe(
  Config.map((value) => {
    const [owner = "", name = ""] = value.split("/");

    return { name, owner };
  })
);
