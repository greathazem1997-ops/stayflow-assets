# StayFlow Homes Marketplace — Hosts Architecture
**Status:** Review draft only — no production schema or application changes authorized.
**Date:** 2026-12-17

## 1. Goals
Support Individual Hosts and Company Hosts in one marketplace without duplicating SaaS users, company membership, or property records.

## 2. Host identities
### Individual Host
- Independent authenticated marketplace owner.
- May have up to four active co-hosts.
- Unexpired pending invitations reserve capacity; active co-hosts plus pending invitations may not exceed four.
- Invitation supports an existing account or new account. Reuse an existing identity; never create duplicates.
- No access before invitation acceptance.
- Co-host cannot transfer ownership, delete the Host, manage other co-hosts, change owner permissions, or access payout/bank details by default.

### Company Host
- Exactly one Company Host per SaaS company, provisioned automatically.
- Existing active SaaS profiles are the company members; do not copy them into a second roster.
- Active Owner and Admin profiles may publish company listings without the dedicated Employee permission, subject to company ownership and property eligibility/access checks.
- An active Employee in the Reservations department only is eligible to publish, and only when explicitly granted the dedicated Marketplace Publish permission.
- Employees in other departments do not receive this permission by default.
- Department is an eligibility gate, not authorization by itself. The explicit permission grant is required.
- Pending/inactive profiles and inactive companies cannot publish.
- The employees HR table is not the authenticated membership source; use profiles.

## 3. Existing Production integration
Read-only inspection confirmed:
- profiles contains id, company_id, role, is_active, department.
- companies contains id, name, is_active.
- permission_catalog contains module_key, action_key, display_name, description, is_active.
- company_user_permissions contains company_id, user_id, permission_id, is_allowed, granted_by.
- current_user_company_id() requires an active profile and active company.
- can_manage_company_users() currently authorizes active owner/admin only.

Proposed permission key: module_key='marketplace', action_key='publish', display label “Publish to Homes”. It must be added to the existing Employee Permissions interface and use the existing permission_catalog / company_user_permissions mechanism; do not create a parallel permission system. It is not currently present in permission_catalog (read-only Production query). Before implementation, verify permission uniqueness constraints, existing permission administration UI/RPC, and ADR-001 grant patterns.

The server-side publish check must validate atomically:
1. Authenticated caller and active profile.
2. Active company and Company Host.
3. Caller belongs to the listing's company.
4. Caller is an active Owner/Admin OR is an active Employee whose normalized department is Reservations and who has an explicit allowed marketplace.publish permission.
5. For an Employee publisher, the linked property must also be within the exact set of properties that employee is authorized to access under the existing Properties permissions/access rules. Do not infer property access from department or company membership alone.
6. Linked property belongs to the same company and is eligible.
7. Listing remains owned by Company Host, never by the employee who clicked Publish.

Do not rely on browser-side checks or department-only checks. Do not modify Properties RLS as a shortcut.

## 4. Co-host permissions
Co-hosts are host-level members, not listing-level members. Supported granular permissions:
- listings_view
- listings_manage
- photos_manage
- pricing_manage
- availability_manage
- reservations_manage
- guests_manage
- reviews_manage
- reports_view

Enforce permissions server-side. No permission may allow a co-host to grant permissions beyond the owner's authority. No bank/payout permissions by default.

