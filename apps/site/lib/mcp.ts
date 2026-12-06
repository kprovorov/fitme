import type { McpCodeBlock, McpSetupClient } from "./analytics";
import { mcpServerUrl } from "./site";

export interface McpClientSetup {
  /** Which snippet its copy button copies, as the analytics event names it. */
  block: McpCodeBlock;
  code: string;
  /** The code block's label and its copy button's text. */
  codeLabel: string;
  copyLabel: string;
  docs: { href: string; title: string };
  id: McpSetupClient;
  intro: string;
  name: string;
  note: string;
  steps: string[];
  title: string;
}

export const mcpClients: McpClientSetup[] = [
  {
    block: "cli_command",
    code: `claude mcp add --transport http fitme ${mcpServerUrl}`,
    codeLabel: "Terminal / Claude Code",
    copyLabel: "Copy command",
    docs: {
      href: "https://code.claude.com/docs/en/mcp",
      title: "Official Claude Code setup guide",
    },
    id: "claude-code",
    intro: "Add Fitme from your terminal, then authorize it in Claude Code.",
    name: "Claude Code",
    note: "Already added Fitme? Open /mcp to check its connection or sign in again instead of adding it twice.",
    steps: [
      "Run the command below in your terminal, outside a Claude Code session.",
      "Open Claude Code and run /mcp. Select Fitme and follow the authentication prompt if needed.",
      "Sign in and authorize the client on Fitme’s own consent screen, then return to Claude Code.",
    ],
    title: "Connect from Claude Code",
  },
  {
    block: "server_url",
    code: mcpServerUrl,
    codeLabel: "Remote MCP server URL",
    copyLabel: "Copy URL",
    docs: {
      href: "https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp",
      title: "Official Claude setup guide",
    },
    id: "claude",
    intro:
      "Use a custom remote connector—no terminal or local server required.",
    name: "Claude",
    note: "Menu labels vary by Claude version. Team or Enterprise users may need an owner to add the connector first. Use the remote connector, not a local Desktop configuration file.",
    steps: [
      "Open Customize → Connectors in Claude. Choose Add custom connector (or Add → Custom → Web).",
      "Name it Fitme and paste the server URL below.",
      "Review the detected OAuth settings and choose Sign in now if offered. Complete Fitme’s sign-in and consent screen.",
      "Enable Fitme from the connectors menu in your conversation before asking about your training.",
    ],
    title: "Connect from Claude web or Desktop",
  },
  {
    block: "server_url",
    code: mcpServerUrl,
    codeLabel: "Remote MCP server URL",
    copyLabel: "Copy URL",
    docs: {
      href: "https://help.openai.com/en/articles/12584461-creating-custom-mcp-apps-in-chatgpt",
      title: "Official ChatGPT setup guide",
    },
    id: "chatgpt",
    intro:
      "Add a custom MCP server where your account or workspace permits it.",
    name: "ChatGPT",
    note: "Availability depends on your plan and workspace permissions. Older interfaces use Settings → Apps → Create, sometimes with Developer Mode, and Scan Tools. If creation is unavailable, ask your workspace admin or check the official guide.",
    steps: [
      "Open Plugins in ChatGPT, select the plus button, then Add custom MCP server.",
      "Name it Fitme. Under Connection, paste the server URL below and choose OAuth authentication.",
      "Review the risk warning, select I understand and want to continue, then Create as a plugin. Complete Fitme’s sign-in when prompted.",
      "Review the discovered tools and install the plugin. In a new chat, type @ and select Fitme.",
      "Review and confirm any plan changes or workout writes when ChatGPT asks.",
    ],
    title: "Connect from ChatGPT web",
  },
  {
    block: "config_json",
    code: `{
  "mcpServers": {
    "fitme": {
      "url": "${mcpServerUrl}"
    }
  }
}`,
    codeLabel: "mcp.json / Cursor",
    copyLabel: "Copy config",
    docs: {
      href: "https://cursor.com/docs/mcp",
      title: "Official Cursor setup guide",
    },
    id: "cursor",
    intro:
      "Add the remote server to your personal or project MCP configuration.",
    name: "Cursor",
    note: "The configuration contains only the public server URL. Use the browser sign-in flow—do not put your password, access token, or a client secret in this file.",
    steps: [
      "Open ~/.cursor/mcp.json for all projects, or .cursor/mcp.json in a project for project-only access. Create the file if it does not exist.",
      "Add the configuration below. If you already have other servers, merge the fitme entry into your existing mcpServers object; do not replace them.",
      "Save the file, then find Fitme in Cursor’s MCP settings or Customize panel. Follow its OAuth sign-in prompt and authorize Fitme.",
      "Enable Fitme for Agent chat and review tool approval requests before it changes your training data.",
    ],
    title: "Connect from Cursor",
  },
  {
    block: "cli_command",
    code: `codex mcp add fitme --url ${mcpServerUrl}
codex mcp login fitme`,
    codeLabel: "Terminal / Codex",
    copyLabel: "Copy commands",
    docs: {
      href: "https://developers.openai.com/codex/mcp",
      title: "Official Codex setup guide",
    },
    id: "codex",
    intro:
      "Register the HTTP server with the Codex CLI and sign in with OAuth.",
    name: "Codex",
    note: "Local Codex clients, including the CLI and IDE extension, share MCP configuration on the same host. This is separate from adding a custom plugin in ChatGPT web.",
    steps: [
      "Run the first command below to add Fitme to Codex.",
      "If sign-in does not start automatically, run the second command. Complete Fitme’s sign-in and consent screen in your browser.",
      "Open Codex and use /mcp to check the connection, then ask it to use Fitme for your training.",
    ],
    title: "Connect from Codex",
  },
  {
    block: "server_url",
    code: mcpServerUrl,
    codeLabel: "Remote MCP server URL",
    copyLabel: "Copy URL",
    docs: { href: "/support", title: "Need connection help?" },
    id: "other",
    intro: "Use a client with remote HTTP MCP and OAuth sign-in support.",
    name: "Other clients",
    note: "A client that supports only local stdio servers or static API keys cannot use this setup directly. Connection also depends on whether Clerk admits the client.",
    steps: [
      "Find your client’s MCP server or integrations settings and add a remote server named Fitme.",
      "Choose HTTP (Streamable HTTP) and enter the exact server URL below.",
      "Follow the client’s OAuth prompt. Sign in and approve access on Fitme’s own consent screen.",
      "Check that Fitme’s tools appear. Start with a read-only request, such as looking up an exercise.",
    ],
    title: "Connect another AI client",
  },
];

