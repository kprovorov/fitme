----------------------------- MODULE Workouts -----------------------------
EXTENDS Naturals, FiniteSets

CONSTANTS KeyMode, TwoUsers
VARIABLES rows, phase, routine

vars == <<rows, phase, routine>>
Writers == 1..3
Workouts == 0..3
Owners == <<"user1", "user1", IF TwoUsers THEN "user2" ELSE "user1">>
Routines == <<"routineA", "routineB", IF TwoUsers THEN "routineC" ELSE "routineA">>
Owner(w) == IF w = 0 THEN "user1" ELSE Owners[w]
OpenFor(u) == {w \in Workouts : rows[w] = "open" /\ Owner(w) = u}

(* SQL NULLs are distinct in an ordinary unique index on the Routine column. *)
SameKey(w, t) ==
  CASE KeyMode = "user" -> Owner(w) = Owner(t)
    [] KeyMode = "routine" -> routine[w] # "none"
                               /\ routine[w] = routine[t]
    [] OTHER -> FALSE

Busy(t) == \E w \in Workouts \ {t} :
  rows[w] \in {"pending", "open"} /\ SameKey(w, t)

Init ==
  /\ rows \in [Workouts -> {"absent", "open"}]
  /\ \A t \in Writers : rows[t] = "absent"
  /\ phase = [t \in Writers |-> "ready"]
  /\ routine = [w \in Workouts |-> IF w = 0 THEN "none" ELSE Routines[w]]

(* findOpenWorkout is a READ COMMITTED statement, not an insert lock. *)
ReadOpen(t) ==
  /\ phase[t] = "ready"
  /\ phase' = [phase EXCEPT ![t] =
        IF OpenFor(Owners[t]) = {} THEN "readEmpty" ELSE "done"]
  /\ UNCHANGED <<rows, routine>>

(* The unique index reserves a key even for an uncommitted insertion.
   A writer that bypasses the service may insert directly from ready. *)
Insert(t) ==
  /\ phase[t] \in {"ready", "readEmpty"}
  /\ ~Busy(t)
  /\ rows' = [rows EXCEPT ![t] = "pending"]
  /\ phase' = [phase EXCEPT ![t] = "inserted"]
  /\ UNCHANGED routine

(* ON CONFLICT after the winning insertion commits; SQL errors for a raw
   writer have the same no-write effect for this safety property. *)
Conflict(t) ==
  /\ phase[t] \in {"ready", "readEmpty"}
  /\ \E w \in Workouts \ {t} : rows[w] = "open" /\ SameKey(w, t)
  /\ phase' = [phase EXCEPT ![t] = "done"]
  /\ UNCHANGED <<rows, routine>>

Commit(t) ==
  /\ phase[t] = "inserted"
  /\ rows' = [rows EXCEPT ![t] = "open"]
  /\ phase' = [phase EXCEPT ![t] = "done"]
  /\ UNCHANGED routine

Rollback(t) ==
  /\ phase[t] = "inserted"
  /\ rows' = [rows EXCEPT ![t] = "absent"]
  /\ phase' = [phase EXCEPT ![t] = "done"]
  /\ UNCHANGED routine

(* Only the commit that frees the key is observable to an insertion.
   Uncommitted finishes/deletes keep the old key; their rollbacks stutter. *)
Finish(w) ==
  /\ rows[w] = "open"
  /\ rows' = [rows EXCEPT ![w] = "finished"]
  /\ UNCHANGED <<phase, routine>>

Delete(w) ==
  /\ rows[w] \in {"open", "finished"}
  /\ rows' = [rows EXCEPT ![w] = "deleted"]
  /\ UNCHANGED <<phase, routine>>

(* ON DELETE SET NULL can orphan an open Workout without finishing it. *)
RemoveRoutine(w) ==
  /\ rows[w] \in {"open", "finished"}
  /\ routine[w] # "none"
  /\ routine' = [routine EXCEPT ![w] = "none"]
  /\ UNCHANGED <<rows, phase>>

Done ==
  /\ \A t \in Writers : phase[t] = "done"
  /\ UNCHANGED vars

Next ==
  \/ \E t \in Writers : ReadOpen(t)
  \/ \E t \in Writers : Insert(t)
  \/ \E t \in Writers : Conflict(t)
  \/ \E t \in Writers : Commit(t)
  \/ \E t \in Writers : Rollback(t)
  \/ \E w \in Workouts : Finish(w)
  \/ \E w \in Workouts : Delete(w)
  \/ \E w \in Workouts : RemoveRoutine(w)
  \/ Done

OneOpenPerUser == \A u \in {Owners[t] : t \in Writers} \cup {"user1"} :
  Cardinality(OpenFor(u)) <= 1

=============================================================================
