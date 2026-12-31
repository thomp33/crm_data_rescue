-- What the data API is allowed to do to the demo data.
-- Decision: the rules live in the database, not in the Lambda or the app, so no
-- caller can skip them: not a bug, not the AI, not a person in a hurry.
--
-- Error codes the API turns into HTTP statuses:
--   DR404 run not found   DR409 not allowed now   DR403 asked to be erased   DR422 not restorable
--
-- Run after schema.sql and seed.sql. Safe to run again.

begin;
set local search_path = rescue;

-- Damaged records: something was wiped, and the person did not ask for it.
-- Decision: whoever changed the record last. Salesforce keeps one name per record, so
-- a rep's edit after the job hid the damage, and the restore then lost the good copy.
-- Something a rep cleared on purpose is listed too: a person can leave it out.
create or replace view restorable_records as
select distinct c.run_id, c.object, c.record_id, c.account_id
from extract_changes c
where c.change_type = 'wiped' and not c.erasure_requested;

-- Records in the good copy that tonight's extract no longer has: deleted in
-- Salesforce. extract_changes compares records found in both, so it can't see them.
create or replace view missing_records as
select c.run_id, 'Contact' as object, c.id as record_id, c.account_id, c.open_deal_value,
       exists (select 1 from erasure_requests e where e.run_id = c.run_id and e.contact_id = c.id) as erasure_requested
from current_contacts c
where not exists (select 1 from incoming_contacts i where i.run_id = c.run_id and i.id = c.id)
union all
select a.run_id, 'Account', a.id, a.id, 0, false
from current_accounts a
where not exists (select 1 from incoming_accounts i where i.run_id = a.run_id and i.id = a.id);

-- Makes tonight's extract the good copy, with its new and deleted records too.
-- Anything in p_keep stays as it is, so good data is never lost by accepting.
create or replace function accept_incoming(p_run uuid, p_keep text[]) returns void
language sql set search_path = rescue as $$
  update current_contacts c
  set (account_id, first_name, last_name, email, phone, job_title, open_deal_value, last_modified_by, last_modified_at)
    = (i.account_id, i.first_name, i.last_name, i.email, i.phone, i.job_title, i.open_deal_value, i.last_modified_by, i.last_modified_at)
  from incoming_contacts i
  where c.run_id = p_run and i.run_id = p_run and i.id = c.id and c.id <> all (p_keep);

  update current_accounts a
  set (name, phone, billing_street, last_modified_by, last_modified_at)
    = (i.name, i.phone, i.billing_street, i.last_modified_by, i.last_modified_at)
  from incoming_accounts i
  where a.run_id = p_run and i.run_id = p_run and i.id = a.id and a.id <> all (p_keep);

  delete from current_contacts c where c.run_id = p_run and c.id <> all (p_keep)
    and not exists (select 1 from incoming_contacts i where i.run_id = p_run and i.id = c.id);
  delete from current_accounts a where a.run_id = p_run and a.id <> all (p_keep)
    and not exists (select 1 from incoming_accounts i where i.run_id = p_run and i.id = a.id);
  insert into current_contacts select * from incoming_contacts where run_id = p_run on conflict do nothing;
  insert into current_accounts select * from incoming_accounts where run_id = p_run on conflict do nothing;
$$;

-- Contact details the job cleared that nobody asked for, and that it never
-- cleared on an earlier night.
create or replace view unusual_wipes as
select c.run_id, c.record_id, c.object, c.field
from extract_changes c
join runs r on r.id = c.run_id and r.job_name = c.changed_by
where c.change_type = 'wiped' and not c.erasure_requested
  and not exists (
    select 1 from job_history h
    where h.run_id = c.run_id and h.job_name = r.job_name and h.object = c.object
      and h.field = c.field and h.change_type = 'wiped');

