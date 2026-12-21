-- 008: Tausch unter Fahrer:innen, Ferien eintragen, Erinnerung an die Umfrage

-- =====================================================================
-- 1) Tausch: Ein Einsatz wird angeboten, jemand übernimmt, das Büro bestätigt
-- =====================================================================
alter table public.change_requests drop constraint if exists change_requests_kind_check;
alter table public.change_requests add constraint change_requests_kind_check check (kind in ('abmelden','zusatz','tausch'));
alter table public.change_requests add column if not exists taker_id uuid references public.drivers(id) on delete set null;
alter table public.change_requests add column if not exists taken_at timestamptz;
alter table public.change_requests add column if not exists auto boolean not null default false;  -- automatisch aus Ferien

create or replace function public.d_offer_swap(p_token text, p_date date, p_message text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_status text; v_new uuid;
begin
  if p_date < public._today() then raise exception 'Dieses Datum liegt in der Vergangenheit.'; end if;
  select p.status into v_status from public.days dy join public.periods p on p.id = dy.period_id where dy.date = p_date;
  if v_status is distinct from 'veroeffentlicht' then raise exception 'Für dieses Datum gibt es noch keinen veröffentlichten Plan.'; end if;
  if not exists (select 1 from public.entries where driver_id = v_id and date = p_date and plan = '1') then
    raise exception 'An diesem Tag bist du nicht eingeteilt.';
  end if;
  if exists (select 1 from public.change_requests where driver_id = v_id and date = p_date and status = 'offen') then
    raise exception 'Für diesen Tag hast du schon eine offene Anfrage.';
  end if;
  insert into public.change_requests(driver_id, date, kind, message)
  values (v_id, p_date, 'tausch', nullif(left(p_message, 500), ''))
  returning id into v_new;
  return v_new;
end $$;

create or replace function public.d_take_swap(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); r public.change_requests;
begin
  select * into r from public.change_requests where id = p_id for update;
  if r.id is null or r.kind <> 'tausch' or r.status <> 'offen' then raise exception 'Dieses Angebot ist nicht mehr offen.'; end if;
  if r.driver_id = v_id then raise exception 'Das ist dein eigener Einsatz.'; end if;
  if r.taker_id is not null and r.taker_id <> v_id then raise exception 'Jemand anderes hat diesen Einsatz schon übernommen.'; end if;
  if r.date < public._today() then raise exception 'Dieses Datum liegt in der Vergangenheit.'; end if;
  if exists (select 1 from public.entries where driver_id = v_id and date = r.date and plan in ('1','K')) then
    raise exception 'An diesem Tag bist du schon eingeteilt.';
  end if;
  update public.change_requests set taker_id = v_id, taken_at = now() where id = p_id;
end $$;

create or replace function public.d_untake_swap(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  update public.change_requests set taker_id = null, taken_at = null
   where id = p_id and taker_id = v_id and status = 'offen';
end $$;

-- Bestätigen: Tausch übergibt den Einsatz; ohne Übernahme gilt er wie «kann nicht»
create or replace function public.s_handle_request(p_id uuid, p_accept boolean, p_answer text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); r public.change_requests; v_by text;
begin
  v_by := coalesce(s.name, s.email);
  select * into r from public.change_requests where id = p_id for update;
  if r.id is null or r.status <> 'offen' then raise exception 'Diese Anfrage ist nicht mehr offen.'; end if;
  if p_accept then
    if r.kind = 'tausch' and r.taker_id is not null then
      if exists (select 1 from public.entries where driver_id = r.taker_id and date = r.date and plan in ('1','K')) then
        raise exception 'Die übernehmende Person ist an diesem Tag schon eingeteilt.';
      end if;
      perform public._set_plan(r.driver_id, r.date, 'F', v_by);
      perform public._set_plan(r.taker_id, r.date, '1', v_by);
    else
      perform public._set_plan(r.driver_id, r.date,
        case when r.kind = 'zusatz' then '1' when r.reason = 'krank' then 'K' else 'F' end, v_by);
    end if;
  end if;
  update public.change_requests
     set status = case when p_accept then 'angenommen' else 'abgelehnt' end,
         answer = nullif(p_answer,''), handled_by = v_by, handled_at = now()
   where id = p_id;
end $$;

create or replace function public.s_requests(p_all boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'date', r.date, 'kind', r.kind, 'reason', r.reason, 'message', r.message,
      'status', r.status, 'answer', r.answer, 'handled_by', r.handled_by, 'handled_at', r.handled_at,
      'created_at', r.created_at, 'driver_id', r.driver_id, 'driver', d.display_name, 'auto', r.auto,
      'taker_id', r.taker_id, 'taker', (select display_name from public.drivers t where t.id = r.taker_id), 'taken_at', r.taken_at,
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

-- =====================================================================
-- 2) Ferien / längere Abwesenheiten
-- =====================================================================
create table if not exists public.absences (
  id         uuid primary key default gen_random_uuid(),
  driver_id  uuid not null references public.drivers(id) on delete cascade,
  start_date date not null,
  end_date   date not null,
  note       text,
  created_by text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date),
  check (end_date - start_date <= 180)
);
create index if not exists absences_driver_idx on public.absences(driver_id, end_date);
alter table public.absences enable row level security;
revoke all on public.absences from anon, authenticated;

-- Markiert Einträge, die durch Ferien entstanden sind (damit man sie beim Löschen zurücknehmen kann)
alter table public.entries add column if not exists src text;

-- Ferien auf alle vorhandenen Tage anwenden. Gibt die Anzahl Einsätze zurück, die zu Anfragen wurden.
create or replace function public._apply_absence(p_driver uuid, p_start date, p_end date, p_by text) returns int
language plpgsql security definer set search_path = public as $$
declare dy record; v_plan text; v_conf int := 0;
begin
  for dy in select d.date, d.closed, p.status from public.days d join public.periods p on p.id = d.period_id
             where d.date between greatest(p_start, public._today()) and p_end order by d.date loop
    if dy.closed then continue; end if;
    -- Wunsch: «Nein (Ferien)»
    insert into public.entries(driver_id, date, wish, wish_note, src, updated_at)
    values (p_driver, dy.date, 'nicht', 'Ferien', 'ferien', now())
    on conflict (driver_id, date) do update set wish = 'nicht', wish_note = 'Ferien', src = 'ferien', updated_at = now();
    select plan into v_plan from public.entries where driver_id = p_driver and date = dy.date;
    if dy.status = 'veroeffentlicht' and v_plan in ('1','K') then
      if v_plan = '1' and not exists (select 1 from public.change_requests
                                       where driver_id = p_driver and date = dy.date and status = 'offen') then
        insert into public.change_requests(driver_id, date, kind, reason, message, auto)
        values (p_driver, dy.date, 'abmelden', 'abwesend', 'Ferien (automatisch eingetragen)', true);
        v_conf := v_conf + 1;
      end if;
    elsif v_plan is distinct from 'F' and v_plan is distinct from 'K' then
      perform public._set_plan(p_driver, dy.date, 'F', p_by);
    end if;
  end loop;
  return v_conf;
end $$;

-- Ferien wieder entfernen: nur zukünftige Tage, die nicht in anderen Ferien liegen
create or replace function public._remove_absence(p_driver uuid, p_start date, p_end date, p_by text) returns void
language plpgsql security definer set search_path = public as $$
declare e record;
begin
  for e in select x.date, x.plan from public.entries x
            where x.driver_id = p_driver and x.src = 'ferien'
              and x.date between greatest(p_start, public._today()) and p_end
              and not exists (select 1 from public.absences a where a.driver_id = p_driver and x.date between a.start_date and a.end_date) loop
    if e.plan = 'F' then perform public._set_plan(p_driver, e.date, null, p_by); end if;
    update public.entries set wish = case when wish_note = 'Ferien' then null else wish end,
                              wish_note = case when wish_note = 'Ferien' then null else wish_note end, src = null
     where driver_id = p_driver and date = e.date;
  end loop;
  update public.change_requests set status = 'zurueckgezogen', handled_at = now()
   where driver_id = p_driver and auto and status = 'offen' and date between p_start and p_end
     and not exists (select 1 from public.absences a where a.driver_id = p_driver and change_requests.date between a.start_date and a.end_date);
end $$;

create or replace function public._add_absence(p_driver uuid, p_start date, p_end date, p_note text, p_by text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_conf int; v_name text;
begin
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Bitte ein gültiges Datum von – bis wählen.'; end if;
  if p_end < public._today() then raise exception 'Diese Abwesenheit liegt in der Vergangenheit.'; end if;
  if p_end - p_start > 180 then raise exception 'Bitte höchstens ein halbes Jahr auf einmal eintragen.'; end if;
  if p_start > public._today() + 550 then raise exception 'Bitte höchstens anderthalb Jahre im Voraus eintragen.'; end if;
  insert into public.absences(driver_id, start_date, end_date, note, created_by)
  values (p_driver, p_start, p_end, nullif(left(p_note, 200), ''), p_by) returning id into v_id;
  v_conf := public._apply_absence(p_driver, p_start, p_end, 'Ferien (' || p_by || ')');
  select display_name into v_name from public.drivers where id = p_driver;
  perform public._push('staff', 'Ferien: ' || v_name,
    to_char(p_start, 'FMDD.FMMM.') || ' – ' || to_char(p_end, 'FMDD.FMMM.YYYY')
      || case when v_conf = 1 then ' · 1 Einsatz braucht Ersatz' when v_conf > 1 then ' · ' || v_conf || ' Einsätze brauchen Ersatz' else '' end,
    '#/admin/anfragen', 'abs-' || v_id);
  return jsonb_build_object('id', v_id, 'conflicts', v_conf);
end $$;

create or replace function public._absence_list(p_driver uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'start_date', a.start_date, 'end_date', a.end_date,
           'note', a.note, 'created_by', a.created_by, 'created_at', a.created_at) order by a.start_date), '[]')
    from public.absences a where a.driver_id = p_driver and a.end_date >= public._today()
