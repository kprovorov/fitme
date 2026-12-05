export interface Plugin {
  description: string;
  /** The listing on the AI platform; none while the plugin is coming soon. */
  href?: string;
  icon: string;
  name: string;
}

export const plugins: Plugin[] = [
  {
    description:
      "Bring your Fitme plans and workout history into your ChatGPT conversation.",
    href: "https://chatgpt.com/plugins/plugin_asdk_app_6ae888d064448191b95d1a86fa19bc0e",
    icon: "/plugins/chatgpt.svg",
    name: "ChatGPT",
  },
  {
    description:
      "Connect your Fitme account through Claude’s directory and talk about your training.",
    href: "https://claude.ai/directory/fitme",
    icon: "/plugins/claude.svg",
    name: "Claude",
  },
  {
    description:
      "A Fitme connection for Grok is on the way. It is not available to connect yet.",
    icon: "/plugins/grok.svg",
    name: "Grok bot",
  },
];
