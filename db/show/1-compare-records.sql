-- The same people in all three copies. Run it before the restore, then again after.
-- Read only. Uses the newest demo run, so open the demo just before.
with run as (select id, restored_ids from rescue.runs order by created_at desc limit 1),
picked as (
  select c.id, e.contact_id is not null as asked,
         row_number() over (partition by e.contact_id is not null order by c.id) as n
  from rescue.incoming_contacts c
  join run on run.id = c.run_id
  left join rescue.erasure_requests e on e.run_id = c.run_id and e.contact_id = c.id
  where e.contact_id is not null                 -- asked to be erased
     or c.id = any (run.restored_ids)            -- already repaired
     or c.id in (select record_id from rescue.restorable_records r where r.run_id = run.id)  -- damaged
)
select p.id as record,
       case when p.asked then 'Yes' else 'No' end as asked_to_be_erased,
       concat_ws(' | ', g.first_name, g.last_name, coalesce(g.email, '(empty)'), coalesce(g.phone, '(empty)')) as last_good_copy,
       concat_ws(' | ', t.first_name, t.last_name, coalesce(t.email, '(empty)'), coalesce(t.phone, '(empty)')) as last_nights_copy,
       concat_ws(' | ', s.first_name, s.last_name, coalesce(s.email, '(empty)'), coalesce(s.phone, '(empty)')) as salesforce_now
from picked p
cross join run
join rescue.current_contacts  g on g.run_id = run.id and g.id = p.id
join rescue.incoming_contacts t on t.run_id = run.id and t.id = p.id
join rescue.sf_contacts       s on s.run_id = run.id and s.id = p.id
where (p.asked and p.n <= 2) or (not p.asked and p.n <= 4)
order by p.asked, p.id;
