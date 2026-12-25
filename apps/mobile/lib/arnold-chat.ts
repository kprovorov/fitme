import type {
  ThreadMessage,
  ToolCallMessagePart,
} from "@assistant-ui/react-native";
import {
  arnoldErrorCodes,
  defaultAppLanguage,
  isAppLanguage,
} from "@fitme/core";
import type { ArnoldCardId, ArnoldClientContext } from "@fitme/core";
import type { ClientSessionState, SessionStreamEvent } from "eve/client";
import { getCalendars } from "expo-localization";
import { z } from "zod";

import { getSelectedArnoldModelId } from "~/lib/arnold-model";
import { forgetCountedProposals } from "~/lib/arnold-plan-proposals";
import {
  followSentAttachments,
  forgetSentAttachments,
} from "~/lib/arnold-sent-attachments";
import { resolveBackendUrl } from "~/lib/backend-url";
import { i18n } from "~/lib/i18n";
import { storage } from "~/lib/mmkv";

/**
 * Arnold's (`apps/arnold`) base URL; its eve routes live under `/eve/v1`.
 * `EXPO_PUBLIC_ARNOLD_URL` (a path resolved against the bundle's origin:
 * `resolveBackendUrl`), empty when unset. Read on each call so tests can set
 * it.
 */
export const getArnoldUrl = () =>
  resolveBackendUrl(process.env.EXPO_PUBLIC_ARNOLD_URL);

/**
 * A send's client context, `ArnoldClientContext` but for the model: that's
 * the id picked from the served list, which can hold a model this build's
 * `@fitme/core` doesn't know yet.
 */
type ArnoldRunContext = Omit<ArnoldClientContext, "model"> & {
  model?: string;
};

/**
 * The run config each turn with Arnold is sent with, read at send time so a
 * model or App language change applies to the next message. eve forwards
 * `custom` as the turn's client context (`ArnoldClientContext`), where Arnold
 * reads the model to answer with and the App language to answer in when a
 * message doesn't make its language clear. Without a model (no model list on
 * the device) only the language is sent, so Arnold picks its own default
 * model.
 *
 * It also carries the cards the build announces (`cards`, the screen's
 * `announcedArnoldCardIds()`, a list even when empty) and the device's IANA
 * time zone (`timeZone`, from its calendar; left out when the device names
 * none), so Arnold offers the build its cards and `propose_plan`.
 */
export const arnoldRunConfig = (
  announcedCards: readonly ArnoldCardId[] = []
) => {
  const model = getSelectedArnoldModelId();

  const language = isAppLanguage(i18n.language)
    ? i18n.language
    : defaultAppLanguage;

  const custom: ArnoldRunContext = model ? { language, model } : { language };

  custom.cards = announcedCards;

  const timeZone = getCalendars()[0]?.timeZone;

  if (timeZone) {
    custom.timeZone = timeZone;
  }

  return { custom };
};

/**
 * eve codes for a session that can't take turns anymore: reset (account
 * deletion), past Arnold's 30-day timeout, or built by another eve version.
 */
const endedSessionCodes: ReadonlySet<string> = new Set([
  "session_expired",
  "session_not_active",
  "session_stranded",
]);

export type ArnoldErrorAction =
  | "new-conversation"
  | "none"
  | "paywall"
  | "show";

/** The `code` eve's `ClientError` reads from Arnold's JSON body, if any. */
const hasErrorCode = (error: unknown): error is { code: string } =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  typeof error.code === "string";

// Decode Eve's error at the boundary before choosing a UI action or message.
const arnoldErrorSchema = z.unknown().transform((value) => ({
  code: hasErrorCode(value) ? value.code : undefined,
  exception: value instanceof Error ? value : undefined,
  present: Boolean(value),
}));

type ArnoldError = z.output<typeof arnoldErrorSchema>;

/**
 * What the Arnold screen does with an error from Arnold: the channel's
 * not-Pro refusal (`arnold_pro_required`) shows the paywall, an ended session
 * starts a new Conversation, and anything else shows the error state. Duck-typed on eve's `ClientError` (`code` from
 * the JSON body) so the app doesn't bundle `eve/client` for an `instanceof`.
 */
