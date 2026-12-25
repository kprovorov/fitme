import { router, useNavigation } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router";
import type { ParamListBase } from "expo-router/react-navigation";
import { useEffect } from "react";

import { getClerk } from "~/lib/clerk";
import { PROFILE_SAVED } from "~/lib/onboarding-flow";

/** The User "Your profile is saved" is still to be shown to, in memory only. */
let waitingFor: string | null = null;

/** Has the tabs open "Your profile is saved" for `userId` as they appear. */
export const showProfileSaved = (userId: string) => {
  waitingFor = userId;
};

/** Whether it's still to be shown to the User signed in now, once. */
const takeProfileSaved = (): boolean => {
  const userId = waitingFor;
  waitingFor = null;

  return userId !== null && getClerk().user?.id === userId;
};

/**
 * Opens "Your profile is saved" over the tabs, once, when onboarding has asked
 * for it (`showProfileSaved`), called by their layout. Not pushed as
 * onboarding closes: iOS drops a sheet presented while another one, the promo
 * code sheet, is still closing, and the root stack then shows no sheet at all
 * until the app is opened again. The tabs' own transition ends once onboarding
 * is gone. Nobody else who signed in meanwhile sees it.
 */
export const useProfileSavedSheet = () => {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();

  useEffect(() => {
    const openSheet = ({ data }: { data: { closing: boolean } }) => {
      if (!data.closing && takeProfileSaved()) {
        router.push(PROFILE_SAVED);
      }
    };

    navigation.addListener("transitionEnd", openSheet);

    return () => {
      navigation.removeListener("transitionEnd", openSheet);
    };
  }, [navigation]);
};
