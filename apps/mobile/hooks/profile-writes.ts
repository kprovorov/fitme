import type { QueryClient } from "@tanstack/react-query";

import { useProfileQuery } from "~/hooks/queries/profiles";
import type { Profile } from "~/hooks/queries/profiles";
import { rememberWriteStarter, seedWriteAnswer } from "~/lib/write-answers";
import type { WriteStarter } from "~/lib/write-answers";

/**
 * The Profile query shows a write's answer as is: no second read, unless
 * something newer landed in it since the write started (a unit switch that
 * finished meanwhile), when it's read again instead (`seedWriteAnswer`).
 */
export const seedProfile = (
  client: QueryClient,
  profile: Profile,
  starter: WriteStarter | undefined
) =>
  seedWriteAnswer(client, starter, {
    answer: profile,
    queryKey: useProfileQuery.getKey(),
  });

/** A Profile write's `onMutate`: the starter `seedProfile` checks against. */
export const rememberProfileWrite = (
  _variables: unknown,
  { client }: { client: QueryClient }
) => rememberWriteStarter(client, [useProfileQuery.getKey()]);