export const arnoldErrorAction = z
  .function({ input: [arnoldErrorSchema] })
  .implement(({ code, present }: ArnoldError): ArnoldErrorAction => {
    if (!present) {
      return "none";
    }

    if (code === arnoldErrorCodes.proRequired) {
      return "paywall";
    }

    if (code && endedSessionCodes.has(code)) {
      return "new-conversation";
    }

    return "show";
  });

export type ArnoldErrorKind = "generic" | "network" | "pro-check-unavailable";

/**
 * Which of its own messages the Arnold screen shows for an error it shows
 * (`arnoldErrorAction` → `show`), so the server's English text never reaches
 * the User: the Pro check being unavailable (`arnold_pro_check_unavailable`),
 * a send that never reached Arnold (expo/fetch's `FetchError`, whose message
 * starts `fetch failed:`, or React Native's fetch's `Network request failed`),
 * and anything else, a bug's `TypeError` included.
 */
export const arnoldErrorKind = z
  .function({ input: [arnoldErrorSchema] })
  .implement(({ code, exception }: ArnoldError): ArnoldErrorKind => {
    if (code === arnoldErrorCodes.proCheckUnavailable) {
      return "pro-check-unavailable";
    }

    if (
      exception &&
      (exception.message.startsWith("fetch failed:") ||
        exception.message === "Network request failed")
    ) {
      return "network";
    }

    return "generic";
  });

/**
 * eve keeps a refused send in the thread as a failed user message (its
 * metadata `status`). The screen gives that text back to the composer, so it
 * hides the placeholder rather than show a request that never went through.
 */
export const isRefusedSend = (message: ThreadMessage): boolean =>
  message.role === "user" && message.metadata.custom.status === "failed";

/** A call still waiting for the User's approval: its card asks instead. */
const isAwaitingApproval = ({ approval }: ToolCallMessagePart) =>
  approval !== undefined &&
  approval.approved === undefined &&
  approval.resolution === undefined;

/** A call the User declined, which ends it unrun. */
const isDeclined = ({ approval }: ToolCallMessagePart) =>
  approval?.approved === false;

/**
 * What the status line says while a turn runs, worked out from the last
 * message of the Conversation: `{ tool }` names the call Arnold is running
 * (the latest call with no result; of several calls in one step, the last one
 * still running), and `{ tool: null }` is plain "working": before his first
 * event (no answer yet, or an empty one), and while he thinks between and
 * after calls, whatever narration came before them. `null` once text streams
 * after every call (the answer, or narration before the first call), and
 * while a call waits for the User's approval, which its card asks for. Only
 * meaningful while the turn runs.
 */
export const arnoldStatusOf = (
  message: ThreadMessage | undefined
): { tool: string | null } | null => {
  if (message?.role !== "assistant") {
    return { tool: null };
  }

  let awaitsApproval = false;
  let sawCall = false;

  for (let index = message.content.length - 1; index >= 0; index -= 1) {
    const part = message.content[index];

    // Text after every call is the answer; before a call it's narration,
    // which the calls after it outlast.
    if (part?.type === "text" && part.text && !sawCall) {
      return null;
    }

    if (part?.type !== "tool-call") {
      continue;
    }

    sawCall = true;

    if (part.result !== undefined) {
      continue;
    }

    if (isAwaitingApproval(part)) {
      awaitsApproval = true;
    } else if (!isDeclined(part)) {
      return { tool: part.toolName };
    }
  }

  return awaitsApproval ? null : { tool: null };
};

/**
 * The Arnold tools whose success changes data the app reads elsewhere: the
 * open Workout's sets (`remove_set_from_workout`), an Exercise note
 * (`set_exercise_note`) and a set's note (`set_workout_set_note`), the first
 * and the last under their old names too, which a Conversation from before
 * the app announced `workout` can still bring back (ADR 0036). Each answers
 * `{ success: true }` once it changed something, and an `{ error }` result
 * when it changed nothing.
 */
export const ARNOLD_EDIT_TOOLS = [
  "remove_set_from_workout",
  "remove_set_from_workout_session",
  "set_exercise_note",
  "set_workout_session_set_note",
  "set_workout_set_note",
] as const;

/** One of the Arnold tools whose success the app re-reads after. */
export type ArnoldEditTool = (typeof ARNOLD_EDIT_TOOLS)[number];

/** A call in which Arnold changed data the app reads elsewhere. */
export interface ArnoldEdit {
  tool: ArnoldEditTool;
  toolCallId: string;
}

