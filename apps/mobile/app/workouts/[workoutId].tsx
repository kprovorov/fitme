import { useLocalSearchParams } from "expo-router";

import WorkoutSessionScreen from "~/components/workout-sessions/workout-session-screen";

const WorkoutSessionRoute = () => {
  const { workoutId } = useLocalSearchParams<{
    workoutId: string;
  }>();

  return <WorkoutSessionScreen sessionId={workoutId} />;
};

export default WorkoutSessionRoute;
