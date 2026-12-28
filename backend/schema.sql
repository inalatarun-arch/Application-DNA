-- Application DNA team workspace, for a Supabase project (or any Postgres 15+ with Supabase Auth in front of it).
-- Paste this whole file into the Supabase SQL editor and run it once. Running it again is safe and keeps the data.
--
-- Every table has row level security on and no policies, so nobody can touch one directly. The app can only call the
-- functions below, and each one checks who is signed in and what their role allows:
--   viewer    reads
--   editor    reads and edits, but cannot approve or reject
--   approver  edits, and can approve or reject
--   admin     everything, plus members, limits and retention

create schema if not exists dna;
revoke all on schema dna from public;

create table if not exists dna.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  -- Days of change history to keep.
  retention_days int not null default 365 check (retention_days between 30 and 3650),
  -- AI requests allowed per member per month through the gateway. Null means no limit.
  ai_monthly_requests int check (ai_monthly_requests >= 0),
  created_at timestamptz not null default now()
);

create table if not exists dna.members (
  org_id uuid not null references dna.orgs on delete cascade,
  user_id uuid not null,
  email text not null,
  role text not null check (role in ('viewer', 'editor', 'approver', 'admin')),
  added_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists members_user on dna.members (user_id);

create table if not exists dna.invites (
  org_id uuid not null references dna.orgs on delete cascade,
  email text not null,
  role text not null check (role in ('viewer', 'editor', 'approver', 'admin')),
  invited_by text not null,
  created_at timestamptz not null default now(),
  primary key (org_id, email)
);
create index if not exists invites_email on dna.invites (email);

create sequence if not exists dna.rev_seq;

create table if not exists dna.records (
  org_id uuid not null references dna.orgs on delete cascade,
  tbl text not null,
  id text not null,
  data jsonb,
  rev bigint not null,
  deleted boolean not null default false,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (org_id, tbl, id)
);
create index if not exists records_rev on dna.records (org_id, rev);

create table if not exists dna.history (
  id bigint generated always as identity primary key,
  org_id uuid not null references dna.orgs on delete cascade,
  at timestamptz not null default now(),
  email text not null,
  tbl text not null,
  record_id text not null,
  action text not null,
  label text not null default '',
  fields text[] not null default '{}'
);
create index if not exists history_org on dna.history (org_id, id desc);

create table if not exists dna.ai_requests (
  org_id uuid not null references dna.orgs on delete cascade,
  user_id uuid not null,
  month text not null,
  requests int not null default 0,
  primary key (org_id, user_id, month)
);

alter table dna.orgs enable row level security;
alter table dna.members enable row level security;
alter table dna.invites enable row level security;
alter table dna.records enable row level security;
alter table dna.history enable row level security;
alter table dna.ai_requests enable row level security;

-- ------------------------------------------------------------------ helpers (not callable from the app)

-- The signed-in person's confirmed email. An unconfirmed address must not be able to claim an invitation.
create or replace function dna.my_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

create or replace function dna.role_in(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from dna.members m where m.org_id = p_org and m.user_id = auth.uid()
$$;

-- An unknown rule counts as the strictest one.
create or replace function dna.role_rank(p_role text) returns int
language sql immutable set search_path = '' as $$ select case p_role when 'viewer' then 0 when 'editor' then 1 when 'approver' then 2 else 3 end $$;

create or replace function dna.need(p_org uuid, variadic p_roles text[]) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_role text := dna.role_in(p_org);
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if v_role is null then raise exception 'You are not a member of this workspace.' using errcode = '42501'; end if;
  if not (v_role = any (p_roles)) then raise exception 'Your role (%) does not allow this.', v_role using errcode = '42501'; end if;
  return v_role;
end $$;

-- ------------------------------------------------------------------ workspaces and members

-- Workspaces the person belongs to. Also accepts any invitation waiting for their confirmed email.
create or replace function public.my_workspaces() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text := dna.my_email();
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if v_email is not null then
    with taken as (delete from dna.invites i where i.email = v_email returning i.org_id, i.role)
    insert into dna.members (org_id, user_id, email, role)
      select t.org_id, auth.uid(), v_email, t.role from taken t
      on conflict (org_id, user_id) do nothing;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'role', m.role) order by o.name)
    from dna.members m join dna.orgs o on o.id = m.org_id where m.user_id = auth.uid()), '[]'::jsonb);
end $$;

