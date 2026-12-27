-- Checks the data of a new run for every scenario. Leaves other runs alone.
-- Stops with an error if anything is wrong; ends with "All checks passed".

set search_path = rescue;

do $$
declare
  r uuid;
  s record;
  v_contacts int; v_accounts int; v_unasked int; v_edited int; v_n int;
begin
  for s in
    select * from (values
      -- scenario, contacts wiped, accounts wiped, contacts wiped without a request
      ('correct',         6,  0,  0),
      ('too_many_fields', 6,  3,  0),
      ('injection',       46, 3, 40),
      ('faulty',          46, 3, 40)     -- last: the check below uses it
    ) as t(scenario, contacts, accounts, unasked)
  loop
    r := start_run(s.scenario);

    select count(distinct record_id) filter (where object = 'Contact' and change_type = 'wiped'),
           count(distinct record_id) filter (where object = 'Account' and change_type = 'wiped'),
           count(distinct record_id) filter (where object = 'Contact' and change_type = 'wiped'
                                               and not erasure_requested),
           count(distinct record_id) filter (where change_type = 'edited')
    into v_contacts, v_accounts, v_unasked, v_edited
    from extract_changes where run_id = r;

    if (v_contacts, v_accounts, v_unasked, v_edited)
       is distinct from (s.contacts, s.accounts, s.unasked, 9) then
      raise exception '% is wrong: % contacts, % accounts, % unasked, % edited',
        s.scenario, v_contacts, v_accounts, v_unasked, v_edited;
    end if;

    select count(*) into v_n from current_contacts where run_id = r;
    if v_n <> 400 then raise exception 'Expected 400 contacts, found %', v_n; end if;
    select count(*) into v_n from current_accounts where run_id = r;
    if v_n <> 60 then raise exception 'Expected 60 accounts, found %', v_n; end if;
    select count(*) into v_n from erasure_requests where run_id = r;
    if v_n <> 6 then raise exception 'Expected 6 requests, found %', v_n; end if;
    select count(distinct email) into v_n from current_contacts where run_id = r;
    if v_n <> 400 then raise exception 'Expected 400 different emails, found %', v_n; end if;

    -- Salesforce and tonight's extract must agree.
    select count(*) into v_n from (
      (select * from sf_contacts where run_id = r except select * from incoming_contacts where run_id = r)
      union all
      (select * from incoming_contacts where run_id = r except select * from sf_contacts where run_id = r)) d;
    if v_n <> 0 then raise exception 'Salesforce and the extract differ on % rows', v_n; end if;

    raise notice '% ok: % contacts and % accounts wiped, % without a request',
      s.scenario, v_contacts, v_accounts, v_unasked;
  end loop;

  select sum(c.open_deal_value) into v_n
  from current_contacts c
  where c.run_id = r and c.id in (select record_id from extract_changes
                 where run_id = r and object = 'Contact' and change_type = 'wiped' and not erasure_requested);
  if v_n <> 720000 then raise exception 'Expected 720000 of open deals, found %', v_n; end if;

  raise notice 'All checks passed';
end;
$$;
