import { useLocalSearchParams } from "expo-router";

import WorkoutSessionScreen from "~/components/workout-sessions/workout-session-screen";

const PlanWorkoutSessionRoute = () => {
  const { workoutId } = useLocalSearchParams<{ workoutId: string }>();

  return <WorkoutSessionScreen sessionId={workoutId} />;
};

export default PlanWorkoutSessionRoute;