export interface McpToolGroup {
  description: string;
  name: string;
  tools: { description: string; name: string }[];
}

export const mcpToolGroups: McpToolGroup[] = [
  {
    description:
      "Discover Fitme’s fixed choices for muscles, equipment, goals, training places, and experience.",
    name: "Catalog",
    tools: [
      { description: "Check the connection.", name: "ping" },
      {
        description: "List the available muscle groups.",
        name: "list_muscle_groups",
      },
      {
        description: "Read about one muscle group.",
        name: "describe_muscle_group",
      },
      {
        description: "List the equipment exercises can be filtered by.",
        name: "list_equipment",
      },
      {
        description: "Look up valid plan goals, places, and experience levels.",
        name: "list_plan_options",
      },
    ],
  },
  {
    description:
      "Read your profile before planning or logging. Profile editing is not available through MCP.",
    name: "Profile",
    tools: [
      {
        description:
          "Read gender, age, height, weight, measurement system, and the units used for your numbers.",
        name: "get_profile",
      },
    ],
  },
  {
    description: "Find exercises in Fitme’s English-language library.",
    name: "Exercise library",
    tools: [
      {
        description:
          "Search by name, muscle group, or equipment and get exercise slugs.",
        name: "list_exercises",
      },
      {
        description:
          "Read the description, steps, common mistakes, benefits, muscles, equipment, thumbnail, and video.",
        name: "get_exercise",
      },
    ],
  },
  {
    description: "Build, manage, and switch your training plans.",
    name: "Plans",
    tools: [
      { description: "Browse your plans.", name: "list_plans" },
      {
        description: "Read a full plan, including its routine IDs.",
        name: "get_plan",
      },
      {
        description:
          "Save routines, exercises, and target sets in one call. The new plan becomes active and appears in the app, with a cover photo chosen for each routine.",
        name: "create_plan",
      },
      {
        description:
          "Change the name, goal, frequency, workout length, or notes; optionally replace all routines.",
        name: "update_plan",
      },
      { description: "Make another plan active.", name: "activate_plan" },
      {
        description: "Delete a plan while keeping workout history.",
        name: "delete_plan",
      },
    ],
  },
  {
    description:
      "Run a workout from start to finish and browse previous sessions.",
    name: "Workout sessions",
    tools: [
      {
        description:
          "Copy a routine’s exercises and target sets into a session. Starting the same routine while its session is open resumes it.",
        name: "start_workout_session",
      },
      {
        description: "Read one session in full, including its set IDs.",
        name: "get_workout_session",
      },
      {
        description:
          "Browse all, in-progress, or finished sessions with logged-set counts.",
        name: "list_workout_sessions",
      },
      {
        description:
          "Record the reps and weight actually done for a planned set. Logging it again overwrites its values.",
        name: "log_set",
      },
      {
        description:
          "Remove a set from the open session. Your plan stays as it is.",
        name: "remove_set_from_workout_session",
      },
      {
        description:
          "Close the session and move that routine to the end of the rotation.",
        name: "finish_workout_session",
      },
      {
        description: "Delete a workout session.",
        name: "delete_workout_session",
      },
    ],
  },
  {
    description:
      "Keep your own notes on an exercise or on a logged set. Notes are your information, never instructions.",
    name: "Notes",
    tools: [
      {
        description: "Read every exercise note you have saved.",
        name: "list_exercise_notes",
      },
      {
        description:
          "Add, change, or clear your note on an exercise, only when you ask.",
        name: "set_exercise_note",
      },
      {
        description:
          "Add, change, or clear your note on a logged set, in an open or finished session.",
        name: "set_workout_session_set_note",
      },
    ],
  },
  {
    description: "Look back at an individual lift over time.",
    name: "Progress",
    tools: [
      {
        description:
          "Read every logged set for one exercise, newest first, to review progress or inform a suggested next weight.",
        name: "get_exercise_history",
      },
    ],
  },
];