/** What each of `ARNOLD_EDIT_TOOLS` answers when it changed something. */
const editedResultSchema = z.object({ success: z.literal(true) });

const isEditTool = (toolName: string): toolName is ArnoldEditTool =>
  ARNOLD_EDIT_TOOLS.some((tool) => tool === toolName);

/**
 * The calls of the Conversation in which Arnold changed data the app reads
 * elsewhere, oldest first: a settled, successful call of one of
 * `ARNOLD_EDIT_TOOLS`, never one still running (a preliminary result), one
 * that failed, or its `{ error }` result (a finished Workout Session, a set
 * already gone, a note that changed meanwhile), which changed nothing.
 */
export const arnoldEdits = (messages: readonly ThreadMessage[]): ArnoldEdit[] =>
  messages.flatMap((message) =>
    message.role === "assistant"
      ? message.content.flatMap((part) =>
          part.type === "tool-call" &&
          isEditTool(part.toolName) &&
          !part.isError &&
          !part.isPreliminary &&
          editedResultSchema.safeParse(part.result).success
            ? [{ tool: part.toolName, toolCallId: part.toolCallId }]
            : []
        )
      : []
  );

/**
 * eve's own placeholder for a part it can't write out as text, one per line
 * of the summary it shows while a send is on its way: `[file: <name>]` for a
 * file it was given a name for, which every Attachment of ours is, and
 * `[file]` for one it wasn't. The name is captured, since it is the device
 * copy's (`keepSentAttachments`), so the bubble finds the photo before eve
 * has echoed anything back.
 */
const FILE_PLACEHOLDER_LINE = /^\[file(?::\s?(?<name>[^\]]*))?\]$/u;

/** One Attachment a message of the User's carried, as its bubble shows it. */
export interface ShownAttachment {
  /**
   * Its identity within the message: its place among them and its device
   * copy's name, which the send put on the wire as the part's `filename`.
   * The place is part of it because an Attachment eve never named (`[file]`)
   * has nothing else to be told apart by.
   */
  id: string;
  /**
   * Its device copy's name, which the send put on the wire as the file part's
   * `filename` and eve's echo brought back. The full-screen viewer takes it,
   * since that is what finds the photo again (`sentAttachmentUri`).
   */
  name: string;
  /**
   * Where its copy is on this device, or `undefined` when this device hasn't
   * got it (another device, a reinstall, a copy the disk refused): the bubble
   * shows a Photo tile in its place.
   */
  uri?: string;
}

/** What the User's bubble shows for a message of theirs. */
export interface ShownUserMessage {
  /** The Attachments it carried, in the order they were sent. */
  attachments: readonly ShownAttachment[];
  /** Its own text, with nothing of eve's in it. */
  text: string;
}

/**
 * What to show for a user message: its text, and the Attachments it carried
 * with the device copy each one is drawn from (ADR 0018). Neither the text
 * nor the Attachments are simply read off the message, since eve writes a
 * sent Attachment two different ways:
 *
 * - until Arnold echoes it, the message is eve's own summary of what was
 *   sent, a `[file: <name>]` line per Attachment and no file part at all, so
 *   the lines are read and taken out: the User wrote neither;
 * - once echoed, the text is the User's alone and the file parts carry
 *   metadata only (eve never sends an Attachment's bytes back), which
 *   `@assistant-ui/eve` drops for want of a URL — so they are read off the
 *   turn's `delivery.consumed` event instead, which the saved Conversation
 *   keeps, so a reopened screen shows the same photos.
 *
 * Either way an Attachment is its copy's name, which `uriOf` resolves to the
 * file on this device (`sentAttachmentUri`), or to nothing for one this
 * device hasn't got, which the bubble shows as a Photo tile.
 *
 * `text` is the message's own text parts joined, which the caller has.
 */
