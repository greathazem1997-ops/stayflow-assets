-- Homes pending holds must outlast XPay's minimum 30-minute Checkout Session.
-- Use 35 minutes to leave a small creation/redirect buffer while preserving the
-- existing booking validation, SECURITY DEFINER setting, owner, search_path and ACL.

do $migration$
declare
  v_definition text;
  v_old text := 'v_now+interval ''15 minutes''';
  v_new text := 'v_now+interval ''35 minutes''';
begin
  select pg_get_functiondef('public.hv_create_homes_booking_v2(uuid,date,date,integer,text)'::regprocedure)
    into v_definition;

  if v_definition is null then
    raise exception 'hv_create_homes_booking_v2 was not found';
  end if;

  if length(v_definition) - length(replace(v_definition, v_old, '')) <> length(v_old) then
    raise exception 'Expected exactly one 15-minute pending hold expression; refusing to alter function';
  end if;

  execute replace(v_definition, v_old, v_new);
end;
$migration$;
