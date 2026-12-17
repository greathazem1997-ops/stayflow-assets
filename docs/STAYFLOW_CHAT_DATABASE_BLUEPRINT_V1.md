# StayFlow Chat — Database Blueprint V1

**Status:** Design draft — not approved for database execution  
**Prepared:** 2026-12-17  
**Repository:** `stayflow-assets`  
**Production impact:** None. This document does not authorize or perform any database change.

## 1. Objective

Design one shared messaging foundation for StayFlow while keeping SaaS company conversations, Marketplace conversations, and support workflows strictly isolated by authorization scope.

The system must support:

1. Internal employee-to-employee chat inside one SaaS company.
2. Guest-to-Host conversations in the Marketplace, including pre-booking inquiries.
3. AI-first support for all StayFlow users, with an explicit human handoff.
4. Separate Company Management and StayFlow Platform Management support queues.

## 2. Decisions confirmed

| Area | Decision |
|---|---|
| User identity | One Supabase Auth identity per person; use `auth.users.id` as the canonical user ID. |
| Guest access | Marketplace guests must log in before messaging. |
| Internal chat access | All employees/users with valid membership in the same company may message one another. |
| Internal privacy | Owner/Admin do not automatically gain access to private employee conversations. |
| AI Support audience | All user groups: SaaS employees, Marketplace Hosts, and Guests. |
| Human escalation | Both Company Management and StayFlow Platform Management, selected by issue ownership and authorization. |
| Marketplace roles | A user may be both Host and Guest using the same Auth account. |
| First-time listing publication | A Host's first publication of each listing requires StayFlow approval. After approval, the listing may be published; StayFlow retains the ability to pause or archive it. |
| Changes after publication | Only material changes require StayFlow review. Routine edits may go live immediately. A submitted material revision must not replace the currently published version until approved. |
| Production safety | Audit and design first. No Production migration or data mutation without separate explicit approval. |
| Host account deletion | A Host account with owned listings cannot be closed/deleted until ownership is transferred or the listings are archived; preserve historical ownership records. |

## 3. Existing-system findings and constraints

The read-only Production review found an existing SaaS identity and company model including `profiles`, `companies`, `properties`, `reservations`, `guests`, and related operational tables.

Important distinctions:

- `profiles.id` is the existing application identity associated with Supabase Auth. Chat should reference the canonical Auth user ID, not `employees.id`.
- `employees` is an operational HR table and must not be treated as the identity directory or required for every user.
- The existing `guests` table is part of the SaaS operational guest/reservation workflow. It is not the Marketplace login identity model.
- The reviewed Production schema did not contain a ready Marketplace listing/host/co-host model or Chat tables.
- Existing notifications are company-oriented and rely on company context. They should not be reused as a universal notification model for Marketplace guests and other cross-scope users.
- Existing SaaS `reservations` must not be assumed to represent Marketplace bookings. Marketplace booking schema and its relationship to conversations must be designed separately.
- Existing authorization patterns and the StayFlow default-deny security model must be respected. The exact current policies and helper functions must be revalidated before writing executable migrations.

These are audit observations, not permission to alter the existing objects.

## 4. Logical architecture

```text
                         Supabase Auth
                         auth.users.id
                               |
                 +-------------+-------------+
                 |                           |
          SaaS identity                 Marketplace identity
       profiles / companies          marketplace_profiles
       company membership            listings / listing_members
                 |                           |
                 +-------------+-------------+
                               |
                       Shared Chat Engine
             conversations / participants / messages
                  attachments / reads / settings
                               |
                     Support workflow layer
               support cases / assignments / queues
                               |
              +----------------+----------------+
              |                                 |
       Company Management              Platform Management
```

A shared message engine does not mean shared visibility. Every conversation has a scope and every read/write must be authorized against that scope.

## 5. Proposed data model

Names below are proposed names for new objects. They are not claims that these tables already exist.

### 5.1 Marketplace identity and listing access

#### `marketplace_profiles`

Marketplace-facing profile data keyed by `user_id`, referencing `auth.users(id)`.

Suggested fields:

- `user_id` — primary key and Auth user reference.
- `display_name`
- `avatar_path`
- `phone` — only if needed and subject to privacy rules.
- `created_at`, `updated_at`

A user can act as a Guest or Host based on their relationship to a listing and conversation. Do not create separate Auth identities for Host and Guest roles.

#### `marketplace_listings`

Marketplace listing records.

Suggested fields:

- `id`
- `host_user_id`
- `source_property_id` — nullable reference to an existing SaaS property only when a host intentionally links that property.
- `title`, `description`, `status` (`draft`, `pending_review`, `published`, `paused`, `archived`)
- First publication must pass a StayFlow moderation/approval workflow. Hosts may submit a draft for review but must never be able to set `published` directly. Subsequent edits to an already published listing need a separately defined moderation rule; until approved, the live version should not be overwritten.
- `created_at`, `updated_at`

Standalone Marketplace listings must be possible for hosts who do not use the SaaS property-management product. If a listing is linked to a SaaS property, define a single source of truth and synchronization rules before implementation; do not silently duplicate editable property data.

#### Listing change and moderation policy

The moderation workflow applies to every listing's first publication and to material changes after publication. The following field-level classification is the approved product rule for the initial implementation.

**Routine edits — may go live immediately without StayFlow approval**

- Correct spelling, punctuation, formatting, and minor wording that does not change the actual offer.
- Change nightly/weekly prices, discounts, seasonal rates, and pricing rules. Price changes remain routine even when the amount changes substantially.
- Update calendar availability.
- Update contact details and ordinary check-in/check-out instructions.
- Add photos that accurately represent the same unit and do not materially change how the property is represented.
- Make other minor clarifications that do not alter a factual feature or the nature of the accommodation.

**Material edits — must be submitted as a new revision and approved by StayFlow**

- Change the property's address, location, or map position.
- Change accommodation type (for example, Apartment, Villa, or Hotel).
- Change the number of bedrooms or bathrooms.
- Change the maximum guest capacity.
- Materially change the declared floor area/size.
- Add or remove a core amenity that materially affects the offer, such as a swimming pool or parking.
- Rewrite the description in a way that changes the nature of the offer or a material fact about the property.
- Replace or edit primary photos in a way that materially changes the represented unit or could mislead guests about its actual condition/features.
- Change ownership or the identity of the listing's Host.

**Revision behavior and enforcement**

- The currently approved listing version remains visible while a material revision is pending or rejected.
- A rejected revision does not alter the currently published version. The Host may revise and resubmit it.
- A first-time listing still requires StayFlow approval before it can be published.
- StayFlow moderation decisions must be server-authorized and recorded in an audit history, including reviewer, decision, timestamp, and reason.
- Do not implement material edits by overwriting the live listing row and then trying to restore it on rejection. Use a version/revision model (for example, a listing revisions table plus a pointer or snapshot for the currently published revision).
- Classification must be enforced server-side using the changed fields and trusted state. Never trust a client-provided "routine/material" flag.
- The classification above is the initial product rule. Any field not explicitly listed must be assessed by whether it changes a material fact or the nature of the offer; ambiguous cases should be routed for StayFlow review.


#### Listing revisions and moderation audit

Use immutable listing snapshots so a pending edit can never overwrite the public version.

**Proposed marketplace_listing_revisions**

