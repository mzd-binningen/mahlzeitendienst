-- Datenschutz: keine Kontaktangaben der Fahrerinnen und Fahrer mehr im Tool.
-- Überall erscheint nur der Vorname (Name im Plan). Der Nachname bleibt nur für die Abrechnung.

-- Telefonnummer in einer Notiz entfernen
update public.drivers set note = null where note ~ '[0-9]{3} ?[0-9]{3} ?[0-9]{2} ?[0-9]{2}';

-- Funktionen ohne Kontaktangaben neu anlegen (vor dem Löschen der Spalten)
create or replace function public.d_home(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_today date := public._today();
begin
  return jsonb_build_object(
    'me', (select jsonb_build_object('id', id, 'name', display_name) from public.drivers where id = v_id),
    'today', v_today,
    'settings', jsonb_build_object(
        'event_start', public._setting('event_start'),
        'event_end', public._setting('event_end'),
        'event_location', public._setting('event_location')),
    'next', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'date', e.date, 'plan', e.plan, 'note', dy.note,
                 'others', (select coalesce(jsonb_agg(d2.display_name order by d2.sort_order), '[]')
                              from public.entries e2 join public.drivers d2 on d2.id = e2.driver_id
                             where e2.date = e.date and e2.plan = '1' and e2.driver_id <> v_id))
               order by e.date)
          from public.entries e
          join public.days dy on dy.date = e.date
          join public.periods p on p.id = dy.period_id
         where e.driver_id = v_id and e.plan = '1' and e.date >= v_today
           and p.status = 'veroeffentlicht'), '[]'),
    'ersatz', coalesce((
        select jsonb_agg(e.date order by e.date)
          from public.entries e
          join public.days dy on dy.date = e.date
          join public.periods p on p.id = dy.period_id
         where e.driver_id = v_id and e.plan = 'E' and e.date >= v_today
           and p.status = 'veroeffentlicht'), '[]'),
    'open_periods', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'title', p.title, 'deadline', p.deadline,
                 'start_date', p.start_date, 'end_date', p.end_date,
                 'submitted_at', s.submitted_at) order by p.start_date)
          from public.periods p
          left join public.submissions s on s.period_id = p.id and s.driver_id = v_id
         where p.status = 'offen'), '[]'),
    'requests', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', r.id, 'date', r.date, 'kind', r.kind, 'reason', r.reason,
                 'message', r.message, 'status', r.status, 'answer', r.answer,
                 'created_at', r.created_at) order by r.created_at desc)
          from public.change_requests r
         where r.driver_id = v_id and (r.status = 'offen' or r.created_at > now() - interval '30 days')), '[]'),
    'year_count', (
        select count(*) from public.entries e
          join public.days dy on dy.date = e.date
          join public.periods p on p.id = dy.period_id
         where e.driver_id = v_id and e.plan = '1' and p.status = 'veroeffentlicht'
           and extract(year from e.date) = extract(year from v_today) and e.date <= v_today)
  );
end $$;

create or replace function public.s_requests(p_all boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'date', r.date, 'kind', r.kind, 'reason', r.reason, 'message', r.message,
      'status', r.status, 'answer', r.answer, 'handled_by', r.handled_by, 'handled_at', r.handled_at,
      'created_at', r.created_at, 'driver_id', r.driver_id, 'driver', d.display_name,
      'plan', (select plan from public.entries e where e.driver_id = r.driver_id and e.date = r.date),
      'ist', (select count(*) from public.entries e where e.date = r.date and e.plan = '1'),
      'required', dy.required,
      'ersatz', (select coalesce(jsonb_agg(jsonb_build_object('id', d2.id, 'name', d2.display_name, 'code', e2.plan, 'wish', e2.wish)
                                   order by (e2.plan = 'E') desc, d2.sort_order), '[]')
                   from public.entries e2 join public.drivers d2 on d2.id = e2.driver_id
                  where e2.date = r.date and d2.active and d2.id <> r.driver_id
                    and (e2.plan = 'E' or (e2.wish in ('kann','ersatz') and e2.plan is distinct from '1')))
    ) order by (r.status = 'offen') desc, r.date)
    from public.change_requests r
    join public.drivers d on d.id = r.driver_id
    join public.days dy on dy.date = r.date
    where p_all or r.status = 'offen' or r.handled_at > now() - interval '14 days'), '[]');
end $$;

