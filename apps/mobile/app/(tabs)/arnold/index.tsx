import {
  useEveAgentRuntime,
  useEveError,
  useEveEvents,
  useEveReset,
  useEveSession,
} from "@assistant-ui/eve";
import {
  AssistantRuntimeProvider,
  useAui,
  useAuiState,
} from "@assistant-ui/react-native";
import type { ThreadMessage } from "@assistant-ui/react-native";
import { useUser } from "@clerk/expo";
import { isArnoldToolName } from "@fitme/core";
import { captureException } from "@sentry/react-native";
import { useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Alert } from "react-native";

import {
  ChatProvider,
  Conversation,
  ConversationStarters,
  ConversationScrollButton,
  createStreamingStore,
  messageText,
  PromptInput,
  PromptInputBody,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/chat";
import { AddPhotoMenu } from "@/components/chat/add-photo-menu";
import { ArnoldTitle } from "@/components/chat/arnold-title";
import { announcedArnoldCardIds } from "@/components/chat/cards/lookup";
import {
  addArnoldAttachments,
  arnoldAttachmentsOwner,
  clearArnoldAttachments,
  conversationHasRoomFor,
  markAttachmentsSending,
  releaseSendingAttachments,
  removeArnoldAttachment,
  setConversationAttachmentCount,
  useArnoldAttachments,
  useArnoldAttachmentsOwner,
  useIsConversationFull,
} from "~/hooks/arnold-attachments";
import type { ArnoldAttachment } from "~/hooks/arnold-attachments";
import { useArnoldEdits } from "~/hooks/arnold-edits";
import { useArnoldPlanProposals } from "~/hooks/arnold-plan-proposals";
import {
  claimKeptArnoldRequest,
  claimWaitingArnoldRequest,
  confirmArnoldAccess,
  failKeptArnoldRequest,
  forgetArnoldAccess,
  forgetKeptArnoldRequest,
  isAfterPurchaseParam,
  keepArnoldRequest,
  markKeptArnoldRequestSent,
  queueArnoldRequest,
  retryKeptArnoldRequest,
  takeArnoldHandOver,
  useArnoldAccessConfirmed,
  useKeptArnoldRequest,
  useWaitingArnoldRequest,
} from "~/hooks/arnold-request";
import { useLiveEveError } from "~/hooks/live-eve-error";
import { useIsProQuery } from "~/hooks/revenueCat";
import { analytics } from "~/lib/analytics";
import { readAttachmentDataUrl } from "~/lib/arnold-attachment-picker";
import {
  arnoldErrorAction,
  arnoldErrorKind,
  arnoldRunConfig,
  clearSavedArnoldConversation,
  echoedAttachmentNames,
  echoedMessageCount,
  echoedMessageTexts,
  getArnoldUrl,
  isRefusedSend,
  loadSavedArnoldConversation,
  arnoldStatusOf,
  saveArnoldConversation,
  saveArnoldSession,
  savedArnoldSessionId,
  shownUserMessage,
} from "~/lib/arnold-chat";
import type { ArnoldErrorKind, ShownAttachment } from "~/lib/arnold-chat";
import {
  dropSentAttachments,
  keepSentAttachments,
  sentAttachmentUri,
} from "~/lib/arnold-sent-attachments";
import { arnoldFetch } from "~/lib/arnold-stream";
import { getClerk } from "~/lib/clerk";
import { presentPaywall } from "~/lib/paywall";
import { isProposalWaiting } from "~/lib/plan-proposal-state";

const getArnoldToken = async () => (await getClerk().session?.getToken()) ?? "";

/** A resolver for a read that only counts Attachments: it finds no file. */
const NO_ATTACHMENT_URI = () => undefined;

/**
 * The header title, showing the model and picking another from a menu. The
 * header calls `headerTitle` as a plain function, so the title is an element
 * here, with its hooks in its own fiber.
 */
const renderArnoldTitle = () => <ArnoldTitle />;

/**
 * Arnold runtime for one User. Their current Conversation is saved per
 * User, so reopening the screen resumes it, an answer still streaming
 * included.
 */
const ArnoldRuntime = ({
  canResume,
  children,
  userId,
}: {
  /** False for a free User: resuming would only meet the Pro refusal. */
  canResume: boolean;
  children: React.ReactNode;
  userId: string;
}) => {
  const saved = useMemo(() => loadSavedArnoldConversation(userId), [userId]);

  const runtime = useEveAgentRuntime({
    // Resolved per request, reconnects included: Clerk tokens live ~60 s.
    auth: { bearer: getArnoldToken },
    baseUrl: getArnoldUrl(),
    // Taps and navigation keep working while he writes a long answer.
    fetch: arnoldFetch,
    initialEvents: saved.events,
    initialSession: saved.session,
    onFinish: (snapshot) => {
      if (snapshot.session) {
        saveArnoldConversation(userId, {
          events: snapshot.events,
          session: snapshot.session,
        });
      }
    },
    onSessionChange: (session) => saveArnoldSession(userId, session),
    resume: canResume && saved.session !== undefined,
  });

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
};

/** The error state's text per kind of error, never the server's message. */
const errorMessageKeys = {
  generic: "arnold.errors.generic",
  network: "arnold.errors.network",
  "pro-check-unavailable": "arnold.errors.proCheckUnavailable",
} as const satisfies Record<ArnoldErrorKind, string>;

type Composer = ReturnType<typeof createStreamingStore>;

const useArnoldChat = (userId: string, composer: Composer) => {
  const input = useSyncExternalStore(composer.subscribe, composer.get);
  const setInput = composer.set;
  const aui = useAui();
  const { t } = useTranslation();
  const threadMessages = useAuiState((s) => s.thread.messages);

  const messages = useMemo(
    () => threadMessages.filter((message) => !isRefusedSend(message)),
    [threadMessages]
  );

  const isRunning = useAuiState((s) => s.thread.isRunning);
  // A sent message's Attachments are read off its turn's echo, which
  // `@assistant-ui/eve` leaves out of the message (`shownUserMessage`), and
  // drawn from the copies this device keeps under the Conversation they were
  // sent in. The session id comes from the runtime, so the bubbles follow
  // the Conversation: eve names a new session while its first message is
  // already on screen, and `saveArnoldSession` moves that message's copies
  // under it in the same call, before this render (ADR 0018).
  const events = useEveEvents();
  const session = useEveSession();
  const sessionId = session?.sessionId;
  const isLoading = useAuiState((s) => s.thread.isLoading);
  // What Arnold changed (a set removed, an Exercise note, a set's note) is
  // read again, so it shows when the User is back on it.
  useArnoldEdits(messages);
  // Arnold's Plan Proposals: one arriving, and its save landing, which reads
  // the Plans again (ADR 0027).
  useArnoldPlanProposals(messages, userId);
  const reportedError = useEveError();
  const eveError = useLiveEveError(reportedError, isRunning, events.length);
  const resetSession = useEveReset();
  const streamingStore = useMemo(() => createStreamingStore(), []);
  // Sends still reading their photos: no turn exists yet, but Arnold is
  // already working on them as far as the User can tell.
  const [preparingSends, setPreparingSends] = useState(0);
  // Counted as each send starts, so the Conversation moves to it at once.
  const [sendCount, setSendCount] = useState(0);
  const prevStreamingTextRef = useRef<string>("");

  // The last send, given back to the composer when Arnold refuses it or it
  // fails (its placeholder bubble is hidden), so neither its text nor its
  // Attachments are lost and the User sends again without re-picking a
  // photo. `owner` is who the photos belonged to when it went, so a send
  // that outlives its User hands them to nobody (`addArnoldAttachments`).
  // `copies` are the device copies it wrote (ADR 0018), which come back off
  // the device with it when no message of the Conversation names them.
  // Cleared once a turn settles, so an answered prompt never returns.
  const lastSentRef = useRef<{
    attachments: readonly ArnoldAttachment[];
    copies: readonly string[];
    /** How many messages Arnold had echoed when this one went out. */
    echoedBefore: number;
    /**
     * The id of the request kept after a purchase it is
     * (`~/hooks/arnold-request`), `null` for any other: its failure is
     * "Couldn't start your plan", never the composer or a paywall.
     */
    kept: number | null;
    owner: string | null;
    text: string;
  } | null>(null);

  // Once Arnold echoes the send, it is his: the turn may still fail or its
  // stream break, but the message stays in the Conversation, so it is never
  // given back. Declared before the error handling below, so an echo and an
  // error landing together still leave the composer alone.
  const echoed = useMemo(() => echoedMessageCount(events), [events]);
  const echoedRef = useRef(echoed);
  const queryClient = useQueryClient();

  // The request kept after a purchase, with what Arnold had echoed before
  // it went into the Conversation (kept with it, outside the runtime). Its
  // echo is recognised by its text past that point, even once it was counted
  // failed (a turn settling before its echo was seen, or a screen remounted
  // before it), so what Arnold took is never offered again, and the echo of a
  // message the User typed after it failed never counts as its own.
  const kept = useKeptArnoldRequest(userId);
  // The kept request this screen sent and hasn't seen echoed yet.
  const keptInFlightRef = useRef<number | null>(null);

  // Arnold took a kept request, so the User has Fitme Pro, which the app's
  // own read may not know yet: read again once his answer has settled (a
  // new read remounts the runtime), so its paywall never meets their next
  // message.
  const refreshProRef = useRef(false);

  useEffect(() => {
    echoedRef.current = echoed;

    if (
      kept &&
      kept.echoedBefore !== null &&
      echoed > kept.echoedBefore &&
      echoedMessageTexts(events).slice(kept.echoedBefore).includes(kept.text)
    ) {
      keptInFlightRef.current = null;
      refreshProRef.current = true;
      forgetKeptArnoldRequest(userId, kept.id);
      // Arnold checked their Fitme Pro and let them through.
      confirmArnoldAccess(userId);
    }

    if (lastSentRef.current && echoed > lastSentRef.current.echoedBefore) {
      lastSentRef.current = null;
      // The message reached Arnold: typed, a starter or the planner's. One
      // refused at the paywall, by the app or by Arnold, or one that never
      // got there was never echoed, and a reopened Conversation's echoes
      // replay with no send of this screen's waiting on them (so a message
      // whose echo lands only after the app was closed goes uncounted, a
      // rare undercount). That it went, and nothing of it: never its text
      // or its photos.
      void analytics.send("Arnold Message Sent");
    }
  }, [echoed, events, kept, userId]);

  useEffect(() => {
    if (!isRunning && refreshProRef.current) {
      refreshProRef.current = false;
      void queryClient.invalidateQueries({ queryKey: ["rc-is-pro"] });
    }
  }, [isRunning, queryClient]);

  // A kept request on its way when the screen goes: kept as failed, for Try
  // Again, rather than left sending. Should Arnold have taken it, the next
  // screen showing the Conversation sees its echo and forgets it first. The
  // runtime isn't remounted under one on its way (`ArnoldScreen`).
  useEffect(
    () => () => {
      const keptId = keptInFlightRef.current;

      if (keptId !== null) {
        failKeptArnoldRequest(userId, keptId);
      }
    },
    [userId]
  );

  // Which Conversation the screen is on: bumped whenever one replaces it.
  const conversationRef = useRef(0);

  // Every Attachment the Conversation carries, counted exactly as the bubbles
  // show them, so a send still on its way counts before Arnold echoes it and
  // a reopened screen counts what the saved event log replayed. eve resends
  // each one on every model call, hence the cap (ADR 0018).
  const conversationAttachments = useMemo(() => {
    let total = 0;

    for (const message of messages) {
      if (message.role === "user") {
        total += shownUserMessage(
          message,
          messageText(message),
          events,
          // How many it carried is all the cap needs, and resolving a name
          // is a file check (`uriOf`), so nothing is looked for here.
          NO_ATTACHMENT_URI
        ).attachments.length;
      }
    }

    return total;
  }, [events, messages]);

  // The "+" menu reads the count from the store, with what's picked and
  // what a send holds, rather than off the Conversation. Declared before
  // the error handling below, so that by the time a refused send's
  // Attachments are given back the Conversation has stopped counting them
  // and there is room for them in the composer.
  useEffect(() => {
    setConversationAttachmentCount(conversationAttachments);
  }, [conversationAttachments]);

  const errorAction = arnoldErrorAction(eveError);

  // A turn that settled without an error was answered: nothing to give back.
  // A kept request it never echoed didn't go, as far as the screen can tell:
  // kept for Try Again, and forgotten all the same should its echo come.
  useEffect(() => {
    if (!(isRunning || eveError)) {
      const keptId = lastSentRef.current?.kept ?? null;
      lastSentRef.current = null;

      if (keptId !== null) {
        failKeptArnoldRequest(userId, keptId);
      }
    }
  }, [isRunning, eveError, userId]);

  const isBusy = isRunning || isLoading;

  // What a resume read is saved once it has caught up, as a finished turn's
  // is: eve's `onFinish` only fires for a turn settling live, so without
  // this a Conversation re-read from position 0 (one an older build saved,
  // whose log was dropped) would reopen next time from its cursor with
  // nothing before it.
  const wasLoadingRef = useRef(isLoading);

  useEffect(() => {
    const caughtUp = wasLoadingRef.current && !isLoading;
    wasLoadingRef.current = isLoading;

    if (caughtUp && !isRunning && !eveError && session) {
      saveArnoldConversation(userId, { events, session });
    }
  }, [eveError, events, isLoading, isRunning, session, userId]);

  // Not while a turn runs: a local reset leaves the durable turn running on
  // Arnold, where it could still change a Plan nobody sees anymore.
  const newConversation = useCallback(() => {
    if (isBusy) {
      return;
    }

    // A send reading its photos has no turn yet, so it isn't busy and this
    // button is live: counting the Conversations it has outlived is how it
    // knows not to land in the one started without it.
    conversationRef.current += 1;
    clearSavedArnoldConversation(userId);
    resetSession();
  }, [isBusy, resetSession, userId]);

  const handledErrorRef = useRef<Error | undefined>(undefined);

  // Read the current reset callback without retriggering error handling:
  // `useEveReset` returns a new function each time.
  const resetFailedConversation = useEffectEvent(() => newConversation());

  // The device copies of a send that errored, dropped only where no message
  // of the Conversation names them (ADR 0018). A turn can fail *after* eve
  // has echoed its message, which leaves that message in the Conversation
  // and in its saved events: its photos are still the ones its bubble
  // shows, so they stay. An `useEffectEvent`, so the error effect reads the
  // latest events without rerunning on each one.
  const dropUnnamedCopies = useEffectEvent((copies: readonly string[]) => {
    const named = echoedAttachmentNames(events);

    dropSentAttachments(
      userId,
      copies.filter((name) => !named.has(name))
    );
  });

  // A request kept after a purchase is still waiting: whatever else Arnold
  // refuses meanwhile, this User has just paid.
  const hasJustPaid = useEffectEvent(() => kept !== null);

  useEffect(() => {
    const action = arnoldErrorAction(eveError);

    if (action === "none") {
      return;
    }

    // Once per error: one hidden while a turn ran, then shown, acts once.
    if (handledErrorRef.current === eveError) {
      return;
    }

    handledErrorRef.current = eveError;

    // The refused message goes back into the composer, to send again: its
    // text, and its Attachments as the thumbnails they were. Nothing of it
    // was stored off the device, and the copies it kept on it come back
    // too, since no message of the Conversation names them and the retry
    // writes its own (ADR 0018).
    const refused = lastSentRef.current;
    lastSentRef.current = null;

    // A request kept after a purchase stays kept, behind "Couldn't start
    // your plan" and Try Again, whatever stopped it: never the composer, and
    // never a second paywall for someone who has just paid (FIT-1321).
    if (refused && refused.kept !== null) {
      // Refused before Arnold took it: no echo of it is coming.
      keptInFlightRef.current = null;
      failKeptArnoldRequest(userId, refused.kept);

      return;
    }

    if (refused) {
      composer.set(composer.get() || refused.text);
      addArnoldAttachments(refused.attachments, refused.owner);
      dropUnnamedCopies(refused.copies);
    }

    if (action === "paywall" && !hasJustPaid()) {
      // Arnold says no Pro after all: the app's own read stands again.
      forgetArnoldAccess(userId);
      void presentPaywall("arnold_refused_turn");
    }
  }, [composer, eveError, userId]);

  // An ended session starts a new Conversation, once nothing is busy: a
  // resume of one eve can never continue (a stranded session) fails while
  // the runtime still reports it loading, and a reset then is refused.
  // Once per error: a reset whose error eve clears a render later must not
  // run again on the next send's busy flip, wiping the new Conversation.
  const resetForErrorRef = useRef<unknown>(undefined);

  useEffect(() => {
    if (
      errorAction === "new-conversation" &&
      !isBusy &&
      resetForErrorRef.current !== eveError
    ) {
      resetForErrorRef.current = eveError;
      resetFailedConversation();
    }
  }, [errorAction, eveError, isBusy]);

  // Sync streaming text to the store
  useEffect(() => {
    if (!isRunning) {
      if (prevStreamingTextRef.current) {
        prevStreamingTextRef.current = "";
        streamingStore.set("");
      }

      return;
    }

    const lastMessage = messages.at(-1);

    if (lastMessage?.role === "assistant") {
      const text = messageText(lastMessage);

      if (text !== prevStreamingTextRef.current) {
        prevStreamingTextRef.current = text;
        streamingStore.set(text);
      }
    }
  }, [messages, isRunning, streamingStore]);

  // Reads a message's photos off the device, keeps its copies, then puts it
  // in the Conversation, which starts the turn.
  const appendMessage = useCallback(
    async (
      text: string,
      attachments: readonly ArnoldAttachment[] = [],
      { kept: keptId = null }: { kept?: number | null } = {}
    ): Promise<boolean> => {
      // Who the photos belong to, read before the files are: reading them
      // takes a moment, and a User who signs out meanwhile must not have
      // them handed back to whoever signs in next.
      const sentBy = arnoldAttachmentsOwner();
      // The Conversation the copies go under, read before the awaits with
      // the owner, so a reset meanwhile can't send them somewhere else.
      const sentUnder = savedArnoldSessionId(userId);

      // What Arnold had echoed is read now, with the owner: an echo after
      // this is this message's.
      const sent = {
        attachments,
        copies: [],
        echoedBefore: echoedRef.current,
        kept: keptId,
        owner: sentBy,
        text,
      };

      lastSentRef.current = sent;
      const conversation = conversationRef.current;
      // The composer has let go of these and the Conversation hasn't got
      // them yet, so their slots are held until one of the two is true
      // again: nothing else may take what this message is about to fill.
      markAttachmentsSending(attachments.length, sentBy);
      // The bytes go inline, as `data:` URL file parts after the text
      // (ADR 0018), read from the device only now: the runtime turns an
      // `image` content part into the eve file part Arnold's channel takes.
      let images: string[];

      try {
        images = await Promise.all(
          attachments.map((attachment) => readAttachmentDataUrl(attachment.uri))
        );
      } catch (error) {
        // The cache the re-encoder wrote to can be purged under memory
        // pressure. Nothing has been sent, so the whole message goes back
        // into the composer rather than going out without its photos or
        // being lost without a word.
        captureException(error);
        lastSentRef.current = null;
        // Given back before the photos are, or there would be no room left
        // for the very photos that are going back into the composer.
        releaseSendingAttachments(attachments.length, sentBy);

        // Not into a Conversation started since: the message belongs to the
        // one the User left, and so do its photos.
        if (conversation === conversationRef.current) {
          composer.set(composer.get() || text);
          addArnoldAttachments(attachments, sentBy);
        }

        return false;
      }

      // eve echoes an Attachment's metadata, never its bytes, so the bubble
      // is drawn from a copy this device keeps (ADR 0018). Each copy is
      // named after the `filename` its part carries, which the echo brings
      // back, so a reopened Conversation finds its own photos again. It
      // never throws: a copy the device refuses costs a thumbnail, never
      // the message.
      const copies = await keepSentAttachments(
        userId,
        sentUnder,
        attachments.map((attachment) => attachment.uri)
      );

      // Remembered with the message, so a refusal takes them back off the
      // device along with giving its photos back to the composer.
      lastSentRef.current = { ...sent, copies };

      // Checked after both awaits, the photos' read and their copy, so a
      // Conversation the User left while either ran takes the message with
      // it, and the copies it had already written come back off the device.
      if (conversation !== conversationRef.current) {
        // The User started a new Conversation while the photos were being
        // read. This message was for the one they left, so it goes nowhere.
        lastSentRef.current = null;
        dropSentAttachments(userId, copies);
        releaseSendingAttachments(attachments.length, sentBy);

        return false;
      }

      if (keptId !== null) {
        keptInFlightRef.current = keptId;
        markKeptArnoldRequestSent(userId, keptId, sent.echoedBefore);
      }

      // From here the Conversation carries them: its own count, synced
      // below, takes over the hold.
      aui.thread.append({
        content: [
          // An image-only message carries no text part at all, rather than
          // an empty one the model would read as a blank question.
          ...(text ? [{ text, type: "text" as const }] : []),
          ...images.map((image, index) => ({
            filename: copies[index],
            image,
            type: "image" as const,
          })),
        ],
        role: "user",
        // Read per send so a model or language change applies to the next message.
        runConfig: arnoldRunConfig(announcedArnoldCardIds()),
      });

      if (attachments.length > 0) {
        // The count only: never the image, its name or its size.
        void analytics.send("Arnold Attachment Sent", {
          count: attachments.length,
        });
      }

      return true;
    },
    [aui, composer, userId]
  );

  const sendMessage = useCallback(
    async (
      text: string,
      attachments: readonly ArnoldAttachment[] = [],
      options: { kept?: number } = {}
    ) => {
      // Working as far as the User can tell while its photos are read; the
      // turn exists by the time this ends (`isRunning` takes over), or never.
      setPreparingSends((count) => count + 1);
      setSendCount((count) => count + 1);

      const appended = await appendMessage(text, attachments, options).finally(
        () => {
          setPreparingSends((count) => count - 1);
        }
      );

      // A kept request that never reached the Conversation (one replaced
      // meanwhile) is still kept, for Try Again.
      if (!appended && options.kept !== undefined) {
        failKeptArnoldRequest(userId, options.kept);
      }

      // VoiceOver and TalkBack hear once per message that Arnold started on
      // it, queued after whatever they are saying, never at each change of
      // the status line, which would talk over his answer.
      if (appended) {
        AccessibilityInfo.announceForAccessibilityWithOptions(
          t("arnold.status.working"),
          { queue: true }
        );
      }
    },
    [appendMessage, t, userId]
  );

  // Sends `text` with the picked photos, as Send does: the composer's text,
  // or a starter prompt's, which goes out exactly as if it had been typed.
  const sendText = useCallback(
    (text: string, attachments: readonly ArnoldAttachment[] = []): boolean => {
      // Photos alone are a message: "what is this machine?" can be a photo.
      if ((!text && attachments.length === 0) || isBusy) {
        return false;
      }

      // The Conversation's cap is the app's alone to keep (ADR 0018), so no
      // send may walk past it: the server would only find out by having a
      // turn cancelled mid-answer. Unreachable while the composer counts
      // them too, and the backstop if it ever doesn't.
      if (
        attachments.length > 0 &&
        !conversationHasRoomFor(attachments.length)
      ) {
        return false;
      }

      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      // Cleared before the files are read, so a second press finds nothing
      // left to send while the first send is still on its way.
      clearArnoldAttachments();
      void sendMessage(text, attachments);

      return true;
    },
    [isBusy, sendMessage]
  );

  const onSend = useCallback(
    (attachments: readonly ArnoldAttachment[] = []) => {
      if (sendText(input.trim(), attachments)) {
        setInput("");
      }
    },
    [input, sendText, setInput]
  );

  // Empties the composer when it holds `text`, the message just sent: a
  // refused try puts its text there, and the send that follows must not
  // leave it behind. Read from the store, so it sees the latest draft.
  const clearInputIf = useCallback(
    (text: string) => {
      if (composer.get().trim() === text.trim()) {
        setInput("");
      }
    },
    [composer, setInput]
  );

  // Where each copy of this Conversation's is, looked up once per name:
  // asking the device is a file check, and every bubble on screen is drawn
  // again on each streamed chunk. A copy's place doesn't change while the
  // Conversation does not, so the answers are kept until it does.
  // Kept under the Conversation they were looked up in, since a new one, or
  // another User, puts the copies somewhere else.
  const foundUris = useRef({
    conversation: "",
    uris: new Map<string, string | undefined>(),
  });

  const uriOf = useCallback(
    (name: string) => {
      const conversation = `${userId}\n${sessionId ?? ""}`;
      let found = foundUris.current;

      if (found.conversation !== conversation) {
        found = { conversation, uris: new Map() };
        foundUris.current = found;
      }

      if (!found.uris.has(name)) {
        found.uris.set(name, sentAttachmentUri(userId, sessionId, name));
      }

      return found.uris.get(name);
    },
    [sessionId, userId]
  );

  const userMessage = useCallback(
    (message: ThreadMessage) =>
      shownUserMessage(message, messageText(message), events, uriOf),
    [events, uriOf]
  );

  // That Arnold is working, from the moment a message is sent until his
  // answer's text streams or the turn ends: a send still reading its photos
  // counts, before the turn exists. A known tool's own words while it runs,
  // "Working…" otherwise, never a tool's name.
  const isWorking = isRunning || preparingSends > 0;
  let status: string | null = null;

  if (isWorking && !eveError) {
    const shown =
      preparingSends > 0 && !isRunning
        ? { tool: null }
        : arnoldStatusOf(messages.at(-1));

    if (shown !== null) {
      status =
        shown.tool !== null && isArnoldToolName(shown.tool)
          ? t(`arnold.status.tools.${shown.tool}`)
          : t("arnold.status.working");
    }
  }

  // Stop cancels the running turn: what Arnold already wrote stays, nothing
  // more arrives for it, and it isn't an error, so nothing is given back.
  const stop = useCallback(() => {
    aui.thread.cancelRun();
  }, [aui]);

  const router = useRouter();

  // A tapped photo opens its whole message full-screen, so the viewer can be
  // swiped through the message's photos. It gets the copies' names, not their
  // paths and not the Conversation either: the viewer finds each photo on
  // this device by name (ADR 0018), since eve can name the Conversation while
  // the viewer is already open on a first message's photos, which moves them.
  const onOpenAttachment = useCallback(
    (attachments: readonly ShownAttachment[], index: number) => {
      router.push({
        params: {
          names: attachments.map((attachment) => attachment.name).join(","),
          open: attachments[index]?.name ?? "",
        },
        pathname: "/arnold/photo-viewer",
      });
    },
    [router]
  );

  return {
    clearInputIf,
    errorMessage:
      errorAction === "show"
        ? t(errorMessageKeys[arnoldErrorKind(eveError)])
        : null,
    input,
    isBusy,
    isGenerating: isRunning,
    isLoading,
    /** A send still reading its photos: no turn yet, but one is coming. */
    isPreparing: preparingSends > 0,
    messages,
    newConversation,
    onOpenAttachment,
    onSend,
    // Send is Stop while a turn runs.
    onStop: stop,
    sendCount,
    sendMessage,
    sendText,
    setInput,
    status,
    streamingStore,
    userMessage,
  };
};

const ArnoldChat = ({
  composer,
  isPro: isProRead,
  isProFetching,
  userId,
}: {
  composer: Composer;
  isPro: boolean | undefined;
  /** The Pro read is being refreshed: `isPro` may be about to change. */
  isProFetching: boolean;
  userId: string;
}) => {
  const chat = useArnoldChat(userId, composer);
  // The Attachments picked for the next message live outside this screen.
  // They are this User's alone.
  useArnoldAttachmentsOwner(userId);
  const attachments = useArnoldAttachments();
  // The Conversation's own cap, counting what's picked: at it, "+" is
  // disabled and the composer offers a new Conversation (ADR 0018).
  const isConversationFull = useIsConversationFull();
  const { t } = useTranslation();
  // Pro once Arnold has let the User through, even while the app's own read
  // still lags their purchase: no paywall answers their next message then.
  const accessConfirmed = useArnoldAccessConfirmed(userId);
  const isPro = accessConfirmed || isProRead;

  const { afterPurchase, handOver, initialMessage } = useLocalSearchParams<{
    afterPurchase?: string;
    handOver?: string;
    initialMessage?: string;
  }>();

  const queryClient = useQueryClient();

  // A request another screen handed over, taken once by its own id: the
  // params keep it, and expo-router can put an older one back, while the same
  // text handed over again is another request (FIT-1437). Taken at once and
  // sent below, so one handed over later doesn't replace it while it waits.
  const receiveRequest = useEffectEvent(
    (text: string, id: string | undefined) => {
      if (!takeArnoldHandOver(id, text)) {
        return;
      }

      if (!isAfterPurchaseParam(afterPurchase)) {
        queueArnoldRequest(userId, text);

        return;
      }

      // One handed over right after a purchase is kept, never paywalled.
      keepArnoldRequest(userId, text);

      // A read from before the purchase may still be the one cached: read
      // again before the request is held back for it.
      if (isPro === false) {
        void queryClient.invalidateQueries({ queryKey: ["rc-is-pro"] });
      }
    }
  );

  useEffect(() => {
    if (initialMessage) {
      receiveRequest(initialMessage, handOver);
    }
  }, [handOver, initialMessage]);

  // It takes the same Pro gate as a typed message, and waits for a resuming
  // or running turn, or another send on its way: eve refuses sends meanwhile.
  // One kept after a purchase goes first, so the two never go at once.
  const waiting = useWaitingArnoldRequest(userId);
  const kept = useKeptArnoldRequest(userId);
  const isKeptWaiting = kept?.status === "waiting";

  useEffect(() => {
    if (!waiting || isKeptWaiting) {
      return;
    }

    if (isPro !== false && (chat.isBusy || chat.isPreparing)) {
      return;
    }

    if (!claimWaitingArnoldRequest(waiting.id)) {
      return;
    }

    if (isPro === false) {
      chat.setInput(waiting.text);
      void presentPaywall("arnold_send");

      return;
    }

    void chat.sendMessage(waiting.text);
    chat.clearInputIf(waiting.text);
  }, [waiting, isKeptWaiting, isPro, chat]);

  // The request kept after a purchase goes out once nothing is busy, and
  // only once (`claimKeptArnoldRequest`). A User the app still reads as free
  // isn't paywalled: the purchase may not have reached the app yet, so the
  // screen says it couldn't start, and Try Again lets Arnold decide.
  useEffect(() => {
    // Not beside another send still reading its photos, whose last send
    // would take this one's place.
    if (kept?.status !== "waiting" || chat.isBusy || chat.isPreparing) {
      return;
    }

    if (isPro === false && !kept.ignoreLocalPro) {
      // A read on its way may yet say Pro.
      if (!isProFetching) {
        failKeptArnoldRequest(userId, kept.id);
      }

      return;
    }

    const claimed = claimKeptArnoldRequest(userId);

    if (claimed !== null) {
      void chat.sendMessage(claimed.text, [], { kept: claimed.id });
    }
  }, [kept, isPro, isProFetching, chat, userId]);

  const keptFailed = kept?.status === "failed";

  // Said as it fails, as the status line's start is, and not again for a
  // screen opened on it: the notice has no live region of its own.
  const wasFailedRef = useRef(keptFailed);

  useEffect(() => {
    if (keptFailed && !wasFailedRef.current) {
      AccessibilityInfo.announceForAccessibilityWithOptions(
        t("onboarding.planStartFailed.title"),
        { queue: true }
      );
    }

    wasFailedRef.current = keptFailed;
  }, [keptFailed, t]);

  const retryKept = useCallback(() => {
    retryKeptArnoldRequest(userId);
  }, [userId]);

  const handleSend = useCallback(() => {
    if (isPro === false) {
      void presentPaywall("arnold_send");

      return;
    }

    chat.onSend(attachments);
  }, [attachments, isPro, chat]);

  // A starter prompt goes out exactly as if the User had typed it and pressed
  // Send: with the photos picked, behind the same Pro gate, and, for a free
  // User, back in the composer behind the paywall as a typed one stays.
  const handleStarter = useCallback(
    (text: string) => {
      if (isPro === false) {
        chat.setInput(text);
        void presentPaywall("arnold_send");

        return;
      }

      // A refused try left this same text in the composer: once it goes
      // out, nothing of it stays behind. A different draft is the User's.
      if (chat.sendText(text, attachments)) {
        chat.clearInputIf(text);
      }
    },
    [attachments, isPro, chat]
  );

  const { isBusy, messages, newConversation } = chat;

  // The confirm runs the latest reset, which refuses while a turn runs: one
  // can start while the alert is up.
  const newConversationRef = useRef(newConversation);

  useEffect(() => {
    newConversationRef.current = newConversation;
  }, [newConversation]);

  // It asks before it throws a Conversation away: with messages in
  // it, a destructive confirmation; an empty one resets at once. The header's
  // button and the full-Conversation notice's both come here.
  const askNewConversation = useCallback(() => {
    if (isBusy) {
      return;
    }

    if (messages.length === 0) {
      newConversation();

      return;
    }

    Alert.alert(
      t("arnold.newConversationConfirm.title"),
      t("arnold.newConversationConfirm.message"),
      [
        { style: "cancel", text: t("arnold.newConversationConfirm.cancel") },
        {
          onPress: () => newConversationRef.current(),
          style: "destructive",
          text: t("arnold.newConversationConfirm.confirm"),
        },
      ]
    );
  }, [isBusy, messages.length, newConversation, t]);

  return (
    <>
      <Stack.Screen
        options={{
          headerBackButtonDisplayMode: "minimal",
          headerTitleStyle: {
            fontFamily: "NunitoSans-Bold",
            fontWeight: "bold",
          },
          headerTransparent: true,
          // The title shows the model and picks another from a menu, so the
          // right side holds only New Conversation.
          headerTitle: renderArnoldTitle,
          title: t("arnold.title"),
          unstable_headerRightItems: () => [
            {
              accessibilityLabel: t("arnold.newConversation"),
              disabled: isBusy,
              // The compose icon says it starts something new.
              icon: { name: "square.and.pencil", type: "sfSymbol" },
              label: t("arnold.newConversation"),
              onPress: askNewConversation,
              type: "button",
            },
          ],
        }}
      />
      <ChatProvider
        value={{
          ...chat,
          attachments,
          // The request kept after a purchase, when it couldn't go out, takes
          // the error state's place, with its own way on.
          errorMessage: keptFailed
            ? t("onboarding.planStartFailed.description")
            : chat.errorMessage,
          errorTitle: keptFailed ? t("onboarding.planStartFailed.title") : null,
          isConversationFull,
          onNewConversation: askNewConversation,
          onRemoveAttachment: removeArnoldAttachment,
          onRetryError: keptFailed ? retryKept : undefined,
          onSend: handleSend,
        }}
      >
        <Conversation
          emptyState={
            <ConversationStarters
              description={t("arnold.emptyState.description")}
              disabled={isBusy}
              onStart={handleStarter}
              starters={[
                t("arnold.emptyState.starters.buildPlan"),
                t("arnold.emptyState.starters.reviewActivePlan"),
                t("arnold.emptyState.starters.lastWeek"),
                t("arnold.emptyState.starters.exerciseForm"),
              ]}
              title={t("arnold.emptyState.title")}
            />
          }
        >
          <ConversationScrollButton />
          <PromptInput>
            <PromptInputBody
              // The "+" is a menu that picks at once, and says inside itself
              // which cap is full rather than going dead. It sits inside the
              // composer, as Send does.
              leading={<AddPhotoMenu />}
            >
              <PromptInputTextarea
                placeholder={
                  // Typing while a Plan Proposal waits withdraws it, so the
                  // composer says that's how to ask for something different
                  isProposalWaiting(messages)
                    ? t("arnold.proposal.askForChanges")
                    : t("arnold.composer.placeholder")
                }
              />
              <PromptInputSubmit />
            </PromptInputBody>
          </PromptInput>
        </Conversation>
      </ChatProvider>
    </>
  );
};

const ArnoldScreen = () => {
  const { user } = useUser();

  const {
    data: isPro,
    isFetching: isProFetching,
    isPending: isProPending,
  } = useIsProQuery();

  // Above the runtime, so a remount after a purchase keeps the draft.
  const composer = useMemo(() => createStreamingStore(), []);
  const userId = user?.id ?? "";
  const canResume = isPro !== false;

  // Keyed by User and access: a different User gets their own runtime, and
  // buying Pro remounts it so the saved Conversation resumes. Not while a
  // request kept after a purchase is on its way to Arnold, though: the
  // runtime sending it is the one that sees it echoed, and a remount would
  // leave it neither taken nor failed (FIT-1321). The same User's new key
  // waits until it has landed.
  const keptSending = useKeptArnoldRequest(userId)?.status === "sending";
  // Arnold let the User through (`confirmArnoldAccess`) while the app's own
  // read may still say free: a runtime mounted now may resume, so an answer
  // still streaming when the screen went comes back. Read by eve only as the
  // runtime mounts, so it isn't part of the key: confirming access never
  // remounts the runtime mid-answer.
  const accessConfirmed = useArnoldAccessConfirmed(userId);
  const key = `${userId}:${canResume}`;
  const [runtimeKey, setRuntimeKey] = useState(key);

  if (
    runtimeKey !== key &&
    !(keptSending && runtimeKey.startsWith(`${userId}:`))
  ) {
    setRuntimeKey(key);
  }

  // Wait for the entitlement: a free User's saved Conversation must not
  // resume, since every Arnold request checks Pro.
  if (!user || isProPending) {
    return null;
  }

  return (
    <ArnoldRuntime
      canResume={runtimeKey.endsWith(":true") || accessConfirmed}
      key={runtimeKey}
      userId={user.id}
    >
      <ArnoldChat
        composer={composer}
        isPro={isPro}
        isProFetching={isProFetching}
        userId={user.id}
      />
    </ArnoldRuntime>
  );
};

export default ArnoldScreen;