- id — UUID primary key.
- listing_id — parent listing.
- revision_number — monotonically increasing per listing; unique with listing_id.
- revision_data — complete, validated snapshot of the guest-visible listing fields for this revision (including title, description, location, accommodation type, rooms, bathrooms, capacity, area, amenities, photos, and other approved listing attributes).
- change_class — initial_submission, routine, or material; assigned by trusted server-side comparison, never accepted as authoritative from the browser.
- status — draft, pending_review, approved, rejected, or superseded.
- base_published_revision_id — the published revision against which a material change was prepared, when applicable.
- submitted_by, submitted_at
- reviewed_by, reviewed_at, review_reason
- created_at

A submitted revision is immutable. If a Host needs to correct a pending or rejected submission, create a new draft/revision linked to the same listing; do not rewrite the submitted snapshot or its review history.

**Changes to marketplace_listings**

Keep the listing's operational lifecycle separate from revision review:

- status — draft, pending_review, published, paused, or archived.
- current_published_revision_id — nullable pointer to the snapshot currently visible to guests.
- next_revision_number — server-managed counter or equivalent safe sequence mechanism.
- host_user_id — ownership remains on the listing record.

Do not use status='pending_review' for a material edit to an already published listing. In that case, the listing remains published and its current_published_revision_id continues pointing to the old approved snapshot while the new revision has status='pending_review'. For a first-time submission, there is no published snapshot yet, so the listing can be pending_review.

**Proposed listing_moderation_events**

Append-only audit history with:

- id, listing_id, revision_id
- event_type — submission, approval, rejection, changes requested, pause, archive, or restore.
- actor_user_id
- reason / moderator note
- created_at
- Optional structured metadata for the field-level decision, without storing unnecessary personal data.

Application roles must not be able to update or delete audit rows. Events should be written by trusted server-side functions in the same transaction as the state change. The exact StayFlow moderator authorization check must use the project's verified platform-admin permission model; do not assume an Owner/Admin role is sufficient.

**Server-side workflow**

1. Host edits a draft. On submit, the server validates the complete snapshot and compares it with the current approved snapshot.
2. For a first listing submission, create an initial_submission revision in pending_review; the listing remains unpublished.
3. For an existing listing, routine-only changes create an automatically approved revision and atomically advance current_published_revision_id.
4. If any material field changes, create a material revision in pending_review; leave the current published pointer and listing status unchanged.
5. An authorized StayFlow moderator approves or rejects the exact submitted revision. Approval atomically marks it approved, advances the published pointer, updates listing lifecycle status when appropriate, and appends an audit event. Rejection marks only that revision rejected and appends an audit event; the old public pointer remains unchanged.
6. A material revision must be rechecked against its base_published_revision_id at approval time. If the live version changed since submission, require rebase/resubmission rather than silently applying a stale snapshot.
7. Hosts cannot directly set listing lifecycle status to published, alter the current published pointer, change revision status, or write moderation events.

**Transaction and concurrency safeguards**

- Use one trusted database function/Edge Function boundary for submission and another for moderation decisions; keep authorization and state changes atomic.
- Prevent two simultaneous submissions from allocating the same revision number.
- Prevent approval of a revision that is not pending, belongs to another listing, or has a stale base version.
- Approval/rejection must be idempotent or safely reject repeated decisions.
- Validate the snapshot schema and field types server-side; do not treat arbitrary JSON as publishable listing content.
- Public Marketplace reads must resolve only through current_published_revision_id for listings with status='published'.

This is a logical design only. The concrete SQL, foreign-key cycle handling, function privileges, RLS policies, and moderator identity check remain subject to a separate schema/security review.

#### `listing_members`

Listing-level Host/Co-host membership and access.

Suggested fields:

- `listing_id`
- `user_id`
- `member_role` — e.g. Host or Co-host.
- `can_view_conversations`
- `can_reply_to_conversations`
- `created_at`

A Co-host may only access conversations for listings where they have explicit permission. Permissions must be checked server-side and in RLS; client-side hiding is not authorization.

### 5.2 Shared Chat Engine

#### `chat_conversations`

Suggested fields:

- `id`
- `scope` — constrained to `internal`, `marketplace`, or `support`.
- `conversation_type` — e.g. `direct` or `group`.
- `company_id` — required for internal conversations; otherwise nullable.
- `listing_id` — required for Marketplace listing conversations; otherwise nullable.
- `created_by`
- `subject` — optional.
- `last_message_at`
- `created_at`, `updated_at`

Add database constraints so a conversation cannot carry contradictory scope references. Support-specific context should be represented deliberately, not by overloading `company_id` or `listing_id`.

#### `chat_participants`

Suggested fields:

- `conversation_id`
- `user_id`
- `participant_role`
- `joined_at`
- `last_read_at`
- `muted_at` — optional.

Use a unique constraint on `(conversation_id, user_id)`. Participant membership alone is not sufficient for all scopes: authorization must also validate company membership or listing membership and current permissions.

#### `chat_messages`

Suggested fields:

- `id`
- `conversation_id`
- `sender_kind` — `user`, `ai`, or `system`.
- `sender_user_id` — required for user messages; null for AI/system messages.
- `body`
- `message_type` — e.g. text, attachment, system event.
- `reply_to_message_id` — optional.
- `created_at`, `edited_at`, `deleted_at`

Enforce valid sender combinations with database constraints. Preserve an audit trail for edits/deletions according to the product's retention policy.

#### `chat_attachments`

Suggested fields:

- `id`
- `message_id`
- `conversation_id`
- `storage_path`
- `file_name`
- `mime_type`
- `file_size`
- `uploaded_by`
- `created_at`

Files must be stored in a private Storage bucket. Access should be granted only after checking conversation access; use short-lived signed URLs where appropriate.

#### `chat_message_reads`

Per-user read receipts, with a unique key on `(message_id, user_id)`. This can be used for group conversations and reliable unread counts.

#### `chat_user_settings`

Per-user preferences such as notification settings, sound preference, and availability indicators. Do not store sensitive presence details unnecessarily.

#### `chat_notifications`

A user-scoped notification table independent of company context.

Suggested fields:

- `id`
- `user_id`
- `conversation_id`
- `message_id` — nullable.
- `notification_type`
- `read_at`
- `created_at`

This avoids forcing Marketplace users and guests into the existing company-bound notifications model.

### 5.3 Marketplace booking association

Do not attach Marketplace chat to the existing SaaS `reservations` table by assumption.

Once the Marketplace booking schema is designed, add a dedicated association such as `chat_conversation_booking_links` with explicit foreign keys to the Marketplace booking entity. A conversation can begin before a booking exists and later be associated with the resulting booking.

### 5.4 Support workflow

#### `support_cases`

Suggested fields:

- `id`
- `conversation_id`
- `requester_user_id`
- `scope` — company or platform.
- `company_id` — required only for company-owned cases.
- `category`, `priority`, `status`
- `subject`
- `created_at`, `updated_at`, `closed_at`

#### `support_departments`

Defines support queues such as Company Management and StayFlow Platform Management. Queue membership and permissions must be explicit.

#### `support_assignments`

Tracks the assigned authorized agent/team, assignment time, and assignment history.

#### `support_internal_notes`

Private staff-only notes, never exposed to the requester or ordinary conversation participants.

#### `support_ai_events`

Records AI classification, proposed routing, handoff, and relevant outcomes. Avoid storing unnecessary sensitive prompt content.

#### `support_knowledge_base`

Stores approved support content with scope-aware access rules. Retrieval must never expose one company's private data to another company or to Marketplace users.

