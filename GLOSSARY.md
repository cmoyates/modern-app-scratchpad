# Remote assessment

An assessor runs remote, one-on-one image-hotspot assessments with the people they assess, in temporary live sessions with two-way video. Management data lives in D1; each live session lives in its own Durable Object until it ends. Notes, the earlier reference app, is being retired (#33) and has no terms here.

## People and roles

**Assessor**: The one permanent, signed-in user. Owns subjects and attempts, and acts as the presenter in a session. _Avoid_: user, admin, clinician, examiner

**Subject**: A person being assessed, kept as a record the assessor owns. Never an account. _Avoid_: patient, client, student, candidate

**Presenter**: The assessor's role in a live session. Controls progression and the session's ending. _Avoid_: host, admin, teacher

**Viewer**: The accountless role in a live session, usually the subject, joining from a browser through an invitation. _Avoid_: guest (as a role name), attendee, participant

**Participant**: Either the presenter or the viewer in a live session. `system` is not a participant. _Avoid_: user, member

## Assessment library

**Assessment library**: The global, seeded, read-only set of assessment definitions and their stimuli. _Avoid_: catalogue, bank, test bank

**Assessment definition**: An assessment's content: its questions and options. Published as immutable, numbered versions. _Avoid_: test, quiz, template, form

**Definition version**: One immutable version of an assessment definition. An attempt pins exactly one. _Avoid_: revision, edition, draft

**Question**: One step of an assessment definition: a stimulus and the regions on it. Today every question is an image-hotspot question. _Avoid_: item, slide, card, prompt

**Stimulus**: The image a question shows, stored once under the SHA-256 of its bytes and served only through a short-lived signed URL. _Avoid_: picture, photo, image (alone), asset (alone)

**Region**: A tappable rectangle on a stimulus, in coordinates normalized to the image. A question has at least two, and on overlap the later one wins. _Avoid_: hotspot (alone), target, zone, area, option

**Correct region**: The region that scores as right for a question. Presenter-only; absent when a question has no single correct region. _Avoid_: answer key, solution

## Attempts and live sessions

**Attempt**: One subject taking one definition version. Moves `created` → `live` → `completed`, `incomplete` or `discarded`, and never changes after that. _Avoid_: test, run, sitting, assessment (for the instance)

**Live session**: The temporary, real-time part of an attempt: one Durable Object, from start until finalization. _Avoid_: call, meeting, room (the Durable Object class is `SessionRoom`, but the concept is the session)

**Invitation**: A one-time, expiring link the presenter issues for the viewer. Only an explicit Join exchanges it for a credential. _Avoid_: invite code, join token, magic link

**Credential**: A signed, session-scoped proof of a participant's role, with an expiry and a generation that can be bumped to revoke it. _Avoid_: token, session token, auth token

**Seat**: The single viewer place in a session, bound to the first browser that redeems the invitation. A newer invitation replaces it. _Avoid_: slot, spot, guest access (for the seat itself)

**Tap**: A participant's touch on a stimulus. Every tap is kept; the latest tap on a question is its answer. _Avoid_: click, selection, response

**Answer**: The region of the latest tap on a question, or "no region" when the tap hit none. _Avoid_: response, choice, selection

**Selection feedback**: The green border both screens show on the selected region. It means selected, never correct. _Avoid_: highlight, correctness feedback

**Ending**: How a live session stops, always final: completed, save and exit, exit without saving, or expired. _Avoid_: close, cancel, abort

**Resume window**: The 10 minutes after the last participant disconnects during which the session can be resumed. Any reconnect cancels it. _Avoid_: grace period, timeout

**Session cap**: The 4-hour absolute limit on a live session, counted from its first start. _Avoid_: max duration, TTL

**Finalization**: The single write of an ending's results to D1, after which the live session clears its own storage. _Avoid_: sync, flush, save (alone)

**Attempt results**: The taps, answers, scores and session outcome that finalization writes for an attempt. _Avoid_: report, score sheet
