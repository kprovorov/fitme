import {
  equipment,
  equipmentToName,
  experienceLevels,
  getExperienceLevelLabel,
  getGoalLabel,
  getPlaceLabel,
  goals,
  muscleGroups,
  muscleGroupToName,
  places,
} from "@fitme/core";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import { asJson, READ_ONLY } from "./helpers.js";

interface ServerInfo {
  name: string;
  version: string;
}

/** Static catalog tools backed by `@fitme/core`; they read no User data. */
export const registerCatalogTools = (server: McpServer, info: ServerInfo) => {
  server.registerTool(
    "ping",
    {
      annotations: READ_ONLY,
      description: "Health check that returns the server name and version.",
      inputSchema: z.object({}),
      title: "Ping",
    },
    () => asJson({ name: info.name, ok: true, version: info.version })
  );

  server.registerTool(
    "list_muscle_groups",
    {
      annotations: READ_ONLY,
      description:
        "Lists every muscle group Fitme exercises can target; these ids are the ones an Exercise's `muscle_groups` and `secondary_muscle_groups` carry and list_exercises filters by.",
      inputSchema: z.object({}),
      title: "List muscle groups",
    },
    () =>
      asJson(muscleGroups.map((id) => ({ id, name: muscleGroupToName(id) })))
  );

  server.registerTool(
    "list_equipment",
    {
      annotations: READ_ONLY,
      description:
        "Lists every piece of Equipment a Fitme Exercise can need; `bodyweight` means the body is the load (a pull-up is `bodyweight` and `pull_up_bar`). These ids are the ones an Exercise's `equipment` carries and list_exercises filters by.",
      inputSchema: z.object({}),
      title: "List equipment",
    },
    () => asJson(equipment.map((id) => ({ id, name: equipmentToName(id) })))
  );

  server.registerTool(
    "list_plan_options",
    {
      annotations: READ_ONLY,
      description:
        "Lists the goals, training places and experience levels a Fitme plan can be generated with.",
      inputSchema: z.object({}),
      title: "List plan options",
    },
    () =>
      asJson({
        experienceLevels: experienceLevels.map((id) => ({
          id,
          label: getExperienceLevelLabel(id),
        })),
        goals: goals.map((id) => ({ id, label: getGoalLabel(id) })),
        places: places.map((id) => ({ id, label: getPlaceLabel(id) })),
      })
  );

  server.registerTool(
    "describe_muscle_group",
    {
      annotations: READ_ONLY,
      description: "Returns the display name for a muscle group id.",
      inputSchema: z.object({ muscleGroup: z.enum(muscleGroups) }),
      title: "Describe muscle group",
    },
    ({ muscleGroup }) =>
      asJson({ id: muscleGroup, name: muscleGroupToName(muscleGroup) })
  );
};