#### `support_agent_memberships` (or equivalent)

Explicitly grants a user access to a support queue and defines whether they may view, reply, assign, or close cases. Do not infer platform-support access from ordinary SaaS Owner/Admin roles.

## 6. Authorization matrix

| Conversation scope | Who may view/reply |
|---|---|
| Internal | Participants who are valid members of the same company. |
| Marketplace | Guest, listing Host, and Co-hosts with explicit listing conversation permissions. |
| Company Support | Requester and explicitly authorized agents for that company queue. |
| Platform Support | Requester and explicitly authorized StayFlow platform agents. |
| AI Support | The requesting user and the AI service operating within narrowly scoped permissions. |

Additional rules:

- Owner/Admin status does not automatically grant access to private Internal direct messages.
- A user must not gain access by guessing or receiving a conversation UUID.
- Never trust a client-supplied `user_id`, `company_id`, role, or listing permission as proof of authorization.
- Validate `auth.uid()` and all relevant membership/permission records on every read and write.
- Prevent cross-company access even when a caller belongs to another company with the same role.
- Realtime subscriptions and Storage downloads must enforce equivalent authorization, not just table queries.
- Support staff access is separate from normal company management permissions.

## 7. Realtime and message delivery

Recommended approach:

- PostgreSQL remains the durable source of truth for messages.
- Supabase Realtime private Broadcast is used for low-latency message events.
- Presence is optional and should be used only for online/typing indicators.
- Private Realtime channel authorization must validate the same conversation access rules.
- Do not assume Realtime tables are already published or correctly protected; verify the actual project configuration and test it before enabling the feature.

Message creation should be performed through a controlled database function or Edge Function where necessary to validate membership, apply rate limits, create notifications, and emit events consistently.

## 8. AI Support behavior and boundaries

AI Support is available to all user groups, but its tools and knowledge retrieval must be scope-aware.

Suggested routing:

| Issue type | Destination |
|---|---|
| Company property operations, housekeeping, maintenance, or company-specific workflow | Company Management queue |
| StayFlow platform bug, account/platform access, subscription, or Marketplace platform issue | StayFlow Platform Management queue |
| Guest–Host dispute requiring platform intervention | StayFlow Platform Management queue |
| Unclear issue | Ask a clarifying question; if still unresolved, route to Platform Support |

The user may request a human at any time.

AI must not have unrestricted database access. Use narrowly scoped server-side tools. Sensitive actions such as payments, permission changes, booking changes, or destructive operations require explicit user approval and appropriate authorization.

## 9. Security and operational requirements

1. Enable RLS on all user-facing Chat and Marketplace tables.
2. Start with default-deny policies and add only the minimum required policies.
3. Review table grants separately from RLS; RLS does not replace correct GRANT/REVOKE configuration.
4. Keep privileged service credentials out of browser code.
5. Use private Storage and private Realtime channels.
6. Apply message and attachment size limits, MIME validation, and rate limits.
7. Define retention, deletion, export, and abuse-reporting policies before launch.
8. Add indexes for conversation timelines, participant lookups, unread counts, and support queues.
9. Add audit logging for support access and administrative actions.
10. Test negative cases, especially cross-company and unauthorized co-host access.

## 10. Suggested implementation sequence

| Phase | Deliverable | Gate |
|---|---|---|
| 0 | Confirm Marketplace listing and booking ownership model; inspect exact existing schema and authorization helpers | Design review |
| 1 | Marketplace identity/listing/member schema, only if not already implemented elsewhere | Migration review |
| 2 | Chat core tables and constraints | Schema review |
| 3 | RLS, grants, and authorization tests | Security review |
| 4 | Private Storage and Realtime authorization | Integration/security tests |
| 5 | Support cases, queues, assignments, and internal notes | Workflow review |
| 6 | AI Support integration and scoped knowledge retrieval | AI/security review |
| 7 | Notifications, unread counts, and user preferences | UX/integration review |

Do not create duplicate Marketplace listing tables if a separate Marketplace implementation is introduced before these migrations. Reconcile the schema first.

## 11. Required test plan before release

- Same-company employee can start and use an internal conversation.
- Employee from another company cannot list, read, subscribe to, or send to that conversation.
- Company Owner/Admin cannot read a private conversation unless they are a participant.
- Guest can contact a Host only after login.
- Host can access conversations for their own listings only.
- Co-host with view-only permission cannot send messages.
- Co-host without conversation permission cannot read or subscribe to the conversation.
- Guest cannot access another guest's conversation or attachments.
- Requester can see their own support case but not staff-only notes.
- Company support agent cannot see another company's support cases.
- Company support agent cannot see platform-only cases unless explicitly authorized.
- Platform agent access is limited to the platform support queue.
- Unauthorized users cannot subscribe to private Realtime channels.
- Storage object paths cannot be used to bypass conversation authorization.
- AI cannot retrieve another company's private records.
- Message creation, notifications, and realtime event behavior remain consistent under retries and concurrent sends.

## 12. Explicit non-goals for this blueprint

This document does not:

- Execute SQL or create database objects.
- Change Production or Staging.
- Modify existing SaaS reservation, guest, notification, or authorization tables.
- Decide the full Marketplace booking schema.
- Grant Owner/Admin access to private internal messages.
- Authorize AI to perform financial or other sensitive mutations.

## 13. Next step

The first review-only SQL proposal is available at `docs/proposals/001_marketplace_identity_listings_REVIEW_ONLY.sql`. It is not approved for execution. The listing status model must include `pending_review`; a Host may submit a listing for first-time review but cannot publish it directly. First publication and material revisions to a published listing require a privileged StayFlow moderation workflow with server-side authorization and audit history. The approved initial field-level classification is documented in Section 5.1: routine edits include pricing changes (even substantial ones), calendar availability, minor text corrections, contact details, check-in/out instructions, and accurate non-misleading additional photos; material edits include location, accommodation type, bedroom/bathroom count, guest capacity, material area changes, core amenities, materially changed descriptions/photos, and Host/ownership identity. The currently published revision must remain live while a material revision is pending or rejected. The revision model, immutable moderation audit, transactional approval workflow, concurrency checks, and field-level enforcement are specified in Section 5.1. Their concrete SQL and security implementation still require separate review before executable migration approval. Before converting the proposal into a canonical migration, resolve the review checklist and test it on a disposable Supabase branch. The current Production schema, constraints, grants, RLS policies, and helper functions were re-checked during preparation.

**No migration should be run against Production without a separate, explicit approval after the SQL and test plan have been reviewed.**


## 14. StayFlow platform staff role governance

The approved governance decision is **Platform Owner only** for granting and revoking platform staff permissions.

### Roles and separation of duties

- **Platform Owner:** the single designated authority permitted to grant, change, or revoke platform-level staff roles. The existing `is_platform_admin` flag represents platform access, but by itself must not grant role-management authority to every account carrying that flag. The role-management capability is restricted to the designated Platform Owner identity.
- **Platform Super Admin:** performs broad platform administration and operational oversight, but cannot grant, change, or revoke Platform Owner, Platform Super Admin, or any other platform staff role. This role is distinct from the existing company-scoped `is_super_admin` flag.
- **Platform Admin:** may perform only the explicitly granted platform administration capabilities; cannot grant or revoke platform staff roles.
- **Marketplace Moderator:** reviews first-time listing submissions and material listing revisions; may approve, reject, or request changes only through the trusted moderation workflow.
- **Support Agent:** handles support cases only in queues to which the agent has been explicitly assigned.
- Additional platform roles may be introduced only through a reviewed schema and permission change; they must not implicitly inherit role-management authority.