$$;

-- Fahrer:innen
create or replace function public.d_absences(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  return public._absence_list(v_id);
end $$;

create or replace function public.d_add_absence(p_token text, p_start date, p_end date, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_name text;
begin
  select display_name into v_name from public.drivers where id = v_id;
  return public._add_absence(v_id, p_start, p_end, p_note, v_name);
end $$;

create or replace function public.d_delete_absence(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); a public.absences; v_name text;
begin
  delete from public.absences where id = p_id and driver_id = v_id returning * into a;
  if a.id is null then raise exception 'Abwesenheit nicht gefunden.'; end if;
  select display_name into v_name from public.drivers where id = v_id;
  perform public._remove_absence(v_id, a.start_date, a.end_date, 'Ferien gelöscht (' || v_name || ')');
end $$;

-- Büro
create or replace function public.s_absences(p_driver uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  if p_driver is not null then return public._absence_list(p_driver); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'driver_id', a.driver_id, 'driver', d.display_name,
           'start_date', a.start_date, 'end_date', a.end_date, 'note', a.note) order by a.start_date)
    from public.absences a join public.drivers d on d.id = a.driver_id where a.end_date >= public._today()), '[]');
end $$;

create or replace function public.s_add_absence(p_driver uuid, p_start date, p_end date, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return public._add_absence(p_driver, p_start, p_end, p_note, coalesce(s.name, s.email));
end $$;

create or replace function public.s_delete_absence(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); a public.absences;
begin
  delete from public.absences where id = p_id returning * into a;
  if a.id is null then raise exception 'Abwesenheit nicht gefunden.'; end if;
  perform public._remove_absence(a.driver_id, a.start_date, a.end_date, coalesce(s.name, s.email));
end $$;

-- Neue Perioden: Tage in Ferien sind sofort als «Nein / F» eingetragen
create or replace function public._trg_days_absence() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.closed then return null; end if;
  insert into public.entries(driver_id, date, wish, wish_note, plan, src, updated_at)
  select distinct a.driver_id, new.date, 'nicht', 'Ferien', 'F', 'ferien', now()
    from public.absences a where new.date between a.start_date and a.end_date
  on conflict (driver_id, date) do update set wish = 'nicht', wish_note = 'Ferien', plan = coalesce(entries.plan, 'F'), src = 'ferien';
  return null;
end $$;
drop trigger if exists days_absence on public.days;
create trigger days_absence after insert on public.days for each row execute function public._trg_days_absence();

-- Umfrage: Ferientage sind gesperrt
create or replace function public.d_form(p_token text, p_period uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); p public.periods;
begin
  select * into p from public.periods where id = p_period;
  if p.id is null or p.status not in ('offen','planung','veroeffentlicht') then
    raise exception 'Diese Umfrage ist nicht offen.';
  end if;
  return jsonb_build_object(
    'period', jsonb_build_object('id', p.id, 'title', p.title, 'status', p.status, 'deadline', p.deadline,
                                 'start_date', p.start_date, 'end_date', p.end_date, 'note', p.note),
    'submitted_at', (select submitted_at from public.submissions where driver_id = v_id and period_id = p.id),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('date', dy.date, 'closed', dy.closed, 'note', dy.note,
                                          'wish', e.wish, 'wish_note', e.wish_note,
                                          'ferien', exists (select 1 from public.absences a where a.driver_id = v_id and dy.date between a.start_date and a.end_date))
                       order by dy.date)
        from public.days dy
        left join public.entries e on e.date = dy.date and e.driver_id = v_id
       where dy.period_id = p.id), '[]')
  );