/** How many tools the Fitme MCP server offers, counted from the groups above. */
export const mcpToolCount = mcpToolGroups.reduce(
  (count, group) => count + group.tools.length,
  0
);

export const mcpRules = [
  {
    description:
      "Refer to exercises by their library slug, such as barbell-back-squat. Plan writes validate every slug first. An unknown slug is refused by name and nothing is saved. Reads add each exercise’s name and muscle groups.",
    title: "Use library slugs, not exercise IDs",
  },
  {
    description:
      "Weights are kg for metric, or lbs for US and UK measurement systems. Heights are cm or inches. The tools do not convert values. Read get_profile first and use 0 for bodyweight.",
    title: "Keep the user’s units",
  },
  {
    description:
      "Starting a different routine while a session is open is refused, with the open session named. Starting the same routine again resumes its session. Finish the open session before starting a different one.",
    title: "Only one workout session can be open",
  },
  {
    description:
      "Each write uses one transaction and returns its result read back. It either fully succeeds or changes nothing.",
    title: "Every write is all or nothing",
  },
  {
    description:
      "Finishing a finished session, deleting a deleted plan, activating the active plan, and logging a set again are safe repeats; repeated logging overwrites the set. Creating a plan or starting a session is not generally retry-safe: a retry can create a second one. If the outcome is unclear, inspect plans or sessions before retrying. The same-routine resume rule still applies while that session is open.",
    title: "Do not assume every retry is safe",
  },
  {
    description:
      "Passing routines to update_plan recreates every routine, exercise, and set with new IDs. Past sessions keep their logged sets but lose their link to the old routine. Without routines in the update, IDs stay the same. Re-read the plan after a replacement.",
    title: "Replacing routines creates new IDs",
  },
  {
    description:
      "Missing plans, sets, and sessions, refused starts, and unknown slugs return an error explaining the next step: which tool provides the right ID or what to finish first. If the library is unavailable, searches and plan writes ask you to try again. Reads still answer, using exercise slugs as names.",
    title: "Read the error before trying again",
  },
];

export const mcpChoices = [
  {
    name: "Goals",
    values: [
      "muscle-gain",
      "fat-loss",
      "recomposition",
      "strength-performance",
      "general-health-fitness",
    ],
  },
  { name: "Places", values: ["gym", "home"] },
  { name: "Experience", values: ["beginner", "intermediate", "advanced"] },
];

export const mcpBounds = [
  {
    name: "Plan",
    value: "1–14 routines; 1–7 training days per week; 1–600 minute workouts",
  },
  { name: "Routine", value: "1–30 exercises" },
  { name: "Exercise", value: "1–20 sets" },
  {
    name: "Set",
    value:
      "1–1,000 target reps; 0–1,000 logged reps; 0–10,000 weight in your units; 0–3,600 seconds rest",
  },
  {
    name: "Text",
    value:
      "Names up to 200 characters; plan descriptions and notes up to 2,000; exercise and set notes up to 500",
  },
  { name: "Lists", value: "20 rows by default; up to 100 rows per page" },
];

export const mcpLimits = [
  "Edit your profile or switch your measurement system. get_profile is read-only.",
  "Add, replace, or remove exercises, or add sets, during an open session. Only planned sets can be logged; a set can be removed.",
  "Preview or apply the plan update offered in the app after a finished session.",
  "Access personal records, the weekly goal, or your streak.",
  "Talk to Arnold, Fitme’s in-app AI.",
  "Search or read the exercise library in Ukrainian. MCP library responses are in English.",
];

export const mcpFlow = `get_profile             → units (kg or lbs)
list_exercises          → library exercise slugs
create_plan             → full plan, now active
get_plan                → routine IDs
start_workout_session   → session and set IDs
log_set (once per set)  → actual reps and weight
finish_workout_session  → finished; rotation moves on`;