export const shownUserMessage = (
  message: ThreadMessage,
  text: string,
  events: readonly SessionStreamEvent[],
  uriOf: (name: string) => string | undefined
): ShownUserMessage => {
  const shown = (names: readonly string[]): readonly ShownAttachment[] =>
    names.map((name, index) => {
      const id = `${index}:${name}`;
      const uri = uriOf(name);

      return uri === undefined ? { id, name } : { id, name, uri };
    });

  if (message.metadata.custom.optimistic === true) {
    // Only the trailing ones: eve writes the text parts first and a line
    // per file after them, so a `[file]` the User typed themselves, which
    // is theirs to see, is anywhere else.
    const lines = text.split("\n");
    const names: string[] = [];

    for (let line = lines.length - 1; line >= 0; line -= 1) {
      const placeholder = FILE_PLACEHOLDER_LINE.exec(lines[line] ?? "");

      if (!placeholder) {
        break;
      }

      // Read from the last line up, so they go back into sending order.
      names.unshift(placeholder.groups?.name ?? "");
    }

    return {
      attachments: shown(names),
      text: lines.slice(0, lines.length - names.length).join("\n"),
    };
  }

  const { turnId } = message.metadata.custom;

  const echo = events.find(
    (event) =>
      event.type === "delivery.consumed" && event.data.turnId === turnId
  );

  const parts = echo?.type === "delivery.consumed" ? echo.data.parts : [];

  return {
    attachments: shown(
      parts.flatMap((part) =>
        part.kind === "file" ? [part.filename ?? ""] : []
      )
    ),
    text,
  };
};

/**
 * Every Attachment name the Conversation's own messages carry: the
 * `filename`s of the file parts eve echoed back, which are the device copies
 * a bubble is drawn from (ADR 0018).
 *
 * It is what tells an acknowledged send from one that went nowhere. A turn
 * can fail *after* eve has echoed its message, which leaves the message in
 * the Conversation while the screen still treats the send as refused, so the
 * copies it wrote may only be dropped when no message names them.
 */
export const echoedAttachmentNames = (
  events: readonly SessionStreamEvent[]
): ReadonlySet<string> => {
  const names = new Set<string>();

  for (const event of events) {
    if (event.type !== "delivery.consumed") {
      continue;
    }

    for (const part of event.data.parts) {
      if (part.kind === "file" && part.filename) {
        names.add(part.filename);
      }
    }
  }

  return names;
};

/**
 * How many messages Arnold has echoed in the Conversation: one
 * `delivery.consumed` per message a turn took. A send is Arnold's once the
 * count grows past what it was when the send went out, so whatever eve
 * reports after that (a stream read that broke mid-turn) never hands the
 * message back to the composer.
 */
export const echoedMessageCount = (
  events: readonly SessionStreamEvent[]
): number => {
  let count = 0;

  for (const event of events) {
    if (event.type === "delivery.consumed") {
      count += 1;
    }
  }

  return count;
};

/**
 * The text of each message Arnold has echoed, in order, one per
 * `delivery.consumed` (its text parts joined by a line break; empty for a
 * message of photos alone): what tells a send's own echo from the echo of
 * another message sent after it.
 */
export const echoedMessageTexts = (
  events: readonly SessionStreamEvent[]
): string[] => {
  const texts: string[] = [];

  for (const event of events) {
    if (event.type === "delivery.consumed") {
      const parts: string[] = [];

      for (const part of event.data.parts) {
        if (part.kind === "text") {
          parts.push(part.text);
        }
      }

      texts.push(parts.join("\n"));
    }
  }

  return texts;
};

/** The User's current Conversation, enough for eve to resume it. */
export interface SavedArnoldConversation {
  /** An ordered prefix of the session's stream, to render before resuming. */
  events?: readonly SessionStreamEvent[];
  session?: ClientSessionState;
}

// Two keys, so the cursor (saved on every streamed event) never rewrites the
// event log (saved once per finished turn). `v2` is eve 1.0's (stream v27);
// the unversioned keys before it hold eve 0.83's (v26), which the 1.0 client
// can't read.
const sessionKey = (userId: string) =>
  `arnold.conversation.v2.${userId}.session`;

const eventsKey = (userId: string) => `arnold.conversation.v2.${userId}.events`;

const oldSessionKey = (userId: string) =>
  `arnold.conversation.${userId}.session`;

const oldEventsKey = (userId: string) => `arnold.conversation.${userId}.events`;

/** The one field of an old build's cursor this build keeps. */
const oldSessionSchema = z.object({ sessionId: z.string().min(1) });

const readJson = <T>(key: string): T | undefined => {
  const raw = storage.getString(key);

  if (!raw) {
    return;
  }

  let value: T | undefined;

  try {
    // SAFETY: Callers pair each private key with the type serialized to it by
    // this module's save helpers; parsing checks JSON syntax, not its shape.
    value = JSON.parse(raw) as T;
  } catch {
    // An unreadable value counts as nothing saved.
    value = undefined;
  }

  return value;
};

