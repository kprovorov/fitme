import { rateLimitedFor } from "@fitme/api-client";
import { useTranslation } from "react-i18next";

import { ExerciseUnavailable } from "~/components/exercises/exercise-unavailable";

interface SessionUnavailableProps {
  /** The failed read's error: a 429 shows its wait instead of the line. */
  error: unknown;
  onRetry: () => void;
  /** The screen's own title: Couldn't Load Workout, or Couldn't Load Exercise. */
  title: string;
}

/**
 * A Workout Session screen's read failing with nothing to show, filling the
 * screen (Figma's Workout Summary Error frame, FIT-966): a warning symbol,
 * the screen's title, the connection line (or the wait, rate limited) and Try
 * Again. The Workout Summary, the Workout Session screen and the Workout
 * Session Exercise screen share it; the Progress card keeps its own inline
 * `SessionLoadError`.
 */
const SessionUnavailable = ({
  error,
  onRetry,
  title,
}: SessionUnavailableProps) => {
  const { t } = useTranslation();
  const waitSeconds = rateLimitedFor(error);

  return (
    <ExerciseUnavailable
      action={{ label: t("common.tryAgain"), onPress: onRetry }}
      message={
        waitSeconds === null
          ? t("exercise.checkConnection")
          : t("common.rateLimited", { seconds: waitSeconds })
      }
      symbol="exclamationmark.triangle"
      title={title}
    />
  );
};

export default SessionUnavailable;