### Grant/revoke controls

1. Only the authenticated, active Platform Owner may grant, change, or revoke platform staff roles.
2. Platform Super Admin, Platform Admin, Marketplace Moderator, Support Agent, SaaS company Owner/Admin, and ordinary employees must not be able to grant or revoke platform staff roles.
3. Role assignment must use a trusted server-side function. Never accept a client-supplied role or actor identity as authorization evidence.
4. Enforce separation of duties: a Platform Owner cannot use ordinary role-management flows to grant themselves broader privileges or bypass any separately defined account recovery procedure.
5. Revocation must take effect for subsequent database, Storage, Realtime, moderation, and support actions. Existing sessions or cached UI state must not preserve revoked authorization.
6. If no active Platform Owner is available, role recovery must use a separately documented, audited break-glass procedure outside ordinary Platform Admin permissions. The exact recovery mechanism remains a security design item and must not be improvised in application code.

### Immutable platform role audit

Create a dedicated append-only audit record for every successful grant, change, and revocation. At minimum record:

- target user ID;
- actor user ID;
- previous role/permissions and new role/permissions;
- action type;
- timestamp;
- reason or administrative ticket/reference where available.

Application roles must not be able to update or delete these audit records. Only the trusted role-management function may insert them, transactionally with the permission change. The existing `platform_role_audit_logs` table was found to record company employee role changes; it must not be assumed to be a complete audit trail for platform staff role grants/revocations. Design a separate platform-staff role audit structure or explicitly extend the existing model only after reviewing its grants, RLS, and semantics.

### Authorization verification before implementation

The current Production review did not identify a documented in-app process for granting or revoking `is_platform_admin`. Sensitive profile flags were not writable by ordinary authenticated users, and the reviewed employee-role function does not manage platform roles. Before implementation, enforce the designated Platform Owner identity and secure bootstrap/recovery path. The existing `is_platform_admin` flag is a platform-access indicator shared by more than one account; it must not by itself confer the exclusive role-management capability.

This section records an approved product/security decision; it does not authorize SQL execution or any Production/Staging change.


### Designated initial Platform Owner (pending secure bootstrap)

The user designated the first account from the two previously reviewed Platform Admin accounts as the Platform Owner:

- Intended account: `mohamedhazem1297@gmail.com`
- The user clarified that the existing Platform Admin account is the Platform Owner. For the target architecture, this account is the sole authority for platform staff role grants and revocations. The designation does not change any current Production permission.
- The existing `is_platform_admin` flag remains the general platform-access indicator; the exclusive role-management capability must be bound securely to this designated account, not granted to all users with that flag.
- Before implementation, verify the exact Supabase Auth user ID and active account status, then design and review a one-time, auditable bootstrap that establishes the exclusive role-management capability.
- Do not promote the account by editing a profile flag through an ad hoc SQL statement.
- Any actual grant, revocation, or migration requires a separate reviewed execution plan and explicit user approval.

### Designated Platform Super Admin

The user approved assigning the second previously reviewed account, `badrbahaa940@gmail.com`, the **Platform Super Admin** role.

- This account may perform broad platform administration and operational oversight.
- It must not grant, change, or revoke Platform Owner, Platform Super Admin, or any other platform staff role.
- This is a target-role decision only. It does not modify the account's current Production flags or permissions.
- The new platform-level role must be implemented separately from the existing company-scoped `is_super_admin` flag. The role assignment and all permission checks require reviewed schema, RLS, function grants, and audit design before any execution.


### Read-only verification of the designated account

A read-only query against the Production project verified the selected account:

- Email: `mohamedhazem1297@gmail.com`
- Supabase Auth user ID: `45ab1815-6566-4543-bf2e-1b3cc545116c`
- Auth account: present; `deleted_at` is null.
- Profile: `is_active = true`.
- Existing flags at the time of verification: `is_platform_admin = true`, `is_super_admin = true`, `role = 'owner'`, with a company association.

Important: these are the account's existing Production attributes, not a Platform Owner designation. The current schema does not yet establish a separate, authoritative Platform Owner role. Do not interpret `is_super_admin` (company-scoped) as Platform Owner, and do not treat `is_platform_admin` as proof of Platform Owner authority.

This verification was read-only. No profile fields, roles, grants, policies, or database objects were changed. The next design task is to define the dedicated Platform Owner authority and one-time bootstrap/recovery path, including how to ensure exactly one active Platform Owner and how to prevent ordinary Platform Admins from changing that authority.


### Production permission review — 2026-12-17 (read-only)

The following facts were verified against Production without changing data or permissions:

- Both designated accounts are active and currently have `profiles.is_platform_admin = true`.
- `badrbahaa940@gmail.com` has Auth user ID `0b894ccc-cf98-4711-a046-4175500393fa`; `mohamedhazem1297@gmail.com` has Auth user ID `45ab1815-6566-4543-bf2e-1b3cc545116c`.
- The existing `is_platform_admin()` helper returns true for any active profile with `is_platform_admin = true`; it does not distinguish Platform Owner from other platform administrators.
- Existing platform-wide RLS policies on `profiles` and `companies` use `is_platform_admin()`. Therefore both accounts currently receive those existing platform-wide capabilities.
- `platform_admin_update_employee_role(uuid,text)` is executable by authenticated users who pass its internal `is_platform_admin` check. It changes company employee roles only (admin/employee), not platform staff roles. This behavior is retained as a separate company-employee administration capability.
- `platform_staff_role_audit` does not currently exist. Existing `platform_role_audit_logs` records company employee role changes and is not sufficient for platform staff role governance.
- Both `profiles` and `platform_role_audit_logs` have RLS enabled. Browser users have profile SELECT access; platform role assignment writes are not available through ordinary authenticated table grants.

### Role implementation proposal

A review-only SQL design has been added at:

`docs/proposals/002_platform_staff_roles_REVIEW_ONLY.sql`

It proposes a distinct platform staff role assignment registry and append-only audit trail, while preserving `profiles.is_platform_admin` as the existing platform-access indicator for compatibility. The exclusive Platform Owner grant/revoke capability is checked against the designated role assignment, not merely the shared `is_platform_admin` flag.

The proposed initial identities are:
- Platform Owner: `45ab1815-6566-4543-bf2e-1b3cc545116c`.
- Platform Super Admin: `0b894ccc-cf98-4711-a046-4175500393fa`.

The SQL draft intentionally contains no bootstrap inserts and ends with `ROLLBACK`. It is not an executable or approved migration. Before execution, the open security items listed in that draft must be resolved, especially Platform Owner transfer/recovery, platform role read access for the management UI, and whether current platform-wide RLS access should remain shared by all accounts with `is_platform_admin = true`.


### RLS scope review — 2026-12-17 (read-only)

The existing `is_platform_admin()` gate appears in RLS policies on 13 tables: `companies`, `profiles`, `tasks`, `task_comments`, `housekeeping_tasks`, `housekeeping_task_photos`, `maintenance_requests`, `maintenance_request_photos`, `maintenance_request_activity`, `company_lease_contracts`, `company_lease_documents`, `company_lease_installments`, and `company_lease_payment_transactions`.

