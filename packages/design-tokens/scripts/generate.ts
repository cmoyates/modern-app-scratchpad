import { writeFile } from "node:fs/promises";

import { tokensCss } from "../src/css";

await writeFile(new URL("../tokens.css", import.meta.url), tokensCss());
