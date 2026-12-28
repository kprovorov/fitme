# Fitme

A personal workout planner: a person signs up, fills in a fitness profile, builds workout plans by hand or with Arnold, and logs workouts against them.

## Language

### Identity

**User**: A person's identity as held by Clerk: id, email, name and sign-in methods. Fitme does not store Users; it stores data owned by a User, keyed by the User's Clerk id. _Avoid_: Account, auth user, member

**Profile**: What a User tells Fitme about themselves for training: gender, age, height, weight and Training preferences, any of which may be left unset, and their measurement system, which is always set. A User has at most one Profile and may have none. _Avoid_: User profile, user data, account details

**Training preferences**: How a User wants to train, kept in their Profile: goal, experience level, training days a week, workout duration and place, any of which may be left unset. A Plan has these details of its own, so changing a Training preference never changes a Plan, and the Weekly goal still comes from the active Plan. _Avoid_: Training settings, plan settings, questionnaire

**App language**: The language Fitme speaks to a User in: one of the languages Fitme supports, taken from the User's device settings and never stored. Portuguese has Brazilian and European variants; Chinese has Simplified and Traditional scripts. How dates and numbers look follows the device's region. _Avoid_: Locale, lang, UI language

**Profile photo**: The picture a User chooses to show next to their name. It belongs to the User, as their name does, not to the Profile. A User without one shows the default picture Clerk gives every User. _Avoid_: Avatar, profile picture, userpic

**Subscription**: Whether a User has Fitme Pro, which unlocks Arnold and AI-built Plans, or is on Free. Pro is billed through an app store and may be a trial, renewing or cancelled-but-still-active. _Avoid_: Plan, tier, membership

**User id**: The Clerk identifier of a User. The single key under which all User-owned data (Profile, Plans, Workouts, Conversations) is stored and authorised. _Avoid_: UUID, auth uid, sub

**Visitor**: A person browsing the marketing site. The site has no sign-in, so a Visitor is never linked to a User, even when they are the same person. _Avoid_: User (for someone on the site), guest, anonymous user

**Cookie choice**: A Visitor's answer to the cookie banner: accepted or rejected. A Visitor who hasn't answered has none, and can change it at any time. _Avoid_: Consent (only an accepted Cookie choice is one), opt-in, preferences, statistics

### Training

**Plan**: A training programme of several Routines owned by one User, built by the User or by Arnold; a Plan doesn't record which. It always has a name and a training frequency; its goal, place, experience level and workout duration may be left unset. At most one Plan is active per User at a time. A deleted Plan is gone from the User's Plans for good; the Workouts done from it stay. _Avoid_: Archive (for deleting a Plan)

**Routine**: A single training day inside a Plan: an ordered list of exercises with target sets. The Muscle groups a Routine trains are the primary Muscle groups of its Exercises, the ones with the most sets first. _Avoid_: Workout (the training itself, never the plan for it), template, training day

**Next Routine**: The Routine a User should do next: the Routine of their open Workout when it's in their active Plan, else the first Routine in their active Plan's rotation. Finishing a Workout moves its Routine to the end of the rotation. _Avoid_: Next Workout, today's workout, upcoming workout, current workout

**Workout**: One occurrence of a User performing a Routine, with the sets actually completed. At most one Workout per User can be open at a time: another Routine can't be started until it's finished or discarded. _Avoid_: Workout Session, session (a sign-in session), training log

**Discard**: Ending an open Workout without keeping it, as if it had never been started: its logged sets are gone for good and its Routine keeps its place in the Plan. Only an open Workout can be discarded; removing a finished one is deleting it. _Avoid_: Cancel, abandon, delete (for an open Workout)

**Forgotten Workout**: An open Workout in which no set has been logged for 3 hours, counted from its start when none has been logged at all. Fitme finishes it automatically, as finished at the moment its last set was logged, or discards it when no set was logged. Never reopened; its Plan Update isn't offered. _Avoid_: Abandoned workout, expired workout, auto-stopped workout