Important distinctions:
- Both currently active platform accounts pass the same `is_platform_admin()` test. Existing RLS therefore does not distinguish Platform Owner from Platform Super Admin.
- Company-lease policies contain explicit conditions excluding platform admins from several company-scoped INSERT/UPDATE/DELETE operations; do not summarize the current access as unrestricted financial write access.
- Other policies grant platform-wide operational access to companies, profiles, tasks, housekeeping, and maintenance data.
- `is_platform_admin()` is owned by `postgres`, SECURITY DEFINER, uses an empty search path, and currently has EXECUTE granted to PUBLIC. It returns only a boolean, but its ACL should be reviewed and likely narrowed to authenticated/service_role after confirming all callers.

The current design proposal preserves the shared existing platform-access gate for compatibility, while making the exclusive Platform Owner role-management capability a separate protected assignment. Before a final executable migration, the access matrix for Platform Owner vs Platform Super Admin must be explicitly signed off, and each affected RLS policy must be tested.


### Approved Platform Owner / Platform Super Admin access boundary — 2026-12-17

The user approved preserving the existing shared `is_platform_admin()` operational access for both Platform Owner and Platform Super Admin.

- Both roles retain the current platform-wide operational access represented by existing RLS policies on companies, profiles, tasks, task comments, housekeeping, and maintenance.
- Existing company-lease policies continue to restrict platform admins from the company-scoped INSERT/UPDATE/DELETE operations they currently exclude. These restrictions must not be loosened.
- Neither role receives additional financial mutation privileges as part of this role design.
- The sole privilege distinction between Platform Owner and Platform Super Admin is platform staff role governance: only Platform Owner may grant, change, or revoke platform staff roles.
- The company-scoped `profiles.is_super_admin` remains separate and is not used as the platform role.

This is an approved access-model decision for the target design. It does not authorize applying the review-only SQL to Production or Staging.


### Platform staff role SQL security review — additional blockers (2026-12-17)

A further review of `002_platform_staff_roles_REVIEW_ONLY.sql` identified blockers that must be resolved before a deployable migration is prepared:

1. **Revocation does not remove operational access.** Existing RLS policies authorize through `profiles.is_platform_admin`. Revoking a staff-role assignment alone leaves that flag enabled and therefore leaves the user's existing platform-wide access intact. Implement atomic offboarding that revokes the role and disables platform access, with sole-Owner safeguards, or migrate all relevant policies to the new role registry first.
2. **Onboarding is incomplete.** The grant function requires the target to already have `is_platform_admin=true`; it cannot onboard a new platform staff account. Design one owner-authorized, atomic onboarding workflow that grants platform access, creates the role assignment, and writes the audit event.
3. **Owner recovery is a deployment blocker.** If the sole Owner becomes inactive, deleted, or loses platform access, owner-only operations become unavailable. A tested break-glass and transfer procedure is required.
4. **Audit immutability needs enforcement and tests.** Browser roles have no direct write grants, but all privileged execution paths must be reviewed to ensure audit events cannot be updated, deleted, or truncated.
5. **SECURITY DEFINER ownership and ACLs need explicit verification.** Empty `search_path` is not sufficient by itself. Function ownership, schema qualification, execute grants, and behavior under authenticated JWTs must be deliberately reviewed.
6. **Concurrency and transaction tests are required.** Cover unique Owner enforcement, duplicate assignments, concurrent grant/revoke, stale requests, and atomic audit consistency.

These findings are documented in the review-only SQL proposal. No Production or Staging SQL has been executed and no database permissions or role assignments have been changed.


### Platform Management application shell decision — 2026-12-17

The user confirmed that StayFlow Platform Management must be a fully independent page/application shell, not a role-switched view inside the existing SaaS dashboard.

Architecture direction:
- Separate Platform Management route/entry point, navigation sidebar, layout, and page-level assets.
- Reuse the existing Supabase Auth identity and backend; do not create a second authentication system.
- Enforce platform access and per-section capabilities server-side through reviewed authorization helpers/RLS/Edge Functions. Hiding navigation items is not authorization.
- Keep Company Management inside the company SaaS context and Platform Management in the platform context.
- Initial sections: Platform Overview, Companies, Platform Staff & Roles, Marketplace Moderation, Support Center, Security & Audit, and Platform Analytics.
- The UI must reflect the approved role governance: Platform Owner alone manages platform staff role assignments; Platform Super Admin retains approved operational access but cannot manage platform staff roles.
- This is an architecture/UI decision only. No frontend implementation, routing, SQL, or Production/Staging changes are authorized by this note.


### Company Profile — company user administration access decision (2026-12-17)

The user approved that both Platform Owner and Platform Super Admin may open company user accounts, review their details, and modify company employee roles from the independent Platform Management application.

Scope and safeguards:
- Both roles may view company user profiles and relevant company employment details needed for administration.
- Both roles may change company employee roles only within the existing permitted company-role set and through a server-authorized operation.
- This capability does not grant either role authority to assign, change, or revoke StayFlow platform staff roles.
- Platform Owner remains the sole authority for Platform Owner, Platform Super Admin, Platform Admin, Marketplace Moderator, and Support Agent role assignments.
- Company-scoped `profiles.is_super_admin` must not be confused with Platform Super Admin.
- The Company Profile page should expose user management as a dedicated section/tab, with role changes auditable and protected against self-escalation or privilege escalation.
- Existing `platform_admin_update_employee_role(p_target_user_id, p_new_role)` currently permits only `admin` and `employee` changes for eligible company-linked users and excludes targets flagged as super/platform admins. Its actual authorization, company scoping, audit behavior, and UI suitability must be revalidated before reuse; do not assume it fully implements this approved design.

This is an approved target-product and UI access decision only. It does not authorize any Production or Staging database changes, permission changes, or frontend deployment.


### Company Profile — user lifecycle and subscription administration (2026-12-17)

The user additionally approved the following Company Profile capabilities for Platform Owner and Platform Super Admin:

**Company user lifecycle**
- View and review company user accounts.
- Change eligible company employee roles within the permitted company-role set.
- Deactivate a company user and reactivate a previously deactivated user.
- User deactivation/reactivation must be performed through a server-authorized, auditable workflow; do not rely on hiding or disabling controls in the UI.
- The implementation must define the exact account-state semantics before migration: whether deactivation updates the canonical `profiles.is_active`, an employment/membership status, or both. Preserve Auth identity and historical records; do not delete the Auth user or operational history as a substitute for deactivation.
- Prevent unauthorized self-deactivation/reactivation and prevent changes that would remove the last authorized company Owner without a deliberate recovery/transfer flow.
- Company user deactivation must not be confused with disabling the company itself or revoking StayFlow platform staff access.

**Company subscription administration**
- Company Profile must include a Subscription section that lets authorized platform administrators review and manage the company's subscription.
- At minimum, the target design must support viewing the subscribed plan, subscription status, start/renewal/end dates, billing cycle, included limits/entitlements, and relevant payment/invoice history when those records exist.
- The management workflow must be designed to support changing the plan, changing subscription status (including activation, suspension, and cancellation where supported), and adjusting subscription dates or entitlements only under explicit platform policy.
- Plan changes must update the effective entitlements/limits consistently across the SaaS product; the UI must not merely change a displayed plan label.
- Subscription actions must be server-authorized, validated against the plan catalog and billing rules, and recorded in an immutable or append-only administrative audit trail with actor, company, previous value, new value, timestamp, and reason.
- Do not assume a payment gateway, invoice ledger, plan catalog, or subscription schema exists in Production. These must be audited before implementation. Do not invent payment status or claim that subscription billing can be processed until the relevant integration and data model are verified.
- Define whether Platform Super Admin may perform every subscription action or whether sensitive commercial actions (for example, manual price overrides, credits, refunds, or write-offs) require a narrower capability. The current approval covers subscription management in principle, not unreviewed financial mutation powers.

