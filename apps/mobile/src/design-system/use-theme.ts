import { themes } from "@repo/design-tokens/theme";
import { useColorScheme } from "nitro-ui-renderer";

// The shared semantic variables, resolved for the current color scheme.
export const useTheme = () => themes[useColorScheme()];
