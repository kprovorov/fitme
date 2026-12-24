import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
} from "react";
import type { ReactNode } from "react";

import { useAskToDiscardNote } from "~/hooks/note-editing";

/** A note editor as its Screen knows it. */
interface ReportedNote {
  /** Whether it holds text not saved yet. */
  isChanged: boolean;
  /** Drops that text, closing the editor. */
  discard: () => void;
}

/**
 * The Screen's note editors, by editor. Read only when asked: a change
 * re-renders nothing, so never read it in render.
 */
type UnsavedNotes = Map<string, ReportedNote>;

const UnsavedNotesContext = createContext<UnsavedNotes | null>(null);

/**
 * Lets a Screen hear about its own note editors' unsaved text: a change that
 * isn't a navigation (switching Exercise tabs) drops it without their leave
 * guard seeing it. Wrap the Screen's content, then ask before such a change.
 */
export const UnsavedNotesProvider = ({
  children,
  notes,
}: {
  children: ReactNode;
  notes: UnsavedNotes;
}) => (
  <UnsavedNotesContext.Provider value={notes}>
    {children}
  </UnsavedNotesContext.Provider>
);

/**
 * A note editor saying whether it holds unsaved text, to the Screen around
 * it (nothing outside an `UnsavedNotesProvider`), and how to drop it, should
 * the User discard it for a change that leaves the editor on screen (the
 * picker opening over it). It stops counting once it closes or goes.
 */
export const useReportUnsavedNote = (
  isChanged: boolean,
  discard: () => void
): void => {
  const notes = useContext(UnsavedNotesContext);
  const editor = useId();
  const latestDiscard = useRef(discard);

  useEffect(() => {
    latestDiscard.current = discard;
  }, [discard]);

  useEffect(() => {
    if (!notes) {
      return;
    }

    notes.set(editor, {
      discard: () => latestDiscard.current(),
      isChanged,
    });

    return () => {
      notes.delete(editor);
    };
  }, [editor, isChanged, notes]);
};

/**
 * A Screen's note editors (wrap its content in `UnsavedNotesProvider` with
 * `notes`), and `askBeforeDroppingNotes`, which runs a change once none of
 * them would lose unsaved text by it, asking "Discard your note?" first when
 * one would: Discard drops the text, closing its editor, then runs the
 * change; Keep Editing changes nothing.
 */
export const useUnsavedNotes = () => {
  const notes = useMemo<UnsavedNotes>(() => new Map(), []);
  const askToDiscard = useAskToDiscardNote();

  const askBeforeDroppingNotes = useCallback(
    (change: () => void) => {
      const changed = [...notes.values()].filter(({ isChanged }) => isChanged);

      if (changed.length === 0) {
        change();

        return;
      }

      askToDiscard(() => {
        for (const note of changed) {
          note.discard();
        }

        change();
      });
    },
    [askToDiscard, notes]
  );

  return { askBeforeDroppingNotes, notes };
};