end $$;

create or replace function public.d_save_form(p_token text, p_period uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_status text; it jsonb; v_n int := 0; v_date date;
begin
  select status into v_status from public.periods where id = p_period;
  if v_status is distinct from 'offen' then
    raise exception 'Die Umfrage ist bereits geschlossen. Änderungen bitte direkt bei Tim melden.';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    v_date := (it->>'date')::date;
    if not exists (select 1 from public.days where date = v_date and period_id = p_period and not closed) then continue; end if;
    if exists (select 1 from public.absences a where a.driver_id = v_id and v_date between a.start_date and a.end_date) then continue; end if;
    insert into public.entries(driver_id, date, wish, wish_note, updated_at)
    values (v_id, v_date, nullif(it->>'wish',''), nullif(left(it->>'note', 200),''), now())
    on conflict (driver_id, date) do update
      set wish = excluded.wish, wish_note = excluded.wish_note, updated_at = now();
    v_n := v_n + 1;
  end loop;
  insert into public.submissions(driver_id, period_id, submitted_at, by_staff)
  values (v_id, p_period, now(), false)
  on conflict (driver_id, period_id) do update set submitted_at = now(), by_staff = false;
  return jsonb_build_object('saved', v_n);
end $$;

-- =====================================================================
-- Startseite der Fahrer:innen: Tauschangebote, Ferien
-- =====================================================================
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
         and not exists (select 1 from public.entries e where e.driver_id = v_id and e.date = dy.date and e.plan in ('1', 'K'))
         and not exists (select 1 from public.absences a where a.driver_id = v_id and dy.date between a.start_date and a.end_date)), '[]'),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object('date', l.date, 'old', l.old_plan, 'new', l.new_plan, 'at', l.changed_at,
               'by', l.changed_by, 'unseen', v_seen_c is null or l.changed_at > v_seen_c) order by l.changed_at desc)
        from (select distinct on (date) * from public.plan_log
               where driver_id = v_id and changed_at > now() - interval '30 days' and date >= v_today - 1
               order by date, changed_at desc) l
       where l.old_plan is distinct from l.new_plan), '[]'),
    'unread', (select count(*) from public.messages m
                where m.from_staff and (m.driver_id = v_id or m.driver_id is null)
                  and (v_seen_m is null or m.created_at > v_seen_m)),
    -- Einsätze anderer, die abgegeben werden
    'swaps', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'date', r.date, 'from', d.display_name, 'message', r.message,
               'mine', r.taker_id = v_id) order by r.date)
        from public.change_requests r join public.drivers d on d.id = r.driver_id
       where r.kind = 'tausch' and r.status = 'offen' and r.date >= v_today and r.driver_id <> v_id
         and (r.taker_id is null or r.taker_id = v_id)
         and not exists (select 1 from public.entries e where e.driver_id = v_id and e.date = r.date and e.plan in ('1','K'))
         and not exists (select 1 from public.absences a where a.driver_id = v_id and r.date between a.start_date and a.end_date)), '[]'),
    -- Wer übernimmt meine angebotenen Einsätze?
    'takers', coalesce((
      select jsonb_object_agg(r.id, t.display_name)
        from public.change_requests r join public.drivers t on t.id = r.taker_id
       where r.driver_id = v_id and r.kind = 'tausch' and r.created_at > now() - interval '60 days'), '{}'),
    'absences', public._absence_list(v_id)
  );
