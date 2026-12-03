import { tokensCss } from "../src/css";

await Bun.write(new URL("../tokens.css", import.meta.url), tokensCss());
