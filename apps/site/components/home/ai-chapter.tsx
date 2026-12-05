import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { Phone } from "@/components/phone";
import { mcpServerUrl } from "@/lib/site";

import { ChapterHead } from "./chapter-head";

/**
 * A plugin card's phone: the AI app's chat with an example request. It shows
 * ChatGPT or Claude, not Fitme, so it stays drawn rather than captured.
 */
const PluginChat = ({
  icon,
  name,
  request,
}: {
  icon: string;
  name: string;
  request: string;
}) => (
  <Phone>
    <div className="phone-status">
      <span className="phone-time">09:41</span>
      <div aria-hidden="true" className="phone-status-icons">
        <svg
          aria-hidden="true"
          fill="currentColor"
          height="12"
          viewBox="0 0 24 24"
          width="18"
        >
          <rect height="6" rx="1" width="3" x="2" y="14" />
          <rect height="10" rx="1" width="3" x="7" y="10" />
          <rect height="14" rx="1" width="3" x="12" y="6" />
          <rect height="18" rx="1" width="3" x="17" y="2" />
        </svg>
      </div>
    </div>
    <div className="phone-body">
      <div className="phone-chat-head">
        <Image alt="" height={28} src={icon} width={28} />
        <span>{name}</span>
      </div>
      <div className="chat-bubble-light">{request}</div>
    </div>
  </Phone>
);

const PluginCard = ({
  avatar,
  children,
  title,
}: {
  avatar: ReactNode;
  children: ReactNode;
  title: string;
}) => (
  <article className="card card-plugin">
    <div aria-hidden="true" className="plugin-avatar">
      {avatar}
    </div>
    <h2 className="card-title">
      <Link href="/plugins">{title}</Link>
    </h2>
    {children}
  </article>
);

const mcpClients: { icon: ReactNode; name: string }[] = [
  {
    icon: (
      <svg
        aria-hidden="true"
        fill="none"
        height="20"
        stroke="currentColor"
        strokeWidth="1.75"
        viewBox="0 0 24 24"
        width="20"
      >
        <circle cx="12" cy="12" r="8" />
        <path d="M12 4v16M4 12h16" />
      </svg>
    ),
    name: "ChatGPT",
  },
  {
    icon: (
      <svg
        aria-hidden="true"
        fill="currentColor"
        height="20"
        viewBox="0 0 24 24"
        width="20"
      >
        <polygon points="12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9 12 2" />
      </svg>
    ),
    name: "Cursor",
  },
  {
    icon: (
      <svg
        aria-hidden="true"
        fill="none"
        height="20"
        stroke="currentColor"
        strokeWidth="1.75"
        viewBox="0 0 24 24"
        width="20"
      >
        <path d="M12 3a9 9 0 1 0 9 9" />
        <path d="M12 7a5 5 0 1 0 5 5" />
      </svg>
    ),
    name: "Codex",
  },
  {
    icon: (
      <svg
        aria-hidden="true"
        fill="none"
        height="20"
        stroke="currentColor"
        strokeWidth="1.75"
        viewBox="0 0 24 24"
        width="20"
      >
        <polygon points="12 3 21 19 3 19" />
      </svg>
    ),
    name: "Claude",
  },
];

const AiChapter = () => (
  <section className="chapter" id="ai">
    <ChapterHead
      note="USE FITME WITH CHATGPT, CLAUDE, OR ANY AI TOOL YOU ALREADY USE—GET WORKOUT HELP ANYWHERE."
      tag="BRING YOUR FAVORITE AI."
      title="AI INTEGRATION"
    />

    <div className="card-grid">
      <PluginCard
        avatar={
          <svg
            aria-hidden="true"
            fill="none"
            height="20"
            stroke="currentColor"
            strokeWidth="1.75"
            viewBox="0 0 24 24"
            width="20"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M8 12h8M12 8v8" />
          </svg>
        }
        title="ChatGPT Plugin"
      >
        <p className="card-body">
          Connect Fitme inside ChatGPT to get workout suggestions, plan
          adjustments, and training guidance.
        </p>
        <div className="card-phone-wrap">
          <PluginChat
            icon="/plugins/chatgpt.svg"
            name="ChatGPT"
            request="Build me a 3-day gym plan to gain muscle."
          />
        </div>
      </PluginCard>

      <PluginCard
        avatar={
          <svg
            aria-hidden="true"
            fill="none"
            height="20"
            stroke="currentColor"
            strokeWidth="1.75"
            viewBox="0 0 24 24"
            width="20"
          >
            <polygon points="12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9 12 2" />
          </svg>
        }
        title="Claude Plugin"
      >
        <p className="card-body">
          Use Fitme with Claude to chat about your plan, ask for modifications,
          and stay accountable.
        </p>
        <div className="card-phone-wrap">
          <PluginChat
            icon="/plugins/claude.svg"
            name="Claude"
            request="Suggest a modification to today’s workout."
          />
        </div>
      </PluginCard>
    </div>

    <article className="card card-dark card-full">
      <h2 className="card-title">
        <Link href="/mcp">MCP Server</Link>
      </h2>
      <p className="card-body">
        Connect Fitme to any AI client via Model Context Protocol.
      </p>
      <p className="card-body">
        Read your workout history, pull your current plan, and get training
        insights from Claude, Cursor, or any MCP-compatible app.
      </p>
      <div className="mcp-endpoint">Endpoint: {new URL(mcpServerUrl).host}</div>

      <div className="mcp-models">
        {mcpClients.map((client) => (
          <div className="mcp-tile" key={client.name}>
            {client.icon}
            <span className="mcp-tile-label">{client.name}</span>
          </div>
        ))}
      </div>

      <div className="mcp-supports">
        Supports: <span>OAuth 2.1</span> <span>Streamable HTTP</span>
      </div>
    </article>

    <p className="closing-statement">
      Fitme works with the AI you already use.
      <br />
      Create a plan, train smarter, and adjust your workouts anytime—right from
      ChatGPT, Claude, or any MCP app.
    </p>
  </section>
);

export { AiChapter };