**Access boundary and execution status**
- The approved company-user lifecycle and subscription capabilities apply to Platform Owner and Platform Super Admin, subject to the safeguards above.
- These capabilities do not grant either role authority to manage StayFlow platform staff roles; that remains exclusive to Platform Owner.
- This is a product and UI scope decision only. No Production or Staging database, permissions, subscription records, billing integration, or frontend code has been changed.


### Platform Management — unified plans and Personal accounts (2026-12-17)

The user approved a unified subscription catalog for companies, plus a separate Personal plan for individual customers. The Platform Management application must include a dedicated **Individuals** tab/section, separate from **Companies**.

**Plan catalog**
- Company plans are standardized across companies, initially including Basic, Professional, and Enterprise.
- A separate Personal plan is available to individual users who subscribe without belonging to a company account.
- Plans must be data-driven from a central plan catalog, not hardcoded labels in the UI.
- Each plan should define its billing cycle/pricing (when configured), entitlements, usage limits, feature access, and active/retired availability.
- Platform administrators may assign/change a company's plan and manage subscription state subject to audited authorization.
- Do not assume the final prices, limits, billing cycles, or payment provider are decided; these require a separate product decision and Production schema/integration audit.

**Individuals section**
- Provide a dedicated Individuals tab in Platform Management, distinct from the Companies list.
- The section should support searching and viewing individual accounts, their Personal plan/subscription status, account status, usage/entitlements, and relevant activity or payment history when supported by verified data.
- Authorized platform administrators should be able to manage an individual's Personal subscription (plan/status/dates/entitlements) under the same server-side authorization, validation, and audit requirements as company subscriptions.
- Define individual account lifecycle and Personal-plan eligibility separately from company membership. An individual may later join or create a company; the data model must preserve the canonical Auth identity and historical subscription records and explicitly define how Personal entitlements interact with company entitlements.
- Do not treat SaaS operational guest records as individual Marketplace/Auth customer accounts. Reuse the canonical `auth.users` identity and the reviewed profile model; audit the existing schema before selecting the exact account/profile tables.

**Navigation direction**
- Add **Individuals** as a first-class Platform Management navigation item alongside **Companies**.
- Company subscription administration remains inside Company Profile; Personal subscription administration belongs inside the Individual Profile.
- The Individuals tab is an approved information-architecture decision; exact UI fields, billing mechanics, entitlement precedence, prices, and limits remain to be designed and verified.

This is a product/architecture decision only. No Production or Staging database changes, subscription assignments, billing actions, or frontend deployment are authorized.


### Personal-to-Company entitlement transition (2026-12-17)

The user approved automatic entitlement switching when an individual with an active Personal subscription joins a company.

- Once the user's company membership is active and the company subscription is eligible, the user's effective StayFlow access automatically switches to the company's subscribed plan.
- Company entitlements take precedence over Personal entitlements while the user is an active member of that company.
- The Personal subscription record and billing history must be preserved; joining a company must not silently delete or rewrite the Personal subscription.
- The system must distinguish the effective access plan from the underlying subscription/billing records. UI should clearly show that the user is currently using the company's plan.
- The transition must be enforced server-side and reflected consistently in feature access and usage limits, not only in the UI.
- Whether Personal billing is paused, cancelled, credited, or continues during the company-plan period is not decided yet. Do not infer or implement a billing action until the user approves a specific policy.
- The reverse transition—when the user leaves the company, or company membership/subscription becomes inactive—also requires an explicit rule for whether the Personal plan resumes automatically, access falls back to a free/basic state, or the user must subscribe again.

This decision establishes entitlement precedence only. It does not authorize Production/Staging schema, billing, or frontend changes.


### Company departure / subscription expiry fallback (2026-12-17)

The user confirmed the fallback behavior when a user stops receiving company-plan entitlements:

- If the user leaves the company, or the company subscription becomes inactive/expired, the system automatically checks the user's preserved Personal subscription.
- If the Personal subscription is still active and within its validity period, effective entitlements automatically revert to the Personal plan.
- If no valid Personal subscription exists, the account falls back to the Free / No Active Subscription state, with only the free-tier access and limits if a free tier is defined.
- This transition changes effective entitlements; it does not delete historical company membership, Personal subscription, invoices, or payment records.
- The transition must be server-enforced, auditable, and consistent across all feature gates and usage limits.
- Billing behavior (refunds, prorations, credits, or cancellation) remains separate and must follow an explicitly approved billing policy.

This completes the approved entitlement precedence rule:
1. Active eligible company membership + active eligible company subscription => use company plan.
2. Otherwise, valid active Personal subscription => use Personal plan.
3. Otherwise => Free / No Active Subscription (subject to defined free-tier policy).

No Production or Staging database, billing, or frontend changes are authorized by this decision.


### Subscription billing cycles (2026-12-17)

The user approved four supported subscription billing/term options across the plan catalog:
- **Monthly** — recurring monthly subscription.
- **Semiannual** — recurring every six months.
- **Yearly** — annual subscription, with optional annual discount configured by plan/pricing policy.
- **Custom** — administrator-defined term for approved special arrangements, trials, or negotiated contracts.

Design constraints:
- Billing cycle/term is separate from plan identity (Basic, Professional, Enterprise, Personal).
- Store the actual subscription start/end dates and renewal behavior; do not infer a custom term from a cycle label.
- Custom terms must require an authorized actor, explicit dates, a reason, and an audit event.
- Prices, semiannual/annual discounts, auto-renewal, payment collection, trials, and failed-payment grace periods remain to be defined; approval of the cycle options does not authorize charging, refunds, or payment-provider integration.
- No Production or Staging schema, subscription, billing, or frontend changes are authorized by this decision.


### Subscription renewal grace period and approved annual pricing tiers (2026-12-17)

The user approved a **7-calendar-day grace period** after a recurring subscription payment fails before the subscription is suspended for non-payment. The final billing workflow must define retry attempts, notifications, grace-period start/end timestamps, timezone handling, and the exact suspension behavior. During grace, whether full access remains or is limited must be explicitly defined before implementation. Custom subscriptions remain non-auto-renewing unless separately authorized.

The user provided the following **annual prices in EGP** and unit limits:

**Personal plans**
- Personal 5: up to 5 units — EGP 5,000 per year.
- Personal 10: up to 10 units — EGP 10,000 per year.

**Company plans**
- Company plans start at 15 units — EGP 15,000 per year.
- Additional tiers follow the same EGP 1,000 per year per additional unit, in one-unit increments, through 50 units — EGP 50,000 per year.
- Unlimited: unlimited units — EGP 60,000 per year.

Pricing model notes:
- Treat these as annual list prices supplied by the user, not verified live billing configuration.
- The phrase “and so on” is interpreted as company tiers from 15 through 50 units, each adding one unit and EGP 1,000 to the annual price. Confirm before publishing the catalog or charging customers.
- The plan catalog must store each tier's maximum unit allowance and annual price as structured data, not infer access from display labels.
- Define what counts as a billable/managed unit, and how archived, inactive, duplicate, or temporarily disabled units count toward limits, before enforcing limits.
- Define over-limit behavior when a company upgrades/downgrades, and when an account has more units than its new plan allows. Do not automatically delete or deactivate units.
- Monthly and Semiannual prices are not yet specified; do not assume simple pro-rating or discounts. Yearly prices above are the only approved prices at this stage.
- Currency is EGP. Taxes, payment fees, invoicing, refunds, proration, and payment-provider integration remain to be specified.
- The 7-day grace-period approval and the annual price/limit proposal are product decisions only. No Production or Staging schema, plan catalog, subscription records, billing configuration, or frontend has been changed.


