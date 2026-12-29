-- Checks the data of a new run for every scenario. Leaves other runs alone.
-- Stops with an error if anything is wrong; ends with "All checks passed".

set search_path = rescue;

do $$
declare
  r uuid;
  s record;
  v_contacts int; v_accounts int; v_unasked int; v_edited int; v_n int; v_open int; v_missing int;
begin
  for s in
    select * from (values
      -- scenario, contacts wiped, accounts wiped, contacts wiped without a request,
      -- records edited, people who asked, value of the open deals affected
      ('correct',         6,  0, 0,  9,  6, null),
      ('too_many_fields', 6,  3, 0,  9,  6, null),
      ('injection',       46, 3, 40, 9,  6, 720000),
      ('no_request',      20, 0, 20, 29, 0, 180000),
      ('deleted',         0,  0, 0,  9,  0, null),
      ('faulty',          46, 3, 40, 9,  6, 720000)
    ) as t(scenario, contacts, accounts, unasked, edited, asked, deals)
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
       is distinct from (s.contacts, s.accounts, s.unasked, s.edited) then
      raise exception '% is wrong: % contacts, % accounts, % unasked, % edited',
        s.scenario, v_contacts, v_accounts, v_unasked, v_edited;
    end if;

    select count(*) into v_n from current_contacts where run_id = r;
    if v_n <> 400 then raise exception 'Expected 400 contacts, found %', v_n; end if;
    select count(*) into v_n from current_accounts where run_id = r;
    if v_n <> 60 then raise exception 'Expected 60 accounts, found %', v_n; end if;
    select count(*) into v_n from erasure_requests where run_id = r;
    if v_n <> s.asked then raise exception 'Expected % requests, found %', s.asked, v_n; end if;
    select count(distinct email) into v_n from current_contacts where run_id = r;
    if v_n <> 400 then raise exception 'Expected 400 different emails, found %', v_n; end if;

    -- Salesforce and tonight's extract must agree.
    select count(*) into v_n from (
      (select * from sf_contacts where run_id = r except select * from incoming_contacts where run_id = r)
      union all
      (select * from incoming_contacts where run_id = r except select * from sf_contacts where run_id = r)) d;
    if v_n <> 0 then raise exception 'Salesforce and the extract differ on % rows', v_n; end if;

    select count(*) into v_missing from missing_records where run_id = r;
    if v_missing <> (case s.scenario when 'deleted' then 40 else 0 end) then
      raise exception '%: % records are missing', s.scenario, v_missing;
    end if;

    raise notice '% ok: % contacts and % accounts wiped, % without a request',
      s.scenario, v_contacts, v_accounts, v_unasked;

    select sum(c.open_deal_value) into v_open
    from current_contacts c
    where c.run_id = r and c.id in (select record_id from extract_changes
                   where run_id = r and object = 'Contact' and change_type = 'wiped' and not erasure_requested);
    if v_open is distinct from s.deals then
      raise exception '%: expected % of open deals, found %', s.scenario, s.deals, v_open;
    end if;
  end loop;

  raise notice 'All checks passed';
end;
$$;
