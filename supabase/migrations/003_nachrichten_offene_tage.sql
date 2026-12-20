-- Nachrichten (kleiner Chat), offene Tage und Änderungen für die Fahrer-Startseite

create table if not exists public.messages (
  id            bigint generated always as identity primary key,
  driver_id     uuid references public.drivers(id) on delete cascade,  -- null = Mitteilung an alle
  from_staff    boolean not null,
  author        text,
  body          text not null check (length(body) between 1 and 2000),
  created_at    timestamptz not null default now(),
  read_by_staff timestamptz
);
create index if not exists messages_driver_idx on public.messages(driver_id, created_at);
alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;

-- Wann hat die Fahrerin zuletzt Nachrichten bzw. Änderungen angeschaut?
alter table public.drivers add column if not exists seen_messages_at timestamptz;
alter table public.drivers add column if not exists seen_changes_at timestamptz;

-- ---------- Fahrer ----------
create or replace function public.d_messages(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_seen timestamptz;
begin
  select seen_messages_at into v_seen from public.drivers where id = v_id;
  update public.drivers set seen_messages_at = now() where id = v_id;
  return jsonb_build_object('seen_before', v_seen, 'messages', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'mine', not m.from_staff, 'all', m.driver_id is null,
             'author', m.author, 'body', m.body, 'at', m.created_at) order by m.created_at)
      from (select * from public.messages
             where (driver_id = v_id or driver_id is null) and created_at > now() - interval '180 days'
             order by created_at desc limit 200) m), '[]'));
end $$;

create or replace function public.d_send_message(p_token text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_name text;
begin
  if coalesce(trim(p_body), '') = '' then raise exception 'Bitte eine Nachricht schreiben.'; end if;
  if (select count(*) from public.messages where driver_id = v_id and not from_staff and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'Zu viele Nachrichten in kurzer Zeit. Bitte später nochmals.';
  end if;
  select display_name into v_name from public.drivers where id = v_id;
  insert into public.messages(driver_id, from_staff, author, body) values (v_id, false, v_name, left(trim(p_body), 2000));
  update public.drivers set seen_messages_at = now() where id = v_id;
end $$;

-- Ergänzungen für die Startseite: offene Tage, Änderungen, ungelesene Nachrichten
create or replace function public.d_home_extra(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_today date := public._today(); v_seen_c timestamptz; v_seen_m timestamptz;
begin
  select seen_changes_at, seen_messages_at into v_seen_c, v_seen_m from public.drivers where id = v_id;
  return jsonb_build_object(
    'open_days', coalesce((
      select jsonb_agg(jsonb_build_object('date', dy.date, 'required', dy.required, 'ist', x.ist,
               'my_plan', (select plan from public.entries e where e.driver_id = v_id and e.date = dy.date),
               'requested', exists (select 1 from public.change_requests r where r.driver_id = v_id and r.date = dy.date and r.status = 'offen'))
             order by dy.date)
        from public.days dy
        join public.periods p on p.id = dy.period_id
        cross join lateral (select count(*) ist from public.entries e where e.date = dy.date and e.plan = '1') x
       where p.status = 'veroeffentlicht' and not dy.closed and dy.date >= v_today
         and x.ist < dy.required
         and not exists (select 1 from public.entries e where e.driver_id = v_id and e.date = dy.date and e.plan in ('1', 'K'))), '[]'),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object('date', l.date, 'old', l.old_plan, 'new', l.new_plan, 'at', l.changed_at,
               'by', l.changed_by, 'unseen', v_seen_c is null or l.changed_at > v_seen_c) order by l.changed_at desc)
        from (select distinct on (date) * from public.plan_log
               where driver_id = v_id and changed_at > now() - interval '30 days' and date >= v_today - 1
               order by date, changed_at desc) l
       where l.old_plan is distinct from l.new_plan), '[]'),
    'unread', (select count(*) from public.messages m
                where m.from_staff and (m.driver_id = v_id or m.driver_id is null)
                  and (v_seen_m is null or m.created_at > v_seen_m))
  );