**Weekly goal**: The number of Workouts a User aims to complete in a Monday–Sunday week, taken from their active Plan's training frequency and retained for that week; frequency changes apply from the following Monday. Only finished Workouts with at least one set containing positive reps count toward it. _Avoid_: Weekly target, workout quota

**Weekly streak**: Consecutive weeks in which a User meets their Weekly goal; a first partial week may start a streak without a penalty for missing that partial week's goal. Meeting the current week's goal extends the streak immediately, an unfinished current week preserves it until the week ends, and a missed completed week or a completed week without a known goal breaks it. _Avoid_: Daily streak, training streak

**Lifetime totals**: How much a User has trained since joining: the number of their Workouts that count (finished, with at least one set containing positive reps, the Weekly goal's rule), the time those took and the volume lifted in them, in the User's unit. History's month overview counts the same Workouts for one month. _Avoid_: Stats, all-time stats, lifetime stats

**Personal record (PR)**: A logged set with positive reps that exceeds the User's highest weight for the same Exercise in earlier finished Workouts, or exceeds the highest reps recorded at that highest weight; explicit zero weight allows bodyweight rep records while missing weight does not. First-ever results establish a baseline, ties earn no record, and an earned record is retained when the User changes measurement system. _Avoid_: Workout record, best workout

**Previous set**: What a User did last time in a set: the set with the same number in the most recent earlier-started Workout in which they logged the same Exercise with positive reps, in any Plan or Routine. Sets with zero reps don't count, and the Workout being looked at never counts itself; when the earlier Workout had the Exercise more than once, the first one counts. _Avoid_: Last set (the final set of an Exercise), history, previous result

**Plan Update**: The Exercise changes a finished Workout suggests to its Routine: Exercises replaced, added or removed, an Exercise whose every set was removed counting as removed. Sets added to or removed from an Exercise that stays are never part of it. The User accepts or declines it once. Accepted, the Routine takes those changes, a replaced or added Exercise with what the User logged as its targets. _Avoid_: Plan changes, plan diff

**Note**: A short plain text a User keeps on one thing they train with: an Exercise (shown wherever they do that Exercise, in any Plan) or a logged set of a Workout (shown with that set from then on). Each has at most one, and it can be changed or cleared at any time. Notes are private: no other User ever sees them. A Plan also carries a note of its own, older and longer. _Avoid_: Comment (kept for what Users will say to each other), memo

**Exercise**: A named movement from the Library, independent of any User, identified by its Exercise slug. Plans and Workouts refer to Exercises; they never own them.

**Exercise slug**: The readable identifier of an Exercise (`bench-press`): lowercase letters and digits joined by single hyphens. It doesn't change when the Exercise's name does. Only replacing the Library changes slugs. When it does, every stored slug is rewritten to its replacement, and the old slug stops existing. _Avoid_: Exercise id, exercise uuid

**Muscle group**: A body area an Exercise works, one of a fixed list: chest, back, shoulders, biceps, triceps, forearms, core, traps, lower back, glutes, quadriceps, hamstrings, adductors, calves, tibialis, neck. An Exercise has one or more primary Muscle groups (what it mainly trains, which the Library's filter goes by) and may have secondary ones. _Avoid_: Muscle, body part, target

**Equipment**: The gear an Exercise needs, from a fixed list (bodyweight, dumbbell, barbell, machine, cable, kettlebell, band, bench, pull-up bar, parallel bars, bicycle, weight plate, box, stability ball, backpack, medicine ball, sled, towel, TRX, battle ropes, dowel, slider, foam roller, wrist roller). An Exercise lists all the Equipment it needs, at least one. Bodyweight means the User's body is the load, not that nothing else is needed: a pull-up is bodyweight and pull-up bar. _Avoid_: Gear, implement, apparatus, tools

**Movement pattern**: The kind of movement an Exercise is (a push, a pull, a hinge, a squat, …), from a fixed list. Each Exercise has one or two. _Avoid_: Movement type, category

**Difficulty**: How hard an Exercise is to learn and perform: beginner, intermediate or advanced. Each Exercise has exactly one. _Avoid_: Level, experience level (that's the User's)

### Library

**Library**: Everything Fitme offers to every User, independent of any one User: every Exercise (names, muscle groups, Equipment, movement patterns, Difficulty, descriptions, steps, common mistakes, benefits, thumbnails and videos), written in English and translated into other App languages. Owned by the private `fitme-library` repository, served by the Public API, and not stored in Postgres. Content is added, never removed, except when the whole Library is replaced (see Exercise slug). _Avoid_: Exercise Library, exercise catalog, exercise database, exercises table

### Arnold

**Arnold**: Fitme's AI that a User talks to about their training. _Avoid_: Coach, AI coach, agent, AI agent, assistant, chatbot

**Conversation**: One thread of messages between a User and Arnold. A User works in one current Conversation at a time; past ones are not kept beyond a limited retention period and are wiped when the User deletes their account. Never a thread with a human Coach. _Avoid_: Chat, thread, session

**Attachment**: An image a User adds to a message to Arnold. It belongs to the Conversation it was sent in and lives exactly as long as that Conversation. _Avoid_: Upload, file, media, photo

**Plan Proposal**: A new Plan, or changes to an existing Plan, that Arnold suggests in a Conversation. Nothing is saved until the User accepts it, and every change Arnold makes to a Plan goes through one. The User accepts it, declines it, or asks Arnold for something different, which replaces it with a new one; only the newest can be accepted. It belongs to the Conversation it was made in. Never the Plan Update, which a finished Workout suggests. _Avoid_: Plan Update, draft, suggestion, plan card

### Coaching

**Coach**: A real person who trains Users through Fitme. Never Arnold. _Avoid_: Trainer, PT, personal trainer

### Creators

**Creator**: A person Fitme has accepted to promote it publicly in return for a share of the Fitme Pro payments they bring. Not a Coach, who trains Users, though one person can be both. _Avoid_: Influencer, affiliate, partner, ambassador

**Creator code**: The short code a Creator gives their audience. A User who enters one before ever paying for Fitme Pro is linked to that Creator for good; a User has at most one and can't change it. Users read it as "promo code". _Avoid_: Affiliate code, referral code, discount code, coupon

### Public API

**Public API**: The one HTTP contract (`apps/api`, `/v1`) every caller uses to read and write a User's data: Fitme's own apps and anyone else's alike. There is no separate internal API; a route may be restricted to First-party apps, but it is still part of the same contract. _Avoid_: REST API, internal API, BFF, backend

**Data API**: Supabase's generated REST API over Postgres. No app reads or writes a User's data through it; that goes through the Public API only. _Avoid_: Supabase API, PostgREST

**First-party app**: Fitme's own mobile or web app, calling the Public API with the User's Clerk session. _Avoid_: Client, frontend, internal caller

**Third-party app**: Someone else's app that a User has connected to Fitme through OAuth, acting on that User's behalf. _Avoid_: Integration, partner, client, OAuth app

**API key**: A secret a User creates to call the Public API as themselves, for their own scripts and tools. _Avoid_: Token, personal access token, secret key

### Marketing screenshots

**Scene**: A particular moment in Fitme chosen for a marketing screenshot, defined by the screen, its content and what the User is doing. The same Scene can be shown in every App language.

**Bare screenshot**: A full-screen capture of Fitme in use, including the status bar and the visible app content. _Avoid_: Raw export

**Framed screenshot**: A Bare screenshot surrounded by an illustrated device frame, ready to use in marketing materials. _Avoid_: Screenshot set, Store listing screenshot

### Store

**Store listing**: Fitme's public page in an app store: its text and screenshots, in each Listing locale. _Avoid_: Metadata, store page, App Store page

**Listing locale**: A language a Store listing is published in, named by that store's own code (on the App Store: `en-US`, `uk`). Not an App language: the stores offer different languages from the app, under different names. _Avoid_: Locale, store language, `uk-UA`

**Screenshot set**: The one to ten screenshots a Store listing shows for one Listing locale on one device size, in display order. _Avoid_: Screenshots folder, gallery