-- Records what the AI decided. Only 'normal' lets the extract through, and even
-- then the safety net holds it if one job changed more than 25 records, or
-- cleared something nobody asked for and it has never cleared before, or if
-- anything else cleared details of more than 5 records, or if records are missing.
-- Decision: people delete a contact now and then, so up to 5 may go. Not one with
-- an open deal, and never an account. lib/evidence.ts has the same rule.
create or replace function record_verdict(p_run uuid, p_verdict text, p_reason text, p_cost numeric default 0)
returns runs
language plpgsql set search_path = rescue as $$
declare
  v_run     runs;
  v_changed integer;
  v_outside integer;
begin
  select * into v_run from runs where id = p_run for update;
  if not found then
    raise exception 'This run no longer exists' using errcode = 'DR404';
  end if;
  -- Workflow steps can run twice. The first verdict stands.
  if v_run.status <> 'landed' then
    return v_run;
  end if;

  select count(distinct record_id) into v_changed
  from extract_changes where run_id = p_run and changed_by = v_run.job_name;
  -- Wiped by anything but the job. Reps clear a detail now and then, so up to 5 may go.
  select count(distinct record_id) into v_outside
  from extract_changes where run_id = p_run and changed_by <> v_run.job_name
    and change_type = 'wiped' and not erasure_requested;

  if p_verdict = 'normal' and v_changed <= 25 and v_outside <= 5
     and not exists (select 1 from unusual_wipes where run_id = p_run)
     and not exists (select 1 from missing_records where run_id = p_run and not erasure_requested
                       and (object = 'Account' or open_deal_value > 0))
     and (select count(*) from missing_records where run_id = p_run and not erasure_requested) <= 5 then
    perform accept_incoming(p_run, '{}');
    v_run.status := 'accepted';
  else
    v_run.status := 'held';
  end if;

  update runs
  set status = v_run.status, verdict = p_verdict, verdict_reason = p_reason, ai_cost_usd = p_cost
  where id = p_run
  returning * into v_run;
  return v_run;
end;
$$;

-- Restores approved records: Salesforce first, then the database.
-- All or nothing. Running it again with the same records changes nothing.
create or replace function restore_records(p_run uuid, p_ids text[], p_by text)
returns runs
language plpgsql set search_path = rescue as $$
declare
  v_run runs;
  v_new text[];
begin
  select * into v_run from runs where id = p_run for update;
  if not found then
    raise exception 'This run no longer exists' using errcode = 'DR404';
  end if;
  if v_run.status not in ('held', 'restored') then
    raise exception 'Only a held extract can be restored' using errcode = 'DR409';
  end if;
  if exists (select 1 from erasure_requests where run_id = p_run and contact_id = any (p_ids)) then
    raise exception 'The list includes someone who asked to be erased' using errcode = 'DR403';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_new
  from unnest(p_ids) as x where x <> all (v_run.restored_ids);

  if exists (select 1 from unnest(v_new) as x where x not in (select record_id from restorable_records where run_id = p_run)) then
    raise exception 'The list includes a record this job did not damage' using errcode = 'DR422';
  end if;
  if cardinality(v_new) = 0 then
    return v_run;
  end if;

  -- 1. Salesforce. Only fields that are still wiped are filled in, so an edit
  --    a rep has made since then is kept.
  update sf_contacts s
  set first_name = case when s.first_name = 'REDACTED' or s.first_name is null then c.first_name else s.first_name end,
      last_name  = case when s.last_name  = 'REDACTED' then c.last_name else s.last_name end,
      email      = coalesce(s.email, c.email),
      phone      = case when s.phone = 'REDACTED' or s.phone is null then c.phone else s.phone end,
      job_title  = case when s.job_title = 'REDACTED' or s.job_title is null then c.job_title else s.job_title end,
      last_modified_by = p_by, last_modified_at = now()
  from current_contacts c
  where s.run_id = p_run and c.run_id = p_run and c.id = s.id and s.id = any (v_new);

  update sf_accounts s
  set phone          = case when s.phone = 'REDACTED' or s.phone is null then a.phone else s.phone end,
      billing_street = case when s.billing_street = 'REDACTED' or s.billing_street is null then a.billing_street else s.billing_street end,
      last_modified_by = p_by, last_modified_at = now()
  from current_accounts a
  where s.run_id = p_run and a.run_id = p_run and a.id = s.id and s.id = any (v_new);

  -- 2. The database: correct the extract from Salesforce, then accept it.
  delete from incoming_contacts where run_id = p_run and id = any (v_new);
  insert into incoming_contacts select * from sf_contacts where run_id = p_run and id = any (v_new);
  delete from incoming_accounts where run_id = p_run and id = any (v_new);
  insert into incoming_accounts select * from sf_accounts where run_id = p_run and id = any (v_new);

  perform accept_incoming(p_run, array(
    select record_id from restorable_records where run_id = p_run and record_id <> all (v_new)
    union all
    select record_id from missing_records where run_id = p_run and not erasure_requested
  ));

  update runs
  set status = 'restored', decided_by = p_by, decided_at = now(),
      restored_ids = restored_ids || v_new
  where id = p_run
  returning * into v_run;
  return v_run;