### Subscription pricing and unit-limit enforcement decisions (2026-12-17)

The user approved the following rules:

**Billing discounts**
- Monthly and Semiannual billing must not receive the annual-payment discount.
- The annual prices previously specified are the discounted annual list prices.
- Exact Monthly and Semiannual price points, and the percentage/amount of the annual discount relative to shorter billing cycles, remain to be specified. Do not calculate or publish those prices until the discount policy is approved.

**Billable unit counting**
- Only active units count toward a Personal or Company plan's unit limit.
- Archived units do not count toward the limit.
- The implementation must use the authoritative unit status from the backend; client-side labels or filters must not determine entitlement counts.

**Downgrade below current active-unit count**
- If a plan downgrade leaves the account with more active units than its new limit, the system must automatically deactivate the excess units and prevent creation/activation of additional units until the active count is within the plan limit.
- Existing unit records and their historical data must be preserved; deactivation is not deletion or archiving.
- The exact deterministic selection rule for which excess units are deactivated, notification/confirmation behavior, and reactivation behavior after a later upgrade must be defined before implementation.
- No Production or Staging schema, subscription, unit status, billing, or frontend changes are authorized by these decisions.


### Unit selection for subscription downgrade (2026-12-17)

The user selected **company-admin manual selection** for downgrade handling:
- Before a downgrade is applied, an authorized company manager must select which active units will be deactivated so the remaining active-unit count is within the new plan limit.
- The downgrade must not automatically choose units based on creation date or usage.
- Show the current active-unit count, target plan limit, and exact number of units that must be deactivated before confirmation.
- Do not apply the downgrade until the required selection is complete and the manager confirms.
- Selected units are deactivated, not deleted or archived; preserve records and history.
- If the company manager cancels or does not complete the selection, the downgrade remains unapplied.
- Enforce the limit server-side and revalidate the active-unit count and selected unit statuses atomically at confirmation to prevent race conditions.
- Define separately whether Platform Owner/Platform Super Admin may perform an override, with an audit reason; no override capability is approved by this decision.


### Platform-admin downgrade override (2026-12-17)

The user approved an administrative override for **Platform Owner and Platform Super Admin**:
- Either role may, when necessary, perform the unit deactivation required to bring a company within its downgraded plan limit, on the company's behalf.
- This is an exception to the normal flow where a company manager selects the units.
- Every override must require a mandatory reason and create an append-only audit event recording the actor, company, affected units, prior and resulting statuses, plan/limit context, timestamp, and reason.
- The operation must be server-authorized, revalidate the plan limit and unit states atomically, and preserve all unit records and history.
- This approval is limited to downgrade-related unit-limit enforcement; it does not grant general authority to edit company property data or bypass unrelated plan entitlements.
- No Production or Staging database, unit status, subscription, billing, or frontend changes are authorized by this decision.


### Annual subscription discount policy (2026-12-17)

The user approved a **20% discount for Yearly billing** compared with paying the Monthly rate for 12 months.

- Monthly: standard monthly rate; no annual discount.
- Semiannual: six months at the standard rate; no annual discount.
- Yearly: 20% discount against the equivalent 12 months at the standard Monthly rate.
- Custom: price and term are explicitly configured and approved; no automatic discount is inferred.

Pricing calculation rule:
- Yearly price = Monthly price × 12 × 0.80.
- Semiannual price = Monthly price × 6.
- The previously supplied annual EGP tier prices (Personal 5: EGP 5,000; Personal 10: EGP 10,000; Company 15–50: EGP 15,000–50,000; Unlimited: EGP 60,000) are the approved annual customer prices. The corresponding standard Monthly rates must be calculated consistently from the formula and then presented for confirmation before being published or charged.
- Currency remains EGP. Rounding rules, taxes, payment fees, invoicing, refunds, proration, and payment-provider configuration remain subject to separate review.
- No Production or Staging plan catalog, billing configuration, subscription record, database, or frontend changes are authorized by this pricing decision.


### SaaS plan feature-inclusion policy (2026-12-17)

The user confirmed that all Personal and Company SaaS subscription tiers include the full StayFlow SaaS feature set; there are no separately paid core SaaS modules/add-ons under the current plan design.

Included features cover the full applicable StayFlow SaaS product, including (but not limited to):
- Reservations and guest management
- Financial Management and reporting
- Housekeeping and Tasks
- Maintenance
- Property/unit management
- Channel Manager and calendar synchronization
- Other core SaaS modules made available to the account

Plan differences are based on unit limits and subscription terms/pricing, not feature gating between core modules. Entitlements must still enforce each plan's unit limit and any explicitly defined operational quotas. This does not imply that Marketplace transaction commissions, payment processing fees, third-party provider charges, or future optional services are included in the SaaS subscription; those commercial policies remain separate and must be explicitly defined.


### Employee/user seat limits across SaaS plans (2026-12-17)

The user approved **unlimited employee/user seats across all Personal and Company subscription tiers**.
- No per-employee or per-seat subscription charge.
- Plan limits are based on active managed units, not the number of employees/users.
- Normal role-based access, company membership boundaries, and authorization rules still apply; unlimited seats do not grant elevated permissions.
- Personal accounts may invite/manage additional users only through the supported account-sharing/co-host or team model once that model is defined; do not imply unrestricted cross-account access.
- This policy concerns SaaS staff/user seats only. It does not change Marketplace guest account access, platform staff roles, or third-party service limits.


### Multi-branch company structure (2026-12-17)

The user approved allowing each Company account to create and manage multiple **Branches** within one company workspace.

Approved product behavior:
- A company may create multiple branches.
- Each branch can have its own assigned units/properties and employees.
- Company administrators can manage branch records, assign or move units between branches, and assign employees to one or more branches according to permissions.
- Branch managers and branch employees should be supportable with branch-scoped access, so they can access only the branches and resources explicitly assigned to them.
- Company Owner/Admin retains company-wide visibility and management, subject to the platform's approved authorization model.
- Company data remains isolated from other companies; a branch is an organizational scope within its parent company, not a separate company or independent subscription identity.

Subscription and entitlement rules:
- The plan's active-unit limit applies to the **company's total active units across all its branches**, not separately to each branch.
- Archived or inactive units do not count toward the active-unit limit, consistent with the approved subscription policy.
- Unlimited employee/user seats remain included across all plans; branch assignment and role permissions do not create per-seat charges.
- The data model must enforce that a branch, its units, and its employee assignments belong to the same company. Prevent cross-company branch/unit/employee assignment.
- Branch creation itself does not consume a unit entitlement; only active managed units count.

Implementation and audit requirements:
- Branch-scoped authorization must be enforced server-side in RLS and trusted backend operations, not merely by filtering the UI.
- Branch creation, edits, archival, unit assignment/movement, and employee assignment changes should be auditable.
- Before implementation, inspect the existing Production properties/company relationships and employee/profile model to determine whether branch support can be added without breaking current company-wide workflows.
- Existing company-wide dashboards/reports should continue to aggregate across all branches, with optional branch filters where appropriate.
- This is an approved product/architecture decision only. No Production or Staging schema, data, permissions, or frontend changes are authorized.


