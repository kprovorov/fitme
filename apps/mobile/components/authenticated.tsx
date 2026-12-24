import { useAuth } from "@clerk/expo";
import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { signedOutStart } from "~/lib/new-onboarding";

interface AuthenticatedProps {
  children: React.ReactNode;
}

const Authenticated = ({ children }: AuthenticatedProps) => {
  const { isLoaded, isSignedIn } = useAuth();

  if (!isLoaded) {
    return (
      <View className="flex-1 items-center justify-center">
        <ActivityIndicator colorClassName="accent-foreground" size="large" />
      </View>
    );
  }

  if (!isSignedIn) {
    return <Redirect href={signedOutStart()} />;
  }

  return children;
};

export default Authenticated;