end $$;

-- =====================================================================
-- 3) Erinnerung an die Umfrage
-- =====================================================================
create table if not exists public.survey_reminders (
  period_id uuid not null references public.periods(id) on delete cascade,
  driver_id uuid not null references public.drivers(id) on delete cascade,
  sent_at   timestamptz not null default now(),
  primary key (period_id, driver_id)
);
alter table public.survey_reminders enable row level security;
revoke all on public.survey_reminders from anon, authenticated;

create or replace function public._remind_period(p_period uuid, p_force boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.periods; d record; v_sent int := 0; v_missing int := 0; v_push int := 0; v_left int;
begin
  select * into p from public.periods where id = p_period;
  if p.id is null or p.status <> 'offen' then return jsonb_build_object('missing', 0, 'sent', 0, 'with_push', 0); end if;
  v_left := p.deadline - public._today();
  for d in select dr.id from public.drivers dr
            where dr.active
              and not exists (select 1 from public.submissions s where s.driver_id = dr.id and s.period_id = p.id) loop
    v_missing := v_missing + 1;
    if exists (select 1 from public.push_subscriptions s where s.driver_id = d.id) then v_push := v_push + 1; end if;
    if not p_force and exists (select 1 from public.survey_reminders r where r.period_id = p.id and r.driver_id = d.id) then continue; end if;
    perform public._push(d.id::text, 'Erinnerung: ' || p.title,
      'Bitte trag noch ein, wann du fahren kannst' || case
        when p.deadline is null then '.'
        when v_left <= 0 then ' – heute ist der letzte Tag.'
        when v_left = 1 then ' – bis morgen, ' || to_char(p.deadline, 'FMDD.FMMM.') || '.'
        else ' – bis ' || to_char(p.deadline, 'FMDD.FMMM.') || ' (noch ' || v_left || ' Tage).' end,
      '#/umfrage/' || p.id, 'remind-' || p.id);
    insert into public.survey_reminders(period_id, driver_id) values (p.id, d.id)
    on conflict (period_id, driver_id) do update set sent_at = now();
    v_sent := v_sent + 1;
  end loop;
  return jsonb_build_object('missing', v_missing, 'sent', v_sent, 'with_push', v_push);
end $$;

-- Täglich: 3 Tage vor Eintragungsschluss an alle, die noch nichts eingetragen haben
create or replace function public._remind_survey() returns int
language plpgsql security definer set search_path = public as $$
declare p record; v_n int := 0;
begin
  for p in select id from public.periods
            where status = 'offen' and deadline is not null and deadline - public._today() between 0 and 3 loop
    v_n := v_n + coalesce((public._remind_period(p.id, false)->>'sent')::int, 0);
  end loop;
  return v_n;
end $$;

-- Von Hand aus dem Büro
create or replace function public.s_remind(p_period uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return public._remind_period(p_period, true);
end $$;

create or replace function public.s_missing(p_period uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', dr.id, 'name', dr.display_name,
           'push', exists (select 1 from public.push_subscriptions x where x.driver_id = dr.id),
           'reminded_at', (select sent_at from public.survey_reminders r where r.period_id = p_period and r.driver_id = dr.id))
           order by dr.sort_order)
    from public.drivers dr
   where dr.active and not exists (select 1 from public.submissions s2 where s2.driver_id = dr.id and s2.period_id = p_period)), '[]');
