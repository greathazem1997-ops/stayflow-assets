-- REVIEW-ONLY PROPOSAL — NOT AN EXECUTABLE/APPROVED PRODUCTION MIGRATION
-- StayFlow Chat / Marketplace foundation — Migration 001
-- Target file for future canonical migration: to be generated through Supabase CLI
-- This draft is stored for review only. Do not run it against Production or Staging.
--
-- Scope:
--   1. Marketplace profile keyed to auth.users.id
--   2. Standalone Marketplace listings owned by an Auth user
--   3. Listing-level co-host memberships with explicit conversation permissions
--
-- Deliberately excluded:
--   - Chat conversations/messages (next migration after this foundation is approved)
--   - Marketplace bookings and links to bookings
--   - Linking SaaS properties to Marketplace listings (source-of-truth rules not yet approved)
--   - Public profile/host directory and public contact details
--   - Storage, Realtime, AI support and notifications
--
-- Security assumptions:
--   - auth.users.id is the canonical identity.
--   - SaaS profiles/employees are not required for Marketplace-only users.
--   - Published listing data is publicly readable; draft/pending_review/paused/archived listings
--     are readable only by their host.
--   - A Host cannot publish a listing directly. First publication requires an
--     authorized StayFlow moderation workflow.
--   - After publication, routine edits may go live immediately; material edits
--     require StayFlow review and must not overwrite the currently published version.
--   - Approved routine-edit examples: typo/formatting/minor non-substantive text fixes,
--     any pricing changes (even substantial), calendar availability, contact details,
--     ordinary check-in/out instructions, and accurate additional photos of the same unit.
--   - Material-edit examples requiring review: address/location/map pin, accommodation
--     type, bedroom/bathroom count, guest capacity, material floor-area change, core
--     amenities, materially changed description or primary photos, and Host/ownership
--     identity changes.
--     A listing revision/version model and field-level materiality rules are required.
--   - Co-host permissions are stored now but will be enforced by the Chat migration.
--
-- IMPORTANT REVIEW BLOCKER:
--   The host UPDATE policy below is intentionally an incomplete draft and currently
--   permits a Host to change status to 'published'. DO NOT EXECUTE this proposal.
--   Before approval, redesign it with server-enforced moderation and listing revisions:
--   routine edits may update the live version; material edits create a pending revision;
--   only an authorized StayFlow moderator can publish the revision. The current live
--   version must remain visible until that approval.
--   - Hard deletion of listings is intentionally not exposed; archive instead.
--   - Auth-user deletion for a listing host must be handled by an account-transfer/
--     archive workflow because marketplace_listings.host_user_id uses ON DELETE RESTRICT.
--
-- REVISION / MODERATION DESIGN (NOT IMPLEMENTED IN THIS DRAFT):
--   - Add marketplace_listing_revisions with immutable, complete listing snapshots,
--     per-listing revision numbers, server-assigned change_class, revision status,
--     base_published_revision_id, submitter and reviewer metadata.
--   - Add current_published_revision_id to marketplace_listings. Public reads resolve
--     only to this approved snapshot. For a material edit to a live listing, keep the
--     listing status='published' and leave this pointer unchanged while review is pending.
--     For first publication, no published pointer exists and listing status is pending_review.
--   - Routine-only edits create an auto-approved snapshot and atomically advance the
--     published pointer. Material edits create pending snapshots and require moderation.
--   - Add append-only listing_moderation_events for submit/approve/reject/changes-requested/
--     pause/archive/restore, with actor, reason, revision and timestamp. Deny app update/delete.
--   - Moderator approval/rejection must use a privileged server-side workflow, verify the
--     project's actual platform-admin authorization model, validate the pending revision
--     and base revision, then update revision status + published pointer + audit event in
--     one transaction. Host must never write the published pointer or moderation events.
--   - This revision model and its RLS/functions are intentionally not implemented below.

begin;

