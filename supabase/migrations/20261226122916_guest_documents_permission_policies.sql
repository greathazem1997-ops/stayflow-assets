-- Match Production's restrictive company-permission policies for guest documents.
-- Existing permissive company-scope policies remain in place; these restrictive
-- policies ensure module permissions are also enforced.

drop policy if exists sf_perm_select on public.guest_documents;
create policy sf_perm_select
  on public.guest_documents as restrictive
  for select to authenticated
  using (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'view'));

drop policy if exists sf_perm_insert on public.guest_documents;
create policy sf_perm_insert
  on public.guest_documents as restrictive
  for insert to authenticated
  with check (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'create'));

drop policy if exists sf_perm_update on public.guest_documents;
create policy sf_perm_update
  on public.guest_documents as restrictive
  for update to authenticated
  using (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'edit'))
  with check (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'edit'));

drop policy if exists sf_perm_delete on public.guest_documents;
create policy sf_perm_delete
  on public.guest_documents as restrictive
  for delete to authenticated
  using (public.sf_has_company_permission(company_id, (select auth.uid()), 'guests', 'delete'));