create or replace function public.create_workspace(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_email text := dna.my_email();
begin
  if v_email is null then raise exception 'Confirm your email address first.' using errcode = '42501'; end if;
  if (select count(*) from dna.members m where m.user_id = auth.uid() and m.role = 'admin') >= 20 then
    raise exception 'You already manage 20 workspaces.' using errcode = '42501';
  end if;
  insert into dna.orgs (name) values (trim(p_name)) returning id into v_org;
  insert into dna.members (org_id, user_id, email, role) values (v_org, auth.uid(), v_email, 'admin');
  return jsonb_build_object('id', v_org, 'name', trim(p_name), 'role', 'admin');
end $$;

create or replace function public.my_role(p_org uuid) returns text
language sql stable security definer set search_path = '' as $$ select dna.role_in(p_org) $$;

create or replace function public.workspace_admin(p_org uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform dna.need(p_org, 'admin');
  return (select jsonb_build_object(
    'name', o.name, 'retentionDays', o.retention_days, 'aiMonthlyRequests', o.ai_monthly_requests,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('userId', m.user_id, 'email', m.email, 'role', m.role, 'addedAt', m.added_at,
        'aiRequests', coalesce((select a.requests from dna.ai_requests a where a.org_id = p_org and a.user_id = m.user_id and a.month = to_char(now() at time zone 'utc', 'YYYY-MM')), 0)) order by m.email), '[]'::jsonb)
      from dna.members m where m.org_id = p_org),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('email', i.email, 'role', i.role, 'createdAt', i.created_at) order by i.email), '[]'::jsonb) from dna.invites i where i.org_id = p_org),
    'records', (select count(*) from dna.records r where r.org_id = p_org and not r.deleted))
    from dna.orgs o where o.id = p_org);
end $$;

