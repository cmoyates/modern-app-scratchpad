import { Linking, Platform } from "nitro-ui-core";
import {
  createBottomTabNavigator,
  NavigationContainer,
} from "nitro-ui-navigation";
import { Image, Text, useColorScheme, View } from "nitro-ui-renderer";

import exploreIcon from "./assets/icons/explore.svg";
import homeIcon from "./assets/icons/home.svg";
import logo from "./assets/logo.svg";
import { Button } from "./components/ui/button";

const Tab = createBottomTabNavigator();

const HomeScreen = () => {
  const colorScheme = useColorScheme();

  return (
    <View layout={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
      <Image
        image={logo}
        layout={{ width: 176, height: 80, marginBottom: 16 }}
      />
      <Text fontSize={28} color={colorScheme === "dark" ? "white" : "black"}>
        NitroUI
      </Text>
      <Text color={0x66_66_66_ff} layout={{ marginTop: 8 }}>
        Edit src/app.tsx to get started.
      </Text>
    </View>
  );
};

const openDocs = () => {
  Linking.openURL("https://nitro-ui.com").catch(console.error);
};

const ExploreScreen = () => (
  <View layout={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
    <Text color={0x66_66_66_ff}>Add screens in src/app.tsx.</Text>
    <Button onPress={openDocs} layout={{ marginTop: 16 }}>
      Read the docs
    </Button>
  </View>
);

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