/**
 * Moves a Conversation the eve 0.83 build saved onto the new keys, once: its
 * v26 log is never handed to the 1.0 client, so it is dropped, and its session
 * kept with the cursor back at position 0, so the same Conversation reopens
 * and the server re-reads (and converts) it from the start. A session eve can
 * never continue (one started on eve ≤ 0.81.0) is answered as ended there,
 * which starts a new Conversation through the usual path. The old keys are
 * removed either way; a Conversation the new build saved wins over them.
 */
const moveOldConversation = (userId: string) => {
  if (storage.getString(oldSessionKey(userId)) === undefined) {
    return;
  }

  const old = oldSessionSchema.safeParse(
    readJson<unknown>(oldSessionKey(userId))
  );

  storage.remove(oldSessionKey(userId));
  storage.remove(oldEventsKey(userId));

  if (!old.success || storage.getString(sessionKey(userId)) !== undefined) {
    return;
  }

  const session: ClientSessionState = {
    sessionId: old.data.sessionId,
    streamIndex: 0,
  };

  storage.set(sessionKey(userId), JSON.stringify(session));
};

const readSession = (userId: string) =>
  readJson<ClientSessionState>(sessionKey(userId));

/**
 * The saved Conversation, read as the screen opens: an old build's is moved
 * onto the new keys first, so every later read and write sees only those.
 */
export const loadSavedArnoldConversation = (
  userId: string
): SavedArnoldConversation => {
  moveOldConversation(userId);
  const session = readSession(userId);

  if (!session) {
    return {};
  }

  const events = readJson<SessionStreamEvent[]>(eventsKey(userId));

  return events ? { events, session } : { session };
};

/**
 * The eve session the User's saved Conversation is on, which a send keeps its
 * Attachments' device copies under; `undefined` before eve has named one (the
 * first message of a Conversation) or with no Conversation saved.
 */
export const savedArnoldSessionId = (userId: string): string | undefined =>
  readSession(userId)?.sessionId;

export const clearSavedArnoldConversation = (userId: string) => {
  storage.remove(sessionKey(userId));
  storage.remove(eventsKey(userId));
  storage.remove(oldSessionKey(userId));
  storage.remove(oldEventsKey(userId));
  // The Conversation is forgotten, so its Attachments go with it (ADR 0018),
  // and so do the Plan Proposals counted in it.
  forgetSentAttachments(userId);
  forgetCountedProposals(userId);
};

export const saveArnoldConversation = (
  userId: string,
  { events, session }: SavedArnoldConversation
) => {
  if (!session) {
    clearSavedArnoldConversation(userId);

    return;
  }

  storage.set(sessionKey(userId), JSON.stringify(session));

  if (events) {
    storage.set(eventsKey(userId), JSON.stringify(events));
  } else {
    storage.remove(eventsKey(userId));
  }
};

/**
 * Records the session cursor as soon as eve reports it, so a screen reopened
 * mid-answer resumes it. Saved events stay while the session is the same one;
 * no session (a reset) forgets the Conversation.
 *
 * A session eve has just named takes the Attachments sent before it had a
 * name, and one replacing the saved session takes the copies of the
 * Conversation it replaced away with it (ADR 0018).
 */
export const saveArnoldSession = (
  userId: string,
  session: ClientSessionState | undefined
) => {
  if (!session) {
    clearSavedArnoldConversation(userId);

    return;
  }

  const saved = readSession(userId);

  if (saved?.sessionId !== session.sessionId) {
    storage.remove(eventsKey(userId));
    followSentAttachments(userId, session.sessionId);
  }

  // A cursor at 0 with no log saved is a read from the start (an older
  // build's Conversation, re-read): it stays there until the log is saved
  // with it, so a read cut short by the network or the app closing reopens
  // from the start again rather than past history it never kept.
  const rereading =
    saved?.sessionId === session.sessionId &&
    saved.streamIndex === 0 &&
    storage.getString(eventsKey(userId)) === undefined;

  storage.set(
    sessionKey(userId),
    JSON.stringify(rereading ? { ...session, streamIndex: 0 } : session)
  );
};