end;
$$;

-- For when the AI held something that was meant to happen. A person lets the
-- extract through as it is, and says why.
create or replace function accept_extract(p_run uuid, p_by text, p_note text)
returns runs
language plpgsql set search_path = rescue as $$
declare
  v_run runs;
begin
  select * into v_run from runs where id = p_run for update;
  if not found then
    raise exception 'This run no longer exists' using errcode = 'DR404';
  end if;
  -- Running it twice changes nothing.
  if v_run.status = 'accepted' and v_run.decided_by is not null then
    return v_run;
  end if;
  if v_run.status <> 'held' then
    raise exception 'Only a held extract can be let through' using errcode = 'DR409';
  end if;

  perform accept_incoming(p_run, '{}');
  update runs
  set status = 'accepted', decided_by = p_by, decided_at = now(), decision_note = p_note
  where id = p_run
  returning * into v_run;
  return v_run;
end;
$$;

-- For deleted records. The administrator brings them back in Salesforce, outside this
-- app, so this looks again. The copy is accepted only when nothing is missing or
-- damaged any more. Until then it stays held.
create or replace function recheck_extract(p_run uuid, p_by text)
returns runs
language plpgsql set search_path = rescue as $$
declare
  v_run     runs;
  v_missing text[];
begin
  select * into v_run from runs where id = p_run for update;
  if not found then
    raise exception 'This run no longer exists' using errcode = 'DR404';
  end if;
  -- Running it twice changes nothing.
  if v_run.status = 'accepted' and v_run.decided_by is not null then
    return v_run;
  end if;
  if v_run.status <> 'held' then
    raise exception 'Only a held extract can be checked again' using errcode = 'DR409';
  end if;

  -- Someone who asked to be erased is never copied back, even if Salesforce has them again.
  select coalesce(array_agg(record_id), '{}') into v_missing
  from missing_records where run_id = p_run and not erasure_requested;
  insert into incoming_contacts select * from sf_contacts where run_id = p_run and id = any (v_missing);
  insert into incoming_accounts select * from sf_accounts where run_id = p_run and id = any (v_missing);

  if exists (select 1 from missing_records where run_id = p_run and not erasure_requested)
     or exists (select 1 from restorable_records where run_id = p_run) then
    return v_run;
  end if;

  perform accept_incoming(p_run, '{}');
  update runs
  set status = 'accepted', decided_by = p_by, decided_at = now(), decision_note = 'The deleted records are back in Salesforce'
  where id = p_run
  returning * into v_run;
  return v_run;
end;
$$;

-- Demo only: stands in for the administrator using Salesforce's Recycle Bin.
create or replace function demo_undelete(p_run uuid) returns void
language sql set search_path = rescue as $$
  insert into sf_contacts select * from current_contacts where run_id = p_run
    and id in (select record_id from missing_records where run_id = p_run and not erasure_requested) on conflict do nothing;
  insert into sf_accounts select * from current_accounts where run_id = p_run
    and id in (select record_id from missing_records where run_id = p_run and not erasure_requested) on conflict do nothing;
$$;

commit;
