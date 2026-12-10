import { reportError } from "@fitme/observability/node";
import { eveChannel } from "eve/channels/eve";

import { claimSession } from "../lib/claim-session";
import { clerkSession } from "../lib/clerk-auth";
import { evalRunner } from "../lib/eval-runner";
import { createProCheck } from "../lib/pro-access";
import {
  accountDeletionReset,
  accountDeletionSessionAccess,
} from "../lib/reset-auth";
import { attachmentUploadPolicy } from "../lib/upload-policy";

// Clerk session tokens of Pro Users, plus apps/webhooks' reset secret (reset
// routes only, for account deletion). No localDev() or vercelOidc() fallback,
// so a request without either gets a 401 everywhere, including locally. The
// one exception is the dev server a local `eve eval` boots (evalRunner), so
// evals can stub tools without a Clerk token or a database. A session serves
// only its members (eve 1.10+): the User who started it, plus the reset
// secret on the reset route (accountDeletionSessionAccess).
export default eveChannel({
  auth: [
    accountDeletionReset(),
    clerkSession({
      checkPro: createProCheck(),
      claimSession,
      report: reportError,
    }),
    evalRunner(),
  ],
  sessionAccess: accountDeletionSessionAccess,
  uploadPolicy: attachmentUploadPolicy,
});