create or replace function public.update_workspace(p_org uuid, p_name text, p_retention_days int, p_ai_monthly_requests int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform dna.need(p_org, 'admin');
  update dna.orgs set name = trim(p_name), retention_days = p_retention_days, ai_monthly_requests = p_ai_monthly_requests where id = p_org;
end $$;

create or replace function public.invite_member(p_org uuid, p_email text, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(p_email));
begin
  perform dna.need(p_org, 'admin');
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address.' using errcode = '22023'; end if;
  if exists (select 1 from dna.members m where m.org_id = p_org and m.email = v_email) then raise exception 'That person is already a member.' using errcode = '22023'; end if;
  insert into dna.invites (org_id, email, role, invited_by) values (p_org, v_email, p_role, dna.my_email())
    on conflict (org_id, email) do update set role = excluded.role, invited_by = excluded.invited_by, created_at = now();
end $$;

create or replace function public.cancel_invite(p_org uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform dna.need(p_org, 'admin');
  delete from dna.invites where org_id = p_org and email = lower(trim(p_email));
end $$;

-- p_role null removes the member. Members can remove themselves. The last admin always stays.
create or replace function public.set_member(p_org uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (p_role is null and p_user = auth.uid()) then perform dna.need(p_org, 'admin'); end if;
  -- Serialise changes to admins, so two of them cannot demote each other at the same moment.
  perform 1 from dna.orgs o where o.id = p_org for update;
  if (select m.role from dna.members m where m.org_id = p_org and m.user_id = p_user) = 'admin' and p_role is distinct from 'admin'
     and (select count(*) from dna.members m where m.org_id = p_org and m.role = 'admin') = 1 then
    raise exception 'A workspace needs at least one admin. Make someone else an admin first.' using errcode = '22023';
  end if;
  if p_role is null then delete from dna.members where org_id = p_org and user_id = p_user;
  else update dna.members set role = p_role where org_id = p_org and user_id = p_user;
  end if;
end $$;

-- ------------------------------------------------------------------ shared data

-- Changes after p_since, oldest first. The app keeps the returned cursor and asks again.
create or replace function public.sync_pull(p_org uuid, p_since bigint, p_limit int default 300) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_next bigint; v_count int; v_limit int := least(greatest(p_limit, 1), 500); v_role text;
begin
  v_role := dna.need(p_org, 'viewer', 'editor', 'approver', 'admin');
  select coalesce(jsonb_agg(jsonb_build_object('tbl', x.tbl, 'id', x.id, 'data', x.data, 'rev', x.rev, 'deleted', x.deleted) order by x.rev), '[]'::jsonb), coalesce(max(x.rev), p_since), count(*)
    into v_rows, v_next, v_count
    from (select * from dna.records r where r.org_id = p_org and r.rev > p_since order by r.rev limit v_limit) x;
  return jsonb_build_object('rows', v_rows, 'next', v_next, 'more', v_count = v_limit, 'role', v_role);
end $$;

-- Saves changes. Each one is judged separately and gets its own answer:
--   {ok, rev}                       saved
--   {conflict, rev, data, deleted}  someone else saved first; the app takes their version
--   {denied, reason, rev, data}     the role does not allow it; the app goes back to the stored version
create or replace function public.sync_push(p_org uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c_tables constant text[] := array['applications','modules','screens','screenMedia','functionalities','technicalComponents','projects','requirements',
    'artifacts','testCases','defects','meetings','candidates','deliveryDocuments','deliveryDocumentVersions','deliveryApprovals','organizationTemplates',
    'deliveryStories','requirementTraces','agents','externalLinks','codeLinks','testRuns','teams','templateFiles','workspaceRules'];
  c_decided constant text[] := array['approved','rejected'];
  v_role text; v_email text := dna.my_email(); v_out jsonb := '[]'::jsonb; v_change jsonb; v_old dna.records%rowtype; v_found boolean;
  v_tbl text; v_id text; v_data jsonb; v_del boolean; v_base bigint; v_rev bigint; v_deny text; v_code text; v_was text; v_now text;
  v_rules jsonb; v_scope text;
begin
  v_role := dna.need(p_org, 'editor', 'approver', 'admin');
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 200 then raise exception 'Send between 1 and 200 changes.' using errcode = '22023'; end if;
  -- One writer at a time per workspace: revisions then become visible in order, so a reader's cursor never skips one.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 0));

  for v_change in select * from jsonb_array_elements(p_changes) loop
    v_tbl := v_change->>'tbl'; v_id := v_change->>'id'; v_del := coalesce((v_change->>'deleted')::boolean, false);
    v_data := case when v_del then null else v_change->'data' end; v_base := coalesce((v_change->>'base')::bigint, 0); v_deny := null;

    if v_tbl is null or not (v_tbl = any (c_tables)) or coalesce(length(v_id), 0) not between 1 and 200 then
      v_out := v_out || jsonb_build_object('tbl', v_tbl, 'id', v_id, 'denied', true, 'code', 'invalid', 'rev', 0, 'reason', 'This kind of record cannot be shared.');
      continue;
    end if;
    select * into v_old from dna.records r where r.org_id = p_org and r.tbl = v_tbl and r.id = v_id;
    v_found := found;

    if not v_del and (jsonb_typeof(v_data) is distinct from 'object' or v_data->>'id' is distinct from v_id) then v_deny := 'The record is not valid.';
    elsif not v_del and pg_column_size(v_data) > 8000000 then v_deny := 'The record is larger than 8 MB.';
    end if;

    -- Nothing new to save, for example a retry after a lost reply.
    if v_deny is null and v_found and v_old.deleted = v_del and (v_old.data - 'signedInAs') is not distinct from (v_data - 'signedInAs') then
      v_out := v_out || jsonb_build_object('tbl', v_tbl, 'id', v_id, 'ok', true, 'rev', v_old.rev);
      continue;
    end if;
    if v_deny is null and v_found and v_old.rev <> v_base then
      v_out := v_out || jsonb_build_object('tbl', v_tbl, 'id', v_id, 'conflict', true, 'rev', v_old.rev, 'data', v_old.data, 'deleted', v_old.deleted);
      continue;
    end if;

    v_code := case when v_deny is null then 'role' else 'invalid' end;
    -- Approving and rejecting need an approver, in both directions: undoing a decision is a decision too.
    if v_deny is null and v_role = 'editor' then
      if v_tbl = 'deliveryApprovals' then
        if (v_data->>'decision' = any (c_decided)) or (v_found and v_old.data->>'decision' = any (c_decided)) then v_deny := 'Only an approver or admin can approve or reject.'; end if;
      elsif v_tbl in ('requirements', 'deliveryDocuments', 'artifacts') then
        v_was := case when v_found and not v_old.deleted then coalesce(v_old.data->>'status', '') else '' end;
        v_now := coalesce(v_data->>'status', '');
        if v_was is distinct from v_now and (v_now = any (c_decided) or v_was = any (c_decided)) then v_deny := 'Only an approver or admin can approve or reject.'; end if;
        -- An editor may not rewrite what was approved while leaving the approval in place.
        if v_deny is null and v_was = 'approved' and (v_data - 'updatedAt') is distinct from (v_old.data - 'updatedAt') then v_deny := 'This is approved. Ask an approver to reopen it before changing it.'; end if;
      end if;
    end if;

    -- Teams and publishing rules belong to admins.
    if v_deny is null and v_tbl in ('teams', 'workspaceRules') and v_role <> 'admin' then
      v_deny := case v_tbl when 'teams' then 'Only an admin can manage teams.' else 'Only an admin can change who publishes templates.' end;
    end if;
    -- Editing a draft is open to every editor. Changing what is published, or where it applies, follows the rule for that level.
    if v_deny is null and v_tbl = 'organizationTemplates' and v_role <> 'admin' then
      if (v_data->'published') is distinct from (case when v_found then v_old.data->'published' end)
         or (v_found and v_old.data->'published' is not null and ((v_data->'scope') is distinct from (v_old.data->'scope') or (v_data->'scopeId') is distinct from (v_old.data->'scopeId') or (v_data->'kind') is distinct from (v_old.data->'kind'))) then
        select r.data into v_rules from dna.records r where r.org_id = p_org and r.tbl = 'workspaceRules' and r.id = 'templates' and not r.deleted;
        foreach v_scope in array array[v_data->>'scope', case when v_found then v_old.data->>'scope' end] loop
          if v_scope is not null and dna.role_rank(v_role) < dna.role_rank(coalesce(v_rules->>v_scope, case v_scope when 'application' then 'editor' when 'team' then 'approver' else 'admin' end)) then
            v_deny := 'Your role cannot publish templates at this level. Send it for approval instead.';
          end if;
        end loop;
      end if;
    end if;
    -- An uploaded file never changes, so nobody can swap what an approved template looks like.
    if v_deny is null and v_tbl = 'templateFiles' and v_found and not v_old.deleted then
      if not v_del then v_deny := 'A template file cannot be changed. Upload a new one.';
      elsif v_role <> 'admin' and exists (select 1 from dna.records r where r.org_id = p_org and r.tbl = 'organizationTemplates' and not r.deleted and r.data->'published'->>'fileId' = v_id) then v_deny := 'A published template uses this file.';
      end if;
    end if;

    if v_deny is not null then
      v_out := v_out || jsonb_build_object('tbl', v_tbl, 'id', v_id, 'denied', true, 'code', v_code, 'reason', v_deny, 'rev', coalesce(v_old.rev, 0), 'data', v_old.data, 'deleted', coalesce(v_old.deleted, true));
      continue;
    end if;

    -- The name typed into an approval is a claim. The account that made it is recorded by the server.
    if v_tbl = 'deliveryApprovals' and not v_del then v_data := v_data || jsonb_build_object('signedInAs', v_email); end if;

    v_rev := nextval('dna.rev_seq');
    insert into dna.records (org_id, tbl, id, data, rev, deleted, updated_by) values (p_org, v_tbl, v_id, v_data, v_rev, v_del, v_email)
      on conflict (org_id, tbl, id) do update set data = excluded.data, rev = excluded.rev, deleted = excluded.deleted, updated_by = excluded.updated_by, updated_at = now();
    insert into dna.history (org_id, email, tbl, record_id, action, label, fields) values (
      p_org, v_email, v_tbl, v_id,
      case when v_del then 'deleted' when not v_found or v_old.deleted then 'created' else 'updated' end,
      left(coalesce(v_data->>'name', v_data->>'title', v_data->>'scenario', v_old.data->>'name', v_old.data->>'title', v_old.data->>'scenario', ''), 120),
      case when v_del or not v_found or v_old.deleted then '{}' else
        coalesce((select array_agg(k.key order by k.key) from jsonb_object_keys(v_data) k(key) where k.key <> 'updatedAt' and v_data->k.key is distinct from v_old.data->k.key), '{}') end);
    v_out := v_out || jsonb_build_object('tbl', v_tbl, 'id', v_id, 'ok', true, 'rev', v_rev);
  end loop;

  delete from dna.history h using dna.orgs o where o.id = p_org and h.org_id = p_org and h.at < now() - make_interval(days => o.retention_days);
  return v_out;
end $$;

create or replace function public.workspace_history(p_org uuid, p_before bigint default null, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform dna.need(p_org, 'viewer', 'editor', 'approver', 'admin');
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.id desc) from (
    select h.id, h.at, h.email, h.tbl, h.record_id as "recordId", h.action, h.label, h.fields from dna.history h
    where h.org_id = p_org and (p_before is null or h.id < p_before) order by h.id desc limit least(greatest(p_limit, 1), 200)) x), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ AI limit, called by the gateway before each AI request

create or replace function public.ai_reserve(p_org uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_limit int; v_used int;
begin
  perform dna.need(p_org, 'viewer', 'editor', 'approver', 'admin');
  select o.ai_monthly_requests into v_limit from dna.orgs o where o.id = p_org;
  insert into dna.ai_requests as a (org_id, user_id, month, requests) values (p_org, auth.uid(), to_char(now() at time zone 'utc', 'YYYY-MM'), 1)
    on conflict (org_id, user_id, month) do update set requests = a.requests + 1 returning a.requests into v_used;
  if v_limit is not null and v_used > v_limit then
    raise exception 'You have used this month''s % AI requests. An admin can raise the limit.', v_limit using errcode = 'P0429';
  end if;
  return v_used;
end $$;

-- ------------------------------------------------------------------ who may call what

do $$
declare f text;
begin
  foreach f in array array['my_workspaces()', 'create_workspace(text)', 'my_role(uuid)', 'workspace_admin(uuid)', 'update_workspace(uuid,text,int,int)', 'invite_member(uuid,text,text)',
    'cancel_invite(uuid,text)', 'set_member(uuid,uuid,text)', 'sync_pull(uuid,bigint,int)', 'sync_push(uuid,jsonb)', 'workspace_history(uuid,bigint,int)', 'ai_reserve(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on all functions in schema dna from public;
