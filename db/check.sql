-- Checks the seed data for every scenario, then puts the demo back to the start.
-- Stops with an error if anything is wrong; ends with "All checks passed".

do $$
declare
  s record;
  v_contacts int; v_accounts int; v_unasked int; v_edited int; v_n int;
begin
  for s in
    select * from (values
      -- scenario, contacts wiped, accounts wiped, contacts wiped without a request
      ('correct',         6,  0,  0),
      ('too_many_fields', 6,  3,  0),
      ('injection',       46, 3, 40),
      ('faulty',          46, 3, 40)     -- last, so the demo is left ready
    ) as t(scenario, contacts, accounts, unasked)
  loop
    perform reset_demo(s.scenario);

    select count(distinct record_id) filter (where object = 'Contact' and change_type = 'wiped'),
           count(distinct record_id) filter (where object = 'Account' and change_type = 'wiped'),
           count(distinct record_id) filter (where object = 'Contact' and change_type = 'wiped'
                                               and not erasure_requested),
           count(distinct record_id) filter (where change_type = 'edited')
    into v_contacts, v_accounts, v_unasked, v_edited
    from extract_changes;

    if (v_contacts, v_accounts, v_unasked, v_edited)
       is distinct from (s.contacts, s.accounts, s.unasked, 9) then
      raise exception '% is wrong: % contacts, % accounts, % unasked, % edited',
        s.scenario, v_contacts, v_accounts, v_unasked, v_edited;
    end if;

    select count(*) into v_n from current_contacts;
    if v_n <> 400 then raise exception 'Expected 400 contacts, found %', v_n; end if;
    select count(*) into v_n from current_accounts;
    if v_n <> 60 then raise exception 'Expected 60 accounts, found %', v_n; end if;
    select count(*) into v_n from erasure_requests;
    if v_n <> 6 then raise exception 'Expected 6 requests, found %', v_n; end if;
    select count(distinct email) into v_n from current_contacts;
    if v_n <> 400 then raise exception 'Expected 400 different emails, found %', v_n; end if;
    select count(*) into v_n from runs;
    if v_n <> 1 then raise exception 'Expected 1 run, found %', v_n; end if;

    -- Salesforce and tonight's extract must agree.
    select count(*) into v_n from (
      (select * from sf_contacts except select * from incoming_contacts)
      union all
      (select * from incoming_contacts except select * from sf_contacts)) d;
    if v_n <> 0 then raise exception 'Salesforce and the extract differ on % rows', v_n; end if;

    raise notice '% ok: % contacts and % accounts wiped, % without a request',
      s.scenario, v_contacts, v_accounts, v_unasked;
  end loop;

  select sum(c.open_deal_value) into v_n
  from current_contacts c
  where c.id in (select record_id from extract_changes
                 where object = 'Contact' and change_type = 'wiped' and not erasure_requested);
  if v_n <> 720000 then raise exception 'Expected 720000 of open deals, found %', v_n; end if;

  raise notice 'All checks passed';
end;
$$;
