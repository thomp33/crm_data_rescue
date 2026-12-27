-- Demo database: finding and fixing a GDPR job that wiped too much.
-- Stands in for the customer's reporting database on AWS.
-- Safe to run again: it drops and recreates everything it owns.
--
-- Three copies of the same records:
--   sf_*        simulated Salesforce, where the business works
--   current_*   last accepted extract, the good copy that reports read
--   incoming_*  tonight's extract, not accepted yet
--
-- Decision: current and incoming are separate tables, so overwriting the good
-- copy is always a deliberate step and never a side effect of the extract.

begin;

drop view  if exists extract_changes cascade;
drop table if exists runs, erasure_requests,
  incoming_contacts, current_contacts, sf_contacts,
  incoming_accounts, current_accounts, sf_accounts cascade;

create table sf_accounts (
  id               text primary key,
  name             text not null,
  phone            text,
  billing_street   text,
  last_modified_by text not null,
  last_modified_at timestamptz not null
);

create table sf_contacts (
  id               text primary key,
  account_id       text not null,
  first_name       text,
  last_name        text not null,      -- required in Salesforce too
  email            text,               -- blanked when wiped: Salesforce rejects 'REDACTED' as an email
  phone            text,
  job_title        text,
  open_deal_value  integer not null default 0,
  last_modified_by text not null,      -- tells a bulk job apart from a rep's edit
  last_modified_at timestamptz not null
);

-- "like ... including all" keeps the three copies identical in shape.
create table current_accounts  (like sf_accounts including all);
create table incoming_accounts (like sf_accounts including all);
create table current_contacts  (like sf_contacts including all);
create table incoming_contacts (like sf_contacts including all);

create index on sf_contacts (account_id);

-- People who asked to be erased. Nothing may ever restore them.
create table erasure_requests (
  id           text primary key,
  contact_id   text not null unique,
  requested_at timestamptz not null
);

-- One row per nightly extract. Holds IDs, counts and decisions only.
-- Decision: no names or emails here, so the audit trail can be kept
-- without keeping the personal data someone asked us to erase.
create table runs (
  id             uuid primary key default gen_random_uuid(),
  scenario       text not null,
  job_name       text not null,
  job_query      text not null,
  job_ran_at     timestamptz not null,
  landed_at      timestamptz not null,
  status         text not null default 'landed'
                 check (status in ('landed', 'held', 'accepted', 'restored')),
  verdict        text check (verdict in ('normal', 'suspicious', 'unsure')),
  verdict_reason text,
  decided_by     text,
  decided_at     timestamptz,
  restored_ids   text[] not null default '{}',
  ai_cost_usd    numeric(10, 6) not null default 0
);

-- What changed between the good copy and tonight's extract, one row per field.
-- Decision: it returns the type of change, never the values, so its output
-- can be given to the AI without sending personal data.
create view extract_changes as
with fields as (
  select 'Contact' as object, c.id as record_id, c.account_id, f.field, f.old, f.new,
         i.last_modified_by, i.last_modified_at
  from current_contacts c
  join incoming_contacts i using (id)
  cross join lateral (values
    ('FirstName', c.first_name, i.first_name),
    ('LastName',  c.last_name,  i.last_name),
    ('Email',     c.email,      i.email),
    ('Phone',     c.phone,      i.phone),
    ('Title',     c.job_title,  i.job_title)
  ) as f(field, old, new)
  union all
  select 'Account', a.id, a.id, f.field, f.old, f.new,
         i.last_modified_by, i.last_modified_at
  from current_accounts a
  join incoming_accounts i using (id)
  cross join lateral (values
    ('Phone',         a.phone,          i.phone),
    ('BillingStreet', a.billing_street, i.billing_street)
  ) as f(field, old, new)
)
select f.object, f.record_id, f.account_id, f.field,
       case when f.new = 'REDACTED' or f.new is null then 'wiped' else 'edited' end as change_type,
       f.last_modified_by as changed_by,
       f.last_modified_at as changed_at,
       f.object = 'Contact' and e.contact_id is not null as erasure_requested
from fields f
left join erasure_requests e on e.contact_id = f.record_id
where f.old is distinct from f.new;

commit;