create or replace function public.s_drivers() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'display_name', d.display_name,
      'last_name', case when s.role = 'admin' then d.last_name end,
      'note', d.note, 'active', d.active, 'billable', d.billable,
      'sort_order', d.sort_order, 'has_pin', d.pin_hash is not null,
      'locked', d.locked_until > now(),
      'last_login', (select max(last_seen) from public.driver_sessions x where x.driver_id = d.id))
      order by d.active desc, d.sort_order, d.display_name)
    from public.drivers d), '[]');
end $$;

create or replace function public.a_save_driver(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin(); v_id uuid := nullif(p->>'id','')::uuid;
begin
  if coalesce(trim(p->>'display_name'),'') = '' then raise exception 'Der Vorname fehlt.'; end if;
  if v_id is null then
    insert into public.drivers(display_name, first_name, last_name, note, active, billable, sort_order)
    values (trim(p->>'display_name'), trim(p->>'display_name'), nullif(trim(p->>'last_name'), ''), nullif(p->>'note', ''),
            coalesce((p->>'active')::boolean, true), coalesce((p->>'billable')::boolean, true),
            coalesce((p->>'sort_order')::int, (select coalesce(max(sort_order),0) + 10 from public.drivers)))
    returning id into v_id;
  else
    update public.drivers set display_name = trim(p->>'display_name'), last_name = nullif(trim(p->>'last_name'), ''),
      note = nullif(p->>'note', ''),
      active = coalesce((p->>'active')::boolean, active), billable = coalesce((p->>'billable')::boolean, billable),
      sort_order = coalesce((p->>'sort_order')::int, sort_order)
     where id = v_id;
    if not (coalesce((p->>'active')::boolean, true)) then
      delete from public.driver_sessions where driver_id = v_id;
    end if;
  end if;
  return v_id;
end $$;

-- Abrechnung: einzige Stelle mit Nachnamen
create or replace function public.s_billing(p_year int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return jsonb_build_object(
    'rate', public._setting('rate_per_trip'),
    'drivers', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.display_name,
               'full_name', trim(coalesce(d.first_name, d.display_name) || ' ' || coalesce(d.last_name, '')),
               'billable', d.billable, 'active', d.active) order by d.sort_order, d.display_name)
        from public.drivers d), '[]'),
    'counts', coalesce((
      select jsonb_agg(jsonb_build_object('d', x.driver_id, 'm', x.m, 'n', x.n))
        from (select e.driver_id, extract(month from e.date)::int m, count(*) n
                from public.entries e
               where e.plan = '1' and extract(year from e.date) = p_year
               group by 1, 2) x), '[]'),
    'published_until', (select max(end_date) from public.periods where status = 'veroeffentlicht')
  );
end $$;

create or replace function public.s_thread(p_driver uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  update public.messages set read_by_staff = now() where driver_id = p_driver and not from_staff and read_by_staff is null;
  return jsonb_build_object(
    'driver', (select jsonb_build_object('id', id, 'name', display_name, 'seen_at', seen_messages_at) from public.drivers where id = p_driver),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.from_staff, 'all', m.driver_id is null, 'author', m.author,
               'body', m.body, 'at', m.created_at) order by m.created_at)
        from (select * from public.messages where (driver_id = p_driver or driver_id is null)
               and created_at > now() - interval '180 days' order by created_at desc limit 200) m), '[]'));
end $$;

-- Kontaktangaben endgültig löschen
alter table public.drivers drop column if exists salutation;
alter table public.drivers drop column if exists street;
alter table public.drivers drop column if exists zip_city;
alter table public.drivers drop column if exists phone;
alter table public.drivers drop column if exists mobile;
alter table public.drivers drop column if exists email;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.d_names(), public.d_login(uuid, text), public.d_logout(text), public.d_change_pin(text, text, text),
  public.d_home(text), public.d_plans(text), public.d_form(text, uuid), public.d_save_form(text, uuid, jsonb),
  public.d_request(text, date, text, text, text), public.d_cancel_request(text, uuid),
  public.d_messages(text), public.d_send_message(text, text), public.d_home_extra(text), public.d_seen_changes(text),
  public.push_public_key(), public.d_push_subscribe(text, jsonb), public.d_push_unsubscribe(text, text)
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
  public.s_threads(), public.s_thread(uuid), public.s_send_message(uuid, text), public.s_unread(),
  public.s_push_subscribe(jsonb), public.s_push_unsubscribe(text)
to authenticated;