### Platform Management — Company Profile Branches tab (2026-12-17)

The user approved adding a dedicated **Branches** tab to each Company Profile in the standalone Platform Management application.

Approved UI scope:
- List all branches belonging to the selected company.
- Show per-branch unit counts and employee counts.
- Open a branch detail view for authorized management.
- Support branch creation, editing, and archival through the authorized workflow.
- Support viewing and managing unit assignments and employee assignments according to the approved branch-scoped permission model.
- Company-level totals and reports continue to aggregate across branches.

Authorization and safety:
- Platform Owner and Platform Super Admin can administer company branches from Platform Management, subject to server-side authorization and audit requirements.
- Other platform roles see branch information and actions only where explicitly granted.
- Branches remain scoped to their parent company; no cross-company assignments.
- This is a UI/product scope approval only. Do not implement frontend, routing, SQL, schema, permission, or Production/Staging changes without the required separate review and execution approval.


### Branch-level independent settings (2026-12-17)

The user approved independent settings for each company branch.

Each branch should support its own:
- Branch name.
- Full address and location/map coordinates.
- Contact phone number.
- Contact email address.
- Operating hours, including day-specific opening/closing times and closed days.
- Room for future branch-specific contact and operational settings without duplicating company identity or subscription ownership.

Behavior and boundaries:
- Branch contact/location/operating-hour settings are independent and do not overwrite the parent company's legal/billing identity or company-wide contact details.
- Branch settings should be available in Company Profile > Branches and in the branch detail/edit view.
- Branch-level data visibility and editing remain governed by branch/company permissions and server-side authorization.
- Changes to branch settings must be auditable.
- Validate email, phone, address, coordinates, and operating-hour ranges; support branches with different time zones in the data model if companies may operate internationally.
- This is an approved product/UI/data-design decision only. No Production or Staging schema, data, permission, or frontend changes are authorized.


### Branch-level dashboards and company-wide aggregation (2026-12-17)

The user approved a dedicated Dashboard for each branch, alongside the overall Company Dashboard.

Branch Dashboard:
- Show branch-scoped reservations/bookings, income/revenue, occupancy, and expenses.
- All metrics and underlying records must be filtered by the selected branch using trusted server-side scope, not client-only filters.
- Respect each user's branch assignments and permissions; company Owner/Admin can see company-wide and branch-level views, while branch staff see only authorized branches.
- Provide the same applicable date-range filtering as the company dashboard, subject to metric definitions and data availability.

Company Dashboard:
- Continue to show consolidated company-wide metrics aggregated across all branches.
- Allow authorized company users to compare or filter by individual branch.
- Ensure totals do not double-count records when combining branch and company views.

Financial integrity:
- Distinguish booking value, cash collected, recognized revenue, expenses, and net profit; do not label them interchangeably.
- Define the branch attribution rules for reservations, payments, and expenses before implementation, especially for cross-branch stays or centrally paid expenses.
- This is an approved product/architecture decision only. No Production or Staging schema, data, permissions, or frontend changes are authorized.


### Multi-branch employee membership and per-branch permissions (2026-12-17)

The user approved allowing an employee to be assigned to more than one branch within the same company, with permissions configurable independently for each branch.

Approved behavior:
- One employee identity/membership can be assigned to multiple branches under the same parent company.
- Each branch assignment has its own role and/or explicit permission set; a user may be a Branch Manager in one branch and a Branch Employee or have narrower permissions in another.
- Access is limited to the branches explicitly assigned to that employee and the permissions granted for each branch.
- Company Owner/Admin retains company-wide administration according to the existing authorization model.
- Removing an employee's assignment from one branch must not automatically remove their assignments to other branches or delete their canonical user identity.
- Enforce that employee and branch belong to the same company; prevent cross-company assignment.
- Branch assignment and permission changes must be server-authorized and auditable. RLS/backend checks must validate the specific branch assignment for every protected operation.
- This is an approved product/architecture decision only. No Production or Staging schema, data, permission, or frontend changes are authorized.


### Centralized company accounting with branch-level cash management and inter-branch transfers (2026-12-17)

The user approved the recommended financial structure:
**Centralized Accounting + Branch-Level Cash Management**, including transfers between branch cash accounts.

Approved model:
- Accounting and financial reporting remain centralized at the company level, with a consolidated company ledger and company-wide reports.
- Each branch may have its own cash boxes and financial accounts, while the company may also maintain central/head-office accounts.
- Branch dashboards and reports show the transactions and balances attributable to that branch; authorized company management can view consolidated results and filter by branch.
- Central/company-level expenses may be allocated to one or more branches using explicit allocation records/rules. Allocation must not duplicate the original expense or inflate company-wide totals.
- Support transfers between cash boxes/accounts belonging to branches of the same company.
- A transfer records a linked source-side outflow and destination-side inflow, with amount, currency, source account, destination account, initiating user, timestamps, status, and reference/reason.
- Internal transfers are not revenue or expenses and must be excluded from income/expense totals and profit calculations.
- Transfers must be company-scoped; prevent transfers across companies and prevent invalid or unauthorized source/destination accounts.
- Require a controlled approval workflow according to company policy and user permissions; record both initiation and approval/rejection in an immutable audit trail. Do not assume that every employee can approve their own transfer.
- Define transfer statuses and posting semantics before implementation (e.g. draft/pending approval/approved/posted/rejected/cancelled), including atomic posting and reversal/correction rules. Never silently delete posted financial history.
- Validate available balance and prevent duplicate posting, concurrent overspending, currency mismatch, and partial source/destination posting.
- No payment gateway or external bank integration is implied by this approval; this is internal ledger/account transfer functionality.

This is an approved product/architecture decision only. No Production or Staging schema, data, permission, or frontend changes are authorized.


### Company-wide Departments and Employee Department selection (2026-12-17)

The user approved a company-wide Departments model, separate from Branch assignments.

Approved behavior:
- Departments belong to the company and can serve multiple branches.
- A department is not duplicated per branch; employees in the same department may be assigned to different branches.
- Initial suggested department catalog:
  - Management
  - Finance & Accounting
  - Reservations
  - Housekeeping
  - Maintenance
  - Front Office
  - Sales & Marketing
  - Human Resources
  - Customer Support
- Companies may add, rename, deactivate, and manage their own additional departments.
- Department is an organizational classification; Branch is the employee's operational scope; Job Title describes the employee's position; Role/Permissions govern what the employee may do. These concepts must remain distinct.
- Employee may be associated with one department initially; do not assume multiple-department membership unless separately approved.

Employees page UI requirement:
- In the Add Employee and Edit Employee interfaces, Department must be selected from a dropdown/select populated from the company's department catalog.
- Department must NOT be a free-text input.
- Include an explicit “Manage Departments” workflow for authorized company managers to create/manage department options; changes to the catalog should then appear in the employee dropdown.
- Handle companies with no configured departments gracefully (authorized setup prompt / create department flow), rather than silently reverting to free text.
- Validate department belongs to the employee's company on the server; enforce company scoping and audit department assignments/changes.
- Preserve existing employees' department data during migration; map legacy free-text values carefully, with unresolved values reviewed rather than discarded.

This is an approved product/UI/data-design decision only. No Production or Staging schema, data, permission, or frontend changes are authorized.