create table public.marketplace_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (length(btrim(display_name)) between 1 and 120),
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  host_user_id uuid not null references auth.users(id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 180),
  description text,
  location_text text,
  status text not null default 'draft'
    check (status in ('draft', 'pending_review', 'published', 'paused', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index marketplace_listings_host_user_idx
  on public.marketplace_listings(host_user_id);

create index marketplace_listings_public_status_created_idx
  on public.marketplace_listings(status, created_at desc)
  where status = 'published';

create table public.listing_members (
  listing_id uuid not null references public.marketplace_listings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_role text not null default 'co_host'
    check (member_role = 'co_host'),
  can_view_conversations boolean not null default false,
  can_reply_to_conversations boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (listing_id, user_id),
  check (not can_reply_to_conversations or can_view_conversations)
);

create index listing_members_user_idx on public.listing_members(user_id);

-- Keep timestamps correct even when writes come from a client other than the UI.
create or replace function public.marketplace_set_updated_at()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

-- Trigger functions are not exposed as callable application APIs.
revoke all on function public.marketplace_set_updated_at() from public, anon, authenticated;

create trigger marketplace_profiles_set_updated_at
  before update on public.marketplace_profiles
  for each row execute function public.marketplace_set_updated_at();

create trigger marketplace_listings_set_updated_at
  before update on public.marketplace_listings
  for each row execute function public.marketplace_set_updated_at();

alter table public.marketplace_profiles enable row level security;
alter table public.marketplace_listings enable row level security;
alter table public.listing_members enable row level security;

-- Explicit table privileges; RLS remains the row-level authorization boundary.
revoke all on table public.marketplace_profiles from public, anon, authenticated;
revoke all on table public.marketplace_listings from public, anon, authenticated;
revoke all on table public.listing_members from public, anon, authenticated;

grant select, insert, update on table public.marketplace_profiles to authenticated;
grant select on table public.marketplace_listings to anon, authenticated;
grant insert, update on table public.marketplace_listings to authenticated;
grant select, insert, delete on table public.listing_members to authenticated;

create policy marketplace_profiles_select_own
  on public.marketplace_profiles
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy marketplace_profiles_insert_own
  on public.marketplace_profiles
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy marketplace_profiles_update_own
  on public.marketplace_profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy marketplace_listings_read_published
  on public.marketplace_listings
  for select to anon, authenticated
  using (status = 'published');

create policy marketplace_listings_host_read_all
  on public.marketplace_listings
  for select to authenticated
  using (host_user_id = (select auth.uid()));

create policy marketplace_listings_host_insert
  on public.marketplace_listings
  for insert to authenticated
  with check (host_user_id = (select auth.uid()));

create policy marketplace_listings_host_update
  on public.marketplace_listings
  for update to authenticated
  using (host_user_id = (select auth.uid()))
  with check (host_user_id = (select auth.uid()));

create policy listing_members_read_self_or_listing_host
  on public.listing_members
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1
      from public.marketplace_listings l
      where l.id = listing_members.listing_id
        and l.host_user_id = (select auth.uid())
    )
  );

create policy listing_members_insert_by_listing_host
  on public.listing_members
  for insert to authenticated
  with check (
    user_id <> (select auth.uid())
    and member_role = 'co_host'
    and (not can_reply_to_conversations or can_view_conversations)
    and exists (
      select 1
      from public.marketplace_listings l
      where l.id = listing_members.listing_id
        and l.host_user_id = (select auth.uid())
    )
  );

create policy listing_members_delete_by_listing_host
  on public.listing_members
  for delete to authenticated
  using (
    exists (
      select 1
      from public.marketplace_listings l
      where l.id = listing_members.listing_id
        and l.host_user_id = (select auth.uid())
    )
  );

commit;

-- REVIEW CHECKLIST BEFORE THIS DRAFT CAN BECOME A REAL MIGRATION:
-- [ ] Confirm marketplace account deletion / listing ownership-transfer workflow.
-- [ ] Replace the incomplete Host UPDATE policy; Host must not be able to set status='published'.
-- [ ] Implement and test first-publication approval by StayFlow.
-- [ ] Add immutable marketplace_listing_revisions snapshots and current_published_revision_id.
-- [ ] Add append-only listing_moderation_events with app UPDATE/DELETE denied.
-- [ ] Implement transactional submit, auto-approve-routine, moderator-approve and reject workflows.
-- [ ] Verify the exact platform-admin authorization model before granting moderation capability.
-- [ ] Define and enforce field-level classification of routine versus material edits.
-- [ ] Ensure routine edits can go live immediately without allowing a Host to bypass material-change review.
-- [ ] Ensure a published listing stays status='published' and its current published pointer remains unchanged while a material revision is pending or rejected.
-- [ ] Add stale-base/revision conflict handling, concurrent revision-number allocation, and idempotent moderation tests.
-- [ ] Implement moderator authorization and immutable approval/rejection audit history.
-- [ ] Confirm public listing fields and publication moderation requirements.
-- [ ] Confirm whether co-hosts need listing content access or only conversation access.
-- [ ] Confirm how SaaS properties may be linked without cross-company data leakage.
-- [ ] Test anonymous published-listing SELECT and denial for non-published listings.
-- [ ] Test Host A cannot read/change Host B listings or co-host memberships.
-- [ ] Test a co-host cannot grant permissions, edit listings, or add another co-host.
-- [ ] Run Supabase advisors and RLS negative tests on a disposable branch before approval.
