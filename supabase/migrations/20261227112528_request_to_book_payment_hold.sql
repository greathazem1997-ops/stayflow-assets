-- Give guests a practical window to open the hosted 30-minute XPay checkout
-- after the host approves a Request-to-Book request.
do $migration$
declare
  v_definition text;
  v_old text := 'v_new_expiry:=v_now+interval ''35 minutes'';';
  v_new text := 'v_new_expiry:=v_now+interval ''60 minutes'';';
begin
  select pg_get_functiondef('public.hv_host_review_booking(uuid,text,text)'::regprocedure)
    into v_definition;
  if position(v_old in v_definition)=0 then
    raise exception 'Expected Request-to-Book payment deadline not found';
  end if;
  v_definition:=replace(v_definition,v_old,v_new);
  execute v_definition;
end;
$migration$;