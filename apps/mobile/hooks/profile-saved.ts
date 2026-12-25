import { router, useNavigation } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router";
import type { ParamListBase } from "expo-router/react-navigation";
import { useEffect } from "react";

import { getClerk } from "~/lib/clerk";
import { PROFILE_SAVED } from "~/lib/onboarding-flow";
import { takeProfileSaved } from "~/lib/onboarding-way-out";

/**
 * Opens "Your profile is saved" over the tabs, once, when onboarding has asked
 * for it (`showProfileSaved`), called by their layout. Not pushed as
 * onboarding closes: iOS drops a sheet presented while another one, the promo
 * code sheet, is still closing, and the root stack then shows no sheet at all
 * until the app is opened again. The tabs' own transition ends once onboarding
 * is gone.
 */
export const useProfileSavedSheet = () => {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();

  useEffect(() => {
    const openSheet = ({ data }: { data: { closing: boolean } }) => {
      if (!data.closing && takeProfileSaved(getClerk().user?.id)) {
        router.push(PROFILE_SAVED);
      }
    };

    navigation.addListener("transitionEnd", openSheet);

    return () => {
      navigation.removeListener("transitionEnd", openSheet);
    };
  }, [navigation]);
};
