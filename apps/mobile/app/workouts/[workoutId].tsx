import { useLocalSearchParams } from "expo-router";

import WorkoutScreen from "~/components/workouts/workout-screen";

const WorkoutRoute = () => {
  const { workoutId } = useLocalSearchParams<{
    workoutId: string;
  }>();

  return <WorkoutScreen workoutId={workoutId} />;
};

export default WorkoutRoute;