## 5. Listings and source of truth
- Each listing belongs to exactly one Host.
- Individual listings belong to Individual Host; company listings belong to Company Host.
- A SaaS property links by properties.id; never clone the property record.
- Shared factual data (type, bedrooms, bathrooms, location, core amenities, approved property photos) remains sourced from SaaS property tables for linked listings.
- Marketplace-only fields (nightly price, stay rules, public marketing fields) remain on marketplace listing/revision.
- Marketplace editor must not silently overwrite SaaS-owned facts.
- Public output excludes company_id, internal_notes, internal group/building/apartment references, and other internal fields.
- Only Active properties may be published. A linked property changing to Inactive or Maintenance automatically pauses its Homes listing; the listing and its data remain intact.
- When the property becomes Active again, automatically restore the linked listing's prior eligible publication state, provided it had been published/approved before the automatic pause and the Host/company remains eligible. Do not auto-publish drafts, pending-review listings, archived listings, or listings manually paused before the property-status pause.
- The guest-facing listing may show a sanitized Housekeeping readiness label: Clean maps to “Clean & Ready”; Dirty maps to “Preparing for Your Stay”. Never expose internal housekeeping notes, task details, or operational metadata. The housekeeping state is informational and does not itself override the listing's Active/Inactive/Maintenance publication gate.
- First publication requires StayFlow review. Pausing never deletes source data.

## 6. Moderation and revisions
- Host cannot directly set published status, published revision pointer, or moderation metadata.
- First publication requires StayFlow moderator approval.
- Revisions are immutable snapshots with server-assigned revision number and change classification.
- Only an allowlisted routine edit may be auto-approved by trusted server workflow.
- Material changes (location/map pin, accommodation type, bedroom/bathroom count, guest capacity, core amenities, materially changed description, primary photos, host/ownership identity) require review.
- During material review, previous approved snapshot remains public.
- Moderation events are append-only; application clients cannot update/delete.
- Moderator authorization follows verified platform-admin model and ADR-001.

## 7. Invitations and lifecycle
- Normalize invite email; prevent duplicate active pending invitations per host/email.
- Generate high-entropy token and store only its hash.
- Invitation expires; acceptance rechecks identity, host status, and capacity.
- Existing accounts authenticate and accept; new users complete account creation and then accept.
- Deactivation/suspension does not delete Host or listing data. Public visibility follows a separate eligibility policy.

## 8. Logical tables
- marketplace_hosts: individual/company identity; mutually exclusive owner_user_id or company_id; status and timestamps.
- marketplace_host_members: accepted host-level membership and granular permissions.
- marketplace_host_invitations: host, normalized email, token hash, proposed permissions, expiry, inviter, acceptance metadata and status.
- marketplace_listings: host, optional linked_property_id, marketplace-only fields, workflow status, current_published_revision_id.
- marketplace_listing_revisions: immutable snapshots, revision number, change class, review status and reviewer metadata.
- marketplace_moderation_events: append-only audit trail.

Exact normalization, constraints, indexes, FK delete behavior, RLS and function definitions must be finalized in SQL review and tested before implementation.

## 9. Required security tests
- Host A cannot access Host B data.
- Individual Host cannot exceed four active co-hosts plus reserved pending invitations, including concurrent requests.
- Pending/expired/revoked invite grants no access.
- Existing account invite never creates duplicate identity.
- Co-host cannot elevate permissions, transfer ownership, or manage host membership.
- Employee cannot publish across company boundaries.
- Reservations employee without explicit grant cannot publish.
- Employee in any other department cannot publish, even if a grant is mistakenly present.
- Reservations employee cannot publish a property outside their existing Properties access scope.
- Inactive employee/company cannot publish.
- Employee publication creates listing owned by Company Host.
- Anonymous users see only approved public-safe snapshots.
- Host cannot self-approve or write moderation state/published pointer.
- Material edit cannot replace live revision before approval.
- Inactive/Maintenance property automatically pauses its listing and is not publicly bookable.
- Clean/Dirty maps only to the approved guest-facing housekeeping labels; internal notes and tasks never leak.

## 10. Open decisions before implementation
2. Confirm public visibility behavior when a company is deactivated or subscription suspended.
3. Confirm separate permission gates for reservations, guest data, reports and payout data.
4. Inspect and reuse the exact existing Properties access rules before implementing the employee property-scope check.

## 11. Change boundary
Design artifact only. No SQL has been executed, no migration has been created/applied, and no production data or application files have been changed.
