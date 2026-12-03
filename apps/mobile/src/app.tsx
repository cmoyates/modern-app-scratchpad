import { fontSize, space } from "@repo/design-tokens/tokens";
import { Linking, Platform } from "nitro-ui-core";
import {
  createBottomTabNavigator,
  NavigationContainer,
} from "nitro-ui-navigation";
import { Image, Text, View } from "nitro-ui-renderer";

import exploreIcon from "./assets/icons/explore.svg";
import homeIcon from "./assets/icons/home.svg";
import logo from "./assets/logo.svg";
import { Button } from "./design-system/components/button";
import { useTheme } from "./design-system/use-theme";

const Tab = createBottomTabNavigator();

const HomeScreen = () => {
  const theme = useTheme();

  return (
    <View layout={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
      <Image
        image={logo}
        layout={{ width: 176, height: 80, marginBottom: space[4] }}
      />
      <Text
        fontSize={fontSize["2xl"]}
        color={theme.color["primary-foreground"]}
      >
        NitroUI
      </Text>
      <Text
        color={theme.color["secondary-foreground"]}
        layout={{ marginTop: space[2] }}
      >
        Edit src/app.tsx to get started.
      </Text>
    </View>
  );
};

const openDocs = () => {
  Linking.openURL("https://nitro-ui.com").catch(console.error);
};

const ExploreScreen = () => {
  const theme = useTheme();

  return (
    <View layout={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
      <Text color={theme.color["secondary-foreground"]}>
        Add screens in src/app.tsx.
      </Text>
      <Button onPress={openDocs} layout={{ marginTop: space[4] }}>
        Read the docs
      </Button>
    </View>
  );
};

export const App = () => (
  <NavigationContainer>
    <Tab.Navigator>
      <Tab.Screen
        name="Home"
        component={HomeScreen}
        options={{
          tabBarIcon: Platform.select({
            ios: { sfSymbol: "house" },
            android: homeIcon,
          }),
        }}
      />
      <Tab.Screen
        name="Explore"
        component={ExploreScreen}
        options={{
          tabBarIcon: Platform.select({
            ios: { sfSymbol: "safari" },
            android: exploreIcon,
          }),
        }}
      />
    </Tab.Navigator>
  </NavigationContainer>
);
