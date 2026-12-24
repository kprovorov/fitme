import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
} from "react";
import type { ReactNode } from "react";

import { useAskToDiscardNote } from "~/hooks/note-editing";

/**
 * Which of a Screen's note editors hold text not saved yet, by editor. Read
 * only when asked: a change re-renders nothing, so never read it in render.
 */
type UnsavedNotes = Map<string, boolean>;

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
 * it (nothing outside an `UnsavedNotesProvider`). It stops counting once it
 * closes or goes.
 */
export const useReportUnsavedNote = (isChanged: boolean): void => {
  const notes = useContext(UnsavedNotesContext);
  const editor = useId();

  useEffect(() => {
    if (!notes) {
      return;
    }

    notes.set(editor, isChanged);

    return () => {
      notes.delete(editor);
    };
  }, [editor, isChanged, notes]);
};

/**
 * A Screen's note editors (wrap its content in `UnsavedNotesProvider` with
 * `notes`), and `askBeforeDroppingNotes`, which runs a change once none of
 * them would lose unsaved text by it, asking "Discard your note?" first when
 * one would (Keep Editing changes nothing).
 */
export const useUnsavedNotes = () => {
  const notes = useMemo<UnsavedNotes>(() => new Map(), []);
  const askToDiscard = useAskToDiscardNote();

  const askBeforeDroppingNotes = useCallback(
    (change: () => void) => {
      if ([...notes.values()].some(Boolean)) {
        askToDiscard(change);
      } else {
        change();
      }
    },
    [askToDiscard, notes]
  );

  return { askBeforeDroppingNotes, notes };
};