end $$;

create or replace function public.d_seen_changes(p_token text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  update public.drivers set seen_changes_at = now() where id = v_id;
end $$;

-- ---------- Zentrale Dienste & Admin ----------
create or replace function public.s_threads() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return jsonb_build_object(
    'threads', coalesce((
      select jsonb_agg(t order by (t->>'unread')::int > 0 desc, t->>'last_at' desc nulls last, t->>'name')
        from (select jsonb_build_object('driver_id', d.id, 'name', d.display_name, 'active', d.active,
                 'last_at', (select max(created_at) from public.messages m where m.driver_id = d.id),
                 'last_body', (select body from public.messages m where m.driver_id = d.id order by created_at desc limit 1),
                 'last_from_staff', (select from_staff from public.messages m where m.driver_id = d.id order by created_at desc limit 1),
                 'unread', (select count(*) from public.messages m where m.driver_id = d.id and not m.from_staff and m.read_by_staff is null)) t
                from public.drivers d where d.active or exists (select 1 from public.messages m where m.driver_id = d.id)) x), '[]'),
    'broadcasts', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'author', author, 'body', body, 'at', created_at) order by created_at desc)
        from (select * from public.messages where driver_id is null order by created_at desc limit 30) b), '[]'),
    'unread', (select count(*) from public.messages where not from_staff and read_by_staff is null));
end $$;

create or replace function public.s_thread(p_driver uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  update public.messages set read_by_staff = now() where driver_id = p_driver and not from_staff and read_by_staff is null;
  return jsonb_build_object(
    'driver', (select jsonb_build_object('id', id, 'name', display_name, 'phone', coalesce(mobile, phone),
                 'seen_at', seen_messages_at) from public.drivers where id = p_driver),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.from_staff, 'all', m.driver_id is null, 'author', m.author,
               'body', m.body, 'at', m.created_at) order by m.created_at)
        from (select * from public.messages where (driver_id = p_driver or driver_id is null)
               and created_at > now() - interval '180 days' order by created_at desc limit 200) m), '[]'));
end $$;

-- p_driver null = Mitteilung an alle Fahrerinnen und Fahrer
create or replace function public.s_send_message(p_driver uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  if coalesce(trim(p_body), '') = '' then raise exception 'Bitte eine Nachricht schreiben.'; end if;
  insert into public.messages(driver_id, from_staff, author, body)
  values (p_driver, true, coalesce(s.name, s.email), left(trim(p_body), 2000));
end $$;

create or replace function public.s_unread() returns int
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return (select count(*) from public.messages where not from_staff and read_by_staff is null);
end $$;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.d_names(), public.d_login(uuid, text), public.d_logout(text), public.d_change_pin(text, text, text),
  public.d_home(text), public.d_plans(text), public.d_form(text, uuid), public.d_save_form(text, uuid, jsonb),
  public.d_request(text, date, text, text, text), public.d_cancel_request(text, uuid),
  public.d_messages(text), public.d_send_message(text, text), public.d_home_extra(text), public.d_seen_changes(text)
to anon, authenticated;
grant execute on function
  public.s_me(), public.s_overview(), public.s_period(uuid),
  public.s_create_period(date, date, text, date, text), public.s_update_period(uuid, text, date, text),
  public.s_set_status(uuid, text), public.s_set_day(date, int, boolean, text),
  public.s_set_cells(jsonb), public.s_set_wishes(uuid, jsonb), public.s_requests(boolean),
  public.s_handle_request(uuid, boolean, text), public.s_drivers(), public.s_reset_pin(uuid),
  public.s_billing(int), public.s_log(uuid), public.s_settings(),
  public.a_delete_period(uuid), public.a_save_driver(jsonb), public.a_set_setting(text, jsonb),
  public.a_staff(), public.a_invite(text, text, text), public.a_remove_staff(text), public.a_approve_staff(text),
  public.s_threads(), public.s_thread(uuid), public.s_send_message(uuid, text), public.s_unread()
to authenticated;
