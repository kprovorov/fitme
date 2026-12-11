const WORD_SEPARATORS = /-+/u;

/**
 * Splits a full name on its first space into Clerk's first and last name; a
 * single word becomes the first name.
 */
export const splitName = (name: string) => {
  const trimmed = name.trim();
  const separator = trimmed.indexOf(" ");

  if (separator === -1) {
    return { firstName: trimmed, lastName: "" };
  }

  return {
    firstName: trimmed.slice(0, separator),
    lastName: trimmed.slice(separator + 1).trim(),
  };
};

/**
 * A readable name made from an Exercise slug (`barbell-back-squat` →
 * `Barbell back squat`), for an Exercise the Library can't resolve: unknown
 * to it, or the Library unavailable. Never blank: a slug with no words is
 * its own name.
 */
export const exerciseNameFromSlug = (slug: string): string => {
  const words = slug.split(WORD_SEPARATORS).filter(Boolean).join(" ");

  return words ? words.charAt(0).toUpperCase() + words.slice(1) : slug;
};
