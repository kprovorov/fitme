import { useLocalSearchParams } from "expo-router";

import WorkoutScreen from "~/components/workouts/workout-screen";

const PlanWorkoutRoute = () => {
  const { workoutId } = useLocalSearchParams<{ workoutId: string }>();

  return <WorkoutScreen workoutId={workoutId} />;
};

export default PlanWorkoutRoute;
