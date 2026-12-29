-- How many records are wiped in each copy. Run it before the restore, then again after.
-- Read only. Uses the newest demo run, so open the demo just before.
with run as (select id, status from rescue.runs order by created_at desc limit 1),
contacts as (
  select 1 as n, 'Last good copy (reports)' as copy, run_id, id, coalesce(phone, 'REDACTED') = 'REDACTED' as wiped from rescue.current_contacts
  union all select 2, 'Last night''s copy', run_id, id, coalesce(phone, 'REDACTED') = 'REDACTED' as wiped from rescue.incoming_contacts
  union all select 3, 'Salesforce', run_id, id, coalesce(phone, 'REDACTED') = 'REDACTED' as wiped from rescue.sf_contacts
),
accounts as (
  select 1 as n, run_id, phone from rescue.current_accounts
  union all select 2, run_id, phone from rescue.incoming_accounts
  union all select 3, run_id, phone from rescue.sf_accounts
)
select c.copy, run.status,
       count(*) as contacts,
       count(*) filter (where c.wiped) as contacts_wiped,
       count(*) filter (where c.wiped and e.contact_id is not null) as of_which_asked,
       count(*) filter (where c.wiped and e.contact_id is null) as wiped_by_mistake,
       (select count(*) from accounts a where a.run_id = run.id and a.n = c.n and coalesce(a.phone, 'REDACTED') = 'REDACTED') as accounts_wiped
from contacts c
join run on run.id = c.run_id
left join rescue.erasure_requests e on e.run_id = c.run_id and e.contact_id = c.id
group by c.n, c.copy, run.id, run.status
order by c.n;