end $$;

-- Zeitplan (pg_cron): täglich 07:00 UTC = 08:00 Uhr Schweizer Winterzeit
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('mzd-umfrage-erinnerung', '0 7 * * *', 'select public._remind_survey()');
exception when others then
  raise notice 'pg_cron nicht verfügbar – Erinnerungen nur von Hand: %', sqlerrm;
end $$;

-- =====================================================================
-- Push-Benachrichtigungen für Tausch und Ferien
-- =====================================================================
create or replace function public._trg_push_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text; v_taker text; x record;
begin
  select display_name into v_name from public.drivers where id = new.driver_id;
  select display_name into v_taker from public.drivers where id = new.taker_id;
  if tg_op = 'INSERT' then
    if new.auto then return null; end if;   -- Ferien: es gibt eine zusammenfassende Meldung
    if new.kind = 'tausch' then
      perform public._push('staff', 'Einsatz abzugeben: ' || v_name,
        public._wd(new.date) || coalesce(' – «' || new.message || '»', ''), '#/admin/anfragen', 'req');
      for x in select distinct s.driver_id from public.push_subscriptions s join public.drivers d on d.id = s.driver_id
                where d.active and s.driver_id <> new.driver_id
                  and not exists (select 1 from public.entries e where e.driver_id = s.driver_id and e.date = new.date and e.plan in ('1','K'))
                  and not exists (select 1 from public.absences a where a.driver_id = s.driver_id and new.date between a.start_date and a.end_date) loop
        perform public._push(x.driver_id::text, 'Kannst du übernehmen?',
          v_name || ' gibt den Einsatz am ' || public._wd(new.date) || ' ab.', '#/home', 'swap-' || new.id);
      end loop;
    else
      perform public._push('staff', 'Neue Anfrage von ' || v_name,
        public._wd(new.date) || ': ' || case when new.kind = 'abmelden' then 'kann nicht fahren' || coalesce(' (' || new.reason || ')', '') else 'kann zusätzlich fahren' end
          || coalesce(' – «' || new.message || '»', ''), '#/admin/anfragen', 'req');
    end if;
  elsif new.kind = 'tausch' and new.status = 'offen' and new.taker_id is distinct from old.taker_id then
    if new.taker_id is not null then
      perform public._push('staff', 'Tausch bestätigen', public._wd(new.date) || ': ' || v_taker || ' übernimmt von ' || v_name || '.', '#/admin/anfragen', 'req');
      perform public._push(new.driver_id::text, v_taker || ' übernimmt', 'Dein Einsatz am ' || public._wd(new.date) || ' – sobald das Büro bestätigt, bist du frei.', '#/home', 'req-' || new.id);
    else
      perform public._push(new.driver_id::text, 'Übernahme zurückgezogen', 'Für deinen Einsatz am ' || public._wd(new.date) || ' suchen wir weiter.', '#/home', 'req-' || new.id);
    end if;
  elsif new.status is distinct from old.status and old.status = 'offen' then
    if new.status in ('angenommen', 'abgelehnt') then
      perform public._push(new.driver_id::text,
        case when new.status = 'angenommen' then 'Anfrage bestätigt' else 'Anfrage abgelehnt' end,
        public._wd(new.date) || ': ' || case
          when new.status = 'angenommen' and new.kind = 'tausch' and new.taker_id is not null then v_taker || ' übernimmt deinen Einsatz. Danke!'
          when new.status = 'angenommen' and new.kind in ('abmelden','tausch') then 'Du bist abgemeldet.'
          when new.status = 'angenommen' then 'Du bist eingeteilt. Danke!'
          else 'Leider nicht möglich.' end || coalesce(' ' || new.answer, ''),
        '#/home', 'req-' || new.id);
    end if;
    if new.kind = 'tausch' and new.taker_id is not null then
      perform public._push(new.taker_id::text,
        case when new.status = 'angenommen' then 'Tausch bestätigt' else 'Tausch nicht zustande gekommen' end,
        public._wd(new.date) || ': ' || case when new.status = 'angenommen' then 'Du fährst für ' || v_name || '. Danke!'
          when new.status = 'zurueckgezogen' then v_name || ' fährt doch selbst.' else 'Du bist nicht eingeteilt.' end,
        '#/home', 'req-' || new.id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists push_request on public.change_requests;
create trigger push_request after insert or update of status, taker_id on public.change_requests for each row execute function public._trg_push_request();

create or replace function public._trg_push_plan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Änderungen durch eine Anfrage oder durch eigene Ferien werden schon dort gemeldet
  if exists (select 1 from public.change_requests r where (r.driver_id = new.driver_id or r.taker_id = new.driver_id) and r.date = new.date
              and (r.status = 'offen' or r.handled_at > now() - interval '10 seconds')) then return null; end if;
  if new.changed_by like 'Ferien%' then return null; end if;
  if new.date < public._today() then return null; end if;
  perform public._push(new.driver_id::text, 'Änderung an deinem Einsatzplan',
    public._wd(new.date) || ': ' || case
      when new.new_plan = '1' then 'Du bist neu eingeteilt.'
      when new.old_plan = '1' then 'Dein Einsatz wurde gestrichen.'
      when new.new_plan = 'E' then 'Du bist als Ersatz eingeteilt.'
      else 'Dein Eintrag wurde geändert.' end,
    '#/home', 'plan-' || new.date);
  return null;
end $$;

-- d_home: Anfragen mit Art «tausch»
-- (requests werden schon geliefert; die Namen der Übernehmenden kommen aus d_home_extra.takers)

-- =====================================================================
-- Rechte
-- =====================================================================
revoke execute on function public._apply_absence(uuid, date, date, text), public._remove_absence(uuid, date, date, text),
  public._add_absence(uuid, date, date, text, text), public._absence_list(uuid), public._trg_days_absence(),
  public._remind_period(uuid, boolean), public._remind_survey() from public, anon, authenticated;
grant execute on function public.d_offer_swap(text, date, text), public.d_take_swap(text, uuid), public.d_untake_swap(text, uuid),
  public.d_absences(text), public.d_add_absence(text, date, date, text), public.d_delete_absence(text, uuid),
  public.d_form(text, uuid), public.d_save_form(text, uuid, jsonb), public.d_home_extra(text) to anon, authenticated;
revoke execute on function public.s_handle_request(uuid, boolean, text), public.s_requests(boolean), public.s_absences(uuid),
  public.s_add_absence(uuid, date, date, text), public.s_delete_absence(uuid), public.s_remind(uuid), public.s_missing(uuid) from public, anon;
grant execute on function public.s_handle_request(uuid, boolean, text), public.s_requests(boolean), public.s_absences(uuid),
  public.s_add_absence(uuid, date, date, text), public.s_delete_absence(uuid), public.s_remind(uuid), public.s_missing(uuid) to authenticated;
