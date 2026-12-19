-- =====================================================================
-- MZD Einsatzplaner – Mahlzeitendienst Binningen
-- Schema, Sicherheitsregeln und alle Funktionen (RPC)
--
-- Grundsatz: Kein Browser liest Tabellen direkt. Alle Tabellen haben
-- Row Level Security ohne Freigaben. Zugriff nur über die Funktionen
-- unten, die selbst prüfen, wer fragt:
--   d_*  Fahrerinnen und Fahrer (Anmeldung mit Name + PIN, Sitzungs-Token)
--   s_*  Zentrale Dienste und Admin (Supabase-Login mit E-Mail)
--   a_*  nur Admin
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Tabellen
-- ---------------------------------------------------------------------
create table if not exists public.drivers (
  id              uuid primary key default gen_random_uuid(),
  display_name    text not null,               -- Name im Plan, z. B. «Markus 1»
  salutation      text,
  first_name      text,
  last_name       text,
  street          text,
  zip_city        text,
  phone           text,
  mobile          text,
  email           text,
  note            text,
  active          boolean not null default true,
  billable        boolean not null default true, -- Tim & Pascale: false
  sort_order      int not null default 100,
  pin_hash        text,
  failed_attempts int not null default 0,
  locked_until    timestamptz,
  created_at      timestamptz not null default now()
);

create table if not exists public.driver_sessions (
  token_hash  text primary key,
  driver_id   uuid not null references public.drivers(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  last_seen   timestamptz not null default now()
);

create table if not exists public.staff (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  name       text,
  role       text not null check (role in ('admin','zentrale')),
  approved   boolean not null default false,  -- Admin bestätigt nach der Registrierung
  created_at timestamptz not null default now()
);

create table if not exists public.staff_invites (
  email      text primary key,
  name       text,
  role       text not null check (role in ('admin','zentrale')),
  created_at timestamptz not null default now()
);

create table if not exists public.settings (
  key   text primary key,
  value jsonb not null
);

-- Planungsperiode, normalerweise 2 Monate.
-- entwurf  -> nur Admins sehen sie
-- offen    -> Fahrer tragen ihre Verfügbarkeit ein
-- planung  -> Eintragen geschlossen, der Plan wird zusammengestellt
-- veroeffentlicht -> alle Fahrer sehen den Plan
create table if not exists public.periods (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  start_date   date not null,
  end_date     date not null,
  status       text not null default 'entwurf'
               check (status in ('entwurf','offen','planung','veroeffentlicht')),
  deadline     date,
  note         text,
  version      int not null default 0,
  published_at timestamptz,
  changed_at   timestamptz,
  created_at   timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.days (
  date      date primary key,
  period_id uuid not null references public.periods(id) on delete cascade,
  required  int not null default 4 check (required between 0 and 12),
  closed    boolean not null default false,  -- Wochenende/Feiertag: kein Dienst
  note      text
);
create index if not exists days_period_idx on public.days(period_id);

-- Eine Zelle im Plan: Wunsch der Fahrerin + definitive Einteilung
-- wish: kann | ersatz | nicht
-- plan: 1 (Einsatz), E (Ersatz), F (abwesend), K (krank), S, WK, P, B, H
create table if not exists public.entries (
  driver_id  uuid not null references public.drivers(id) on delete cascade,
  date       date not null references public.days(date) on delete cascade,
  wish       text check (wish in ('kann','ersatz','nicht')),
  wish_note  text,
  plan       text check (plan in ('1','E','F','K','S','WK','P','B','H')),
  updated_at timestamptz not null default now(),
  primary key (driver_id, date)
);
create index if not exists entries_date_idx on public.entries(date);

create table if not exists public.submissions (
  driver_id    uuid not null references public.drivers(id) on delete cascade,
  period_id    uuid not null references public.periods(id) on delete cascade,
  submitted_at timestamptz not null default now(),
  by_staff     boolean not null default false,
  primary key (driver_id, period_id)
);

create table if not exists public.change_requests (
  id          uuid primary key default gen_random_uuid(),
  driver_id   uuid not null references public.drivers(id) on delete cascade,
  date        date not null references public.days(date) on delete cascade,
  kind        text not null check (kind in ('abmelden','zusatz')),
  reason      text check (reason in ('abwesend','krank','anderes')),
  message     text,
  status      text not null default 'offen' check (status in ('offen','angenommen','abgelehnt','zurueckgezogen')),
  answer      text,
  handled_by  text,
  handled_at  timestamptz,
  created_at  timestamptz not null default now()
);

create table if not exists public.plan_log (
  id         bigint generated always as identity primary key,
  date       date not null,
  driver_id  uuid not null references public.drivers(id) on delete cascade,
  old_plan   text,
  new_plan   text,
  changed_by text,
  changed_at timestamptz not null default now()
);
create index if not exists plan_log_date_idx on public.plan_log(date);

-- Alles sperren: kein direkter Tabellenzugriff aus dem Browser
alter table public.drivers         enable row level security;
alter table public.driver_sessions enable row level security;
alter table public.staff           enable row level security;
alter table public.staff_invites   enable row level security;
alter table public.settings        enable row level security;
alter table public.periods         enable row level security;
alter table public.days            enable row level security;
alter table public.entries         enable row level security;
alter table public.submissions     enable row level security;
alter table public.change_requests enable row level security;
alter table public.plan_log        enable row level security;
revoke all on all tables in schema public from anon, authenticated;

insert into public.settings(key, value) values
  ('default_required', '4'),
  ('rate_per_trip', '10'),
  ('event_start', '"11:00"'),
  ('event_end', '"13:00"'),
  ('event_location', '"Mahlzeitendienst, APH Schlossacker Binningen"')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Hilfsfunktionen (intern)
-- ---------------------------------------------------------------------
create or replace function public._today() returns date
language sql stable as $$ select (now() at time zone 'Europe/Zurich')::date $$;

create or replace function public._setting(p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from public.settings where key = p_key
$$;

create or replace function public._staff() returns public.staff
language plpgsql stable security definer set search_path = public as $$
declare s public.staff;
begin
  select * into s from public.staff where user_id = auth.uid() and approved;
  if s.user_id is null then
    raise exception 'Kein Zugriff. Bitte als Zentrale Dienste oder Admin anmelden.' using errcode = '42501';
  end if;
  return s;
end $$;

create or replace function public._admin() returns public.staff
language plpgsql stable security definer set search_path = public as $$
declare s public.staff;
begin
  s := public._staff();
  if s.role <> 'admin' then
    raise exception 'Diese Funktion ist nur für Admins.' using errcode = '42501';
  end if;
  return s;
end $$;

create or replace function public._driver(p_token text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  update public.driver_sessions
     set last_seen = now()
   where token_hash = encode(digest(coalesce(p_token,''), 'sha256'), 'hex')
     and expires_at > now()
  returning driver_id into v_id;
  if v_id is null or not exists (select 1 from public.drivers where id = v_id and active) then
    raise exception 'Bitte neu anmelden.' using errcode = '28000';
  end if;
  return v_id;
end $$;

create or replace function public._set_plan(p_driver uuid, p_date date, p_plan text, p_by text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old text; v_period uuid; v_status text;
begin
  select d.period_id, p.status into v_period, v_status
    from public.days d join public.periods p on p.id = d.period_id
   where d.date = p_date;
  if v_period is null then raise exception 'Für dieses Datum gibt es keinen Plan.'; end if;

  select plan into v_old from public.entries where driver_id = p_driver and date = p_date;
  if v_old is not distinct from p_plan then return; end if;

  insert into public.entries(driver_id, date, plan, updated_at)
  values (p_driver, p_date, p_plan, now())
  on conflict (driver_id, date) do update set plan = excluded.plan, updated_at = now();

  if v_status = 'veroeffentlicht' then
    insert into public.plan_log(date, driver_id, old_plan, new_plan, changed_by)
    values (p_date, p_driver, v_old, p_plan, p_by);
    update public.periods set changed_at = now() where id = v_period;
  end if;
end $$;

-- Feiertage im Kanton Basel-Landschaft, an denen kein Mahlzeitendienst fährt
create or replace function public._holiday(p_date date) returns text
language plpgsql immutable as $$
declare y int := extract(year from p_date); a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int; mo int; dy int; easter date;
begin
  -- Ostersonntag (Gauss/Meeus)
  a := y % 19; b := y / 100; c := y % 100; d := b / 4; e := b % 4;
  f := (b + 8) / 25; g := (b - f + 1) / 3; h := (19*a + b - d - g + 15) % 30;
  i := c / 4; k := c % 4; l := (32 + 2*e + 2*i - h - k) % 7; m := (a + 11*h + 22*l) / 451;
  mo := (h + l - 7*m + 114) / 31; dy := ((h + l - 7*m + 114) % 31) + 1;
  easter := make_date(y, mo, dy);
  return case
    when to_char(p_date,'MM-DD') = '01-01' then 'Neujahr'
    when p_date = easter - 2  then 'Karfreitag'
    when p_date = easter + 1  then 'Ostermontag'
    when to_char(p_date,'MM-DD') = '05-01' then 'Tag der Arbeit'
    when p_date = easter + 39 then 'Auffahrt'
    when p_date = easter + 40 then 'Brücke'
    when p_date = easter + 50 then 'Pfingstmontag'
    when to_char(p_date,'MM-DD') = '08-01' then 'Bundesfeier'
    when to_char(p_date,'MM-DD') = '12-25' then 'Weihnachten'
    when to_char(p_date,'MM-DD') = '12-26' then 'Stephanstag'
    else null end;
end $$;

-- ---------------------------------------------------------------------
-- Öffentlich: Namensliste für die Anmeldung
-- ---------------------------------------------------------------------
create or replace function public.d_names()
returns table(id uuid, display_name text, has_pin boolean)
language sql stable security definer set search_path = public as $$
  select id, display_name, pin_hash is not null
    from public.drivers where active order by sort_order, display_name
$$;

create or replace function public.d_login(p_driver uuid, p_pin text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare d public.drivers; v_token text;
begin
  select * into d from public.drivers where id = p_driver and active;
  if d.id is null then raise exception 'Unbekannte Person.'; end if;
  if d.locked_until is not null and d.locked_until > now() then
    raise exception 'Zu viele Versuche. Bitte in % Minuten nochmals probieren.',
      ceil(extract(epoch from (d.locked_until - now())) / 60)::int;
  end if;
  if d.pin_hash is null then
    raise exception 'Für dich ist noch kein PIN gesetzt. Bitte bei Tim melden.';
  end if;
  if crypt(coalesce(p_pin,''), d.pin_hash) <> d.pin_hash then
    update public.drivers
       set failed_attempts = failed_attempts + 1,
           locked_until = case when failed_attempts + 1 >= 5 then now() + interval '10 minutes' else null end
     where id = d.id;
    raise exception 'PIN stimmt nicht.';
  end if;
  update public.drivers set failed_attempts = 0, locked_until = null where id = d.id;
  delete from public.driver_sessions where expires_at < now();
  v_token := encode(gen_random_bytes(24), 'hex');
  insert into public.driver_sessions(token_hash, driver_id, expires_at)
  values (encode(digest(v_token, 'sha256'), 'hex'), d.id, now() + interval '180 days');
  return jsonb_build_object('token', v_token, 'id', d.id, 'name', d.display_name);
end $$;

create or replace function public.d_logout(p_token text) returns void
language sql security definer set search_path = public, extensions as $$
  delete from public.driver_sessions where token_hash = encode(digest(coalesce(p_token,''), 'sha256'), 'hex')
$$;

create or replace function public.d_change_pin(p_token text, p_old text, p_new text) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid := public._driver(p_token); v_hash text;
begin
  select pin_hash into v_hash from public.drivers where id = v_id;
  if crypt(coalesce(p_old,''), v_hash) <> v_hash then raise exception 'Der bisherige PIN stimmt nicht.'; end if;
  if p_new !~ '^[0-9]{4}$' then raise exception 'Der neue PIN muss aus genau 4 Ziffern bestehen.'; end if;
  update public.drivers set pin_hash = crypt(p_new, gen_salt('bf')) where id = v_id;
end $$;

-- Startseite der Fahrerin: nächste Einsätze, offene Umfragen, Anfragen
create or replace function public.d_home(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_today date := public._today();
begin
  return jsonb_build_object(
    'me', (select jsonb_build_object('id', id, 'name', display_name, 'first_name', first_name)
             from public.drivers where id = v_id),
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

-- Alle veröffentlichten Pläne (Übersicht über alle Fahrer)
create or replace function public.d_plans(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  return jsonb_build_object(
    'me', v_id,
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id, 'title', p.title, 'start_date', p.start_date, 'end_date', p.end_date,
               'version', p.version, 'changed_at', coalesce(p.changed_at, p.published_at))
             order by p.start_date)
        from public.periods p where p.status = 'veroeffentlicht'), '[]'),
    'drivers', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.display_name) order by d.sort_order, d.display_name)
        from public.drivers d
       where d.active or exists (select 1 from public.entries e where e.driver_id = d.id and e.plan is not null)), '[]'),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('date', dy.date, 'period_id', dy.period_id, 'required', dy.required,
                                          'closed', dy.closed, 'note', dy.note) order by dy.date)
        from public.days dy join public.periods p on p.id = dy.period_id
       where p.status = 'veroeffentlicht'), '[]'),
    'cells', coalesce((
      select jsonb_agg(jsonb_build_array(e.date, e.driver_id, e.plan))
        from public.entries e
        join public.days dy on dy.date = e.date
        join public.periods p on p.id = dy.period_id
       where p.status = 'veroeffentlicht' and e.plan is not null), '[]'),
    'changed', coalesce((
      select jsonb_agg(distinct jsonb_build_array(l.date, l.driver_id))
        from public.plan_log l
       where l.changed_at > now() - interval '10 days' and l.date >= public._today()), '[]')
  );
end $$;

-- Umfrage: Tage und eigene Wünsche einer offenen Periode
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
                                          'wish', e.wish, 'wish_note', e.wish_note) order by dy.date)
        from public.days dy
        left join public.entries e on e.date = dy.date and e.driver_id = v_id
       where dy.period_id = p.id), '[]')
  );
end $$;

-- Umfrage speichern. p_items: [{date, wish, note}]
create or replace function public.d_save_form(p_token text, p_period uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_status text; it jsonb; v_n int := 0;
begin
  select status into v_status from public.periods where id = p_period;
  if v_status is distinct from 'offen' then
    raise exception 'Die Umfrage ist bereits geschlossen. Änderungen bitte direkt bei Tim melden.';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]')) loop
    if not exists (select 1 from public.days where date = (it->>'date')::date and period_id = p_period and not closed) then
      continue;
    end if;
    insert into public.entries(driver_id, date, wish, wish_note, updated_at)
    values (v_id, (it->>'date')::date, nullif(it->>'wish',''), nullif(left(it->>'note', 200),''), now())
    on conflict (driver_id, date) do update
      set wish = excluded.wish, wish_note = excluded.wish_note, updated_at = now();
    v_n := v_n + 1;
  end loop;
  insert into public.submissions(driver_id, period_id, submitted_at, by_staff)
  values (v_id, p_period, now(), false)
  on conflict (driver_id, period_id) do update set submitted_at = now(), by_staff = false;
  return jsonb_build_object('saved', v_n);
end $$;

-- Änderungsanfrage: abmelden (kann nicht) oder zusatz (kann zusätzlich fahren)
create or replace function public.d_request(p_token text, p_date date, p_kind text, p_reason text, p_message text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token); v_plan text; v_status text; v_closed boolean; v_new uuid;
begin
  if p_date < public._today() then raise exception 'Dieses Datum liegt in der Vergangenheit.'; end if;
  select p.status, dy.closed into v_status, v_closed
    from public.days dy join public.periods p on p.id = dy.period_id where dy.date = p_date;
  if v_status is distinct from 'veroeffentlicht' then raise exception 'Für dieses Datum gibt es noch keinen veröffentlichten Plan.'; end if;
  if v_closed then raise exception 'An diesem Tag fährt der Mahlzeitendienst nicht.'; end if;
  select plan into v_plan from public.entries where driver_id = v_id and date = p_date;
  if p_kind = 'abmelden' and v_plan is distinct from '1' then
    raise exception 'An diesem Tag bist du nicht eingeteilt.';
  elsif p_kind = 'zusatz' and v_plan = '1' then
    raise exception 'An diesem Tag bist du schon eingeteilt.';
  elsif p_kind not in ('abmelden','zusatz') then
    raise exception 'Unbekannte Anfrage.';
  end if;
  if exists (select 1 from public.change_requests where driver_id = v_id and date = p_date and status = 'offen') then
    raise exception 'Für diesen Tag hast du schon eine offene Anfrage.';
  end if;
  insert into public.change_requests(driver_id, date, kind, reason, message)
  values (v_id, p_date, p_kind, case when p_kind = 'abmelden' then coalesce(p_reason,'abwesend') end, nullif(left(p_message, 500), ''))
  returning id into v_new;
  return v_new;
end $$;

create or replace function public.d_cancel_request(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  update public.change_requests set status = 'zurueckgezogen', handled_at = now()
   where id = p_id and driver_id = v_id and status = 'offen';
end $$;

-- ---------------------------------------------------------------------
-- Zentrale Dienste & Admin
-- ---------------------------------------------------------------------
create or replace function public.s_me() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff;
begin
  select * into s from public.staff where user_id = auth.uid();
  if s.user_id is null then return null; end if;
  return jsonb_build_object('email', s.email, 'name', s.name, 'role', s.role, 'approved', s.approved);
end $$;

create or replace function public.s_overview() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); v_today date := public._today();
  v_active int := (select count(*) from public.drivers where active);
begin
  return jsonb_build_object(
    'today', v_today,
    'active_drivers', v_active,
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'status', p.status, 'start_date', p.start_date,
        'end_date', p.end_date, 'deadline', p.deadline, 'version', p.version,
        'changed_at', coalesce(p.changed_at, p.published_at),
        'submitted', (select count(*) from public.submissions su join public.drivers d on d.id = su.driver_id
                       where su.period_id = p.id and d.active),
        'missing', (select count(*) from public.days dy
                     where dy.period_id = p.id and not dy.closed
                       and (p.status <> 'veroeffentlicht' or dy.date >= v_today)
                       and dy.required > (select count(*) from public.entries e where e.date = dy.date and e.plan = '1')))
        order by p.start_date desc)
      from public.periods p), '[]'),
    'open_requests', (select count(*) from public.change_requests where status = 'offen'),
    'gaps', coalesce((
      select jsonb_agg(jsonb_build_object('date', dy.date, 'required', dy.required,
               'ist', (select count(*) from public.entries e where e.date = dy.date and e.plan = '1')) order by dy.date)
        from public.days dy join public.periods p on p.id = dy.period_id
       where p.status = 'veroeffentlicht' and not dy.closed
         and dy.date between v_today and v_today + 21
         and dy.required > (select count(*) from public.entries e where e.date = dy.date and e.plan = '1')), '[]')
  );
end $$;

create or replace function public.s_period(p_period uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); p public.periods;
begin
  select * into p from public.periods where id = p_period;
  if p.id is null then raise exception 'Periode nicht gefunden.'; end if;
  return jsonb_build_object(
    'period', to_jsonb(p),
    'drivers', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.display_name, 'active', d.active,
               'billable', d.billable,
               'submitted_at', su.submitted_at, 'by_staff', su.by_staff) order by d.sort_order, d.display_name)
        from public.drivers d
        left join public.submissions su on su.driver_id = d.id and su.period_id = p.id
       where d.active or exists (select 1 from public.entries e join public.days dy on dy.date = e.date
                                  where e.driver_id = d.id and dy.period_id = p.id)), '[]'),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('date', dy.date, 'required', dy.required, 'closed', dy.closed, 'note', dy.note) order by dy.date)
        from public.days dy where dy.period_id = p.id), '[]'),
    'cells', coalesce((
      select jsonb_agg(jsonb_build_object('d', e.driver_id, 't', e.date, 'w', e.wish, 'n', e.wish_note, 'p', e.plan))
        from public.entries e join public.days dy on dy.date = e.date
       where dy.period_id = p.id), '[]'),
    'requests', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'date', r.date, 'driver_id', r.driver_id, 'kind', r.kind))
        from public.change_requests r join public.days dy on dy.date = r.date
       where dy.period_id = p.id and r.status = 'offen'), '[]')
  );
end $$;

create or replace function public.s_create_period(p_start date, p_end date, p_title text, p_deadline date, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); v_id uuid; v_d date; v_hol text; v_req int;
begin
  if p_end < p_start then raise exception 'Das Enddatum liegt vor dem Startdatum.'; end if;
  if p_end - p_start > 100 then raise exception 'Eine Periode darf höchstens gut 3 Monate dauern.'; end if;
  if exists (select 1 from public.days where date between p_start and p_end) then
    raise exception 'Für einen Teil dieser Tage gibt es schon eine Periode.';
  end if;
  v_req := coalesce((public._setting('default_required'))::int, 4);
  insert into public.periods(title, start_date, end_date, deadline, note)
  values (coalesce(nullif(p_title,''), 'Einsatzplan'), p_start, p_end, p_deadline, nullif(p_note,''))
  returning id into v_id;
  v_d := p_start;
  while v_d <= p_end loop
    v_hol := public._holiday(v_d);
    insert into public.days(date, period_id, required, closed, note)
    values (v_d, v_id, v_req,
            extract(isodow from v_d) >= 6 or v_hol is not null,
            coalesce(v_hol, case when extract(isodow from v_d) >= 6 then 'Wochenende' end));
    v_d := v_d + 1;
  end loop;
  return v_id;
end $$;

create or replace function public.s_update_period(p_period uuid, p_title text, p_deadline date, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  update public.periods set title = coalesce(nullif(p_title,''), title), deadline = p_deadline, note = nullif(p_note,'')
   where id = p_period;
end $$;

create or replace function public.s_set_status(p_period uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); p public.periods;
begin
  if p_status not in ('entwurf','offen','planung','veroeffentlicht') then raise exception 'Unbekannter Status.'; end if;
  update public.periods
     set status = p_status,
         version = case when p_status = 'veroeffentlicht' then version + 1 else version end,
         published_at = case when p_status = 'veroeffentlicht' then now() else published_at end,
         changed_at = case when p_status = 'veroeffentlicht' then now() else changed_at end
   where id = p_period returning * into p;
  if p.id is null then raise exception 'Periode nicht gefunden.'; end if;
  return to_jsonb(p);
end $$;

create or replace function public.a_delete_period(p_period uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin();
begin
  if (select status from public.periods where id = p_period) = 'veroeffentlicht' then
    raise exception 'Veröffentlichte Pläne können nicht gelöscht werden. Zuerst zurück auf «Planung» setzen.';
  end if;
  delete from public.periods where id = p_period;
end $$;

create or replace function public.s_set_day(p_date date, p_required int, p_closed boolean, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); v_period uuid;
begin
  update public.days set required = coalesce(p_required, required), closed = coalesce(p_closed, closed),
                         note = nullif(p_note,'')
   where date = p_date returning period_id into v_period;
  if v_period is null then raise exception 'Tag nicht gefunden.'; end if;
  update public.periods set changed_at = now() where id = v_period and status = 'veroeffentlicht';
end $$;

-- p_cells: [{d: driver_id, t: date, p: plan|null}]
create or replace function public.s_set_cells(p_cells jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); c jsonb; v_n int := 0;
begin
  for c in select * from jsonb_array_elements(coalesce(p_cells,'[]')) loop
    if nullif(c->>'p','') is not null and c->>'p' not in ('1','E','F','K','S','WK','P','B','H') then
      raise exception 'Unbekannter Code: %', c->>'p';
    end if;
    perform public._set_plan((c->>'d')::uuid, (c->>'t')::date, nullif(c->>'p',''), coalesce(s.name, s.email));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Verfügbarkeit stellvertretend erfassen (z. B. telefonisch gemeldet)
-- p_items: [{d, t, w, n}]
create or replace function public.s_set_wishes(p_period uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); it jsonb; v_n int := 0; v_driver uuid;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]')) loop
    if nullif(it->>'w','') is not null and it->>'w' not in ('kann','ersatz','nicht') then
      raise exception 'Unbekannter Wunsch: %', it->>'w';
    end if;
    insert into public.entries(driver_id, date, wish, wish_note, updated_at)
    values ((it->>'d')::uuid, (it->>'t')::date, nullif(it->>'w',''), nullif(it->>'n',''), now())
    on conflict (driver_id, date) do update set wish = excluded.wish,
      wish_note = coalesce(excluded.wish_note, entries.wish_note), updated_at = now();
    v_driver := (it->>'d')::uuid;
    insert into public.submissions(driver_id, period_id, by_staff) values (v_driver, p_period, true)
    on conflict (driver_id, period_id) do nothing;
    v_n := v_n + 1;
  end loop;
  return v_n;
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
      'phone', coalesce(d.mobile, d.phone),
      'plan', (select plan from public.entries e where e.driver_id = r.driver_id and e.date = r.date),
      'ist', (select count(*) from public.entries e where e.date = r.date and e.plan = '1'),
      'required', dy.required,
      'ersatz', (select coalesce(jsonb_agg(jsonb_build_object('id', d2.id, 'name', d2.display_name,
                                   'phone', coalesce(d2.mobile, d2.phone), 'code', e2.plan, 'wish', e2.wish)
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

create or replace function public.s_handle_request(p_id uuid, p_accept boolean, p_answer text)
returns void language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); r public.change_requests;
begin
  select * into r from public.change_requests where id = p_id for update;
  if r.id is null or r.status <> 'offen' then raise exception 'Diese Anfrage ist nicht mehr offen.'; end if;
  if p_accept then
    perform public._set_plan(r.driver_id, r.date,
      case when r.kind = 'zusatz' then '1' when r.reason = 'krank' then 'K' else 'F' end,
      coalesce(s.name, s.email));
  end if;
  update public.change_requests
     set status = case when p_accept then 'angenommen' else 'abgelehnt' end,
         answer = nullif(p_answer,''), handled_by = coalesce(s.name, s.email), handled_at = now()
   where id = p_id;
end $$;

create or replace function public.s_drivers() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'display_name', d.display_name, 'salutation', d.salutation, 'first_name', d.first_name,
      'last_name', d.last_name, 'street', d.street, 'zip_city', d.zip_city, 'phone', d.phone,
      'mobile', d.mobile, 'email', d.email, 'note', d.note, 'active', d.active, 'billable', d.billable,
      'sort_order', d.sort_order, 'has_pin', d.pin_hash is not null,
      'locked', d.locked_until > now(),
      'last_login', (select max(last_seen) from public.driver_sessions x where x.driver_id = d.id))
      order by d.active desc, d.sort_order, d.display_name)
    from public.drivers d), '[]');
end $$;

create or replace function public.s_reset_pin(p_driver uuid) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare s public.staff := public._staff(); v_pin text;
begin
  v_pin := lpad((floor(random() * 10000))::int::text, 4, '0');
  update public.drivers set pin_hash = crypt(v_pin, gen_salt('bf')), failed_attempts = 0, locked_until = null
   where id = p_driver;
  delete from public.driver_sessions where driver_id = p_driver;
  return v_pin;
end $$;

create or replace function public.a_save_driver(p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin(); v_id uuid := nullif(p->>'id','')::uuid;
begin
  if coalesce(trim(p->>'display_name'),'') = '' then raise exception 'Der Name im Plan fehlt.'; end if;
  if v_id is null then
    insert into public.drivers(display_name, salutation, first_name, last_name, street, zip_city, phone, mobile,
                               email, note, active, billable, sort_order)
    values (trim(p->>'display_name'), p->>'salutation', p->>'first_name', p->>'last_name', p->>'street',
            p->>'zip_city', p->>'phone', p->>'mobile', p->>'email', p->>'note',
            coalesce((p->>'active')::boolean, true), coalesce((p->>'billable')::boolean, true),
            coalesce((p->>'sort_order')::int, (select coalesce(max(sort_order),0) + 10 from public.drivers)))
    returning id into v_id;
  else
    update public.drivers set display_name = trim(p->>'display_name'), salutation = p->>'salutation',
      first_name = p->>'first_name', last_name = p->>'last_name', street = p->>'street', zip_city = p->>'zip_city',
      phone = p->>'phone', mobile = p->>'mobile', email = p->>'email', note = p->>'note',
      active = coalesce((p->>'active')::boolean, active), billable = coalesce((p->>'billable')::boolean, billable),
      sort_order = coalesce((p->>'sort_order')::int, sort_order)
     where id = v_id;
    if not (coalesce((p->>'active')::boolean, true)) then
      delete from public.driver_sessions where driver_id = v_id;
    end if;
  end if;
  return v_id;
end $$;

-- Abrechnung: Fahrten pro Fahrer und Monat (nur Code «1»)
create or replace function public.s_billing(p_year int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return jsonb_build_object(
    'rate', public._setting('rate_per_trip'),
    'drivers', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.display_name,
               'full_name', trim(coalesce(d.first_name,'') || ' ' || coalesce(d.last_name,'')),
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

create or replace function public.s_log(p_period uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('date', l.date, 'driver', d.display_name, 'old', l.old_plan,
             'new', l.new_plan, 'by', l.changed_by, 'at', l.changed_at) order by l.changed_at desc)
      from public.plan_log l
      join public.drivers d on d.id = l.driver_id
      join public.days dy on dy.date = l.date
     where dy.period_id = p_period), '[]');
end $$;

create or replace function public.s_settings() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return (select jsonb_object_agg(key, value) from public.settings);
end $$;

create or replace function public.a_set_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin();
begin
  if p_key not in ('default_required','rate_per_trip','event_start','event_end','event_location') then
    raise exception 'Unbekannte Einstellung.';
  end if;
  insert into public.settings(key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
end $$;

-- Benutzerverwaltung
create or replace function public.a_staff() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin();
begin
  return jsonb_build_object(
    'staff', coalesce((select jsonb_agg(jsonb_build_object('email', email, 'name', name, 'role', role, 'user_id', user_id, 'approved', approved) order by approved, role, name) from public.staff), '[]'),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('email', i.email, 'name', i.name, 'role', i.role) order by i.role, i.name)
                           from public.staff_invites i
                          where not exists (select 1 from public.staff st where lower(st.email) = lower(i.email))), '[]'));
end $$;

create or replace function public.a_invite(p_email text, p_name text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin(); v_uid uuid;
begin
  if p_role not in ('admin','zentrale') then raise exception 'Unbekannte Rolle.'; end if;
  insert into public.staff_invites(email, name, role) values (lower(trim(p_email)), p_name, p_role)
  on conflict (email) do update set name = excluded.name, role = excluded.role;
  select id into v_uid from auth.users where lower(email) = lower(trim(p_email));
  if v_uid is not null then
    insert into public.staff(user_id, email, name, role, approved) values (v_uid, lower(trim(p_email)), p_name, p_role, false)
    on conflict (user_id) do update set name = excluded.name, role = excluded.role;
  end if;
end $$;

create or replace function public.a_remove_staff(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin();
begin
  if lower(p_email) = lower(s.email) then raise exception 'Du kannst dich nicht selbst entfernen.'; end if;
  delete from public.staff_invites where lower(email) = lower(p_email);
  delete from public.staff where lower(email) = lower(p_email);
end $$;

create or replace function public.a_approve_staff(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin();
begin
  update public.staff set approved = true where lower(email) = lower(p_email);
end $$;

-- Neue Supabase-Benutzer erhalten automatisch ihre Rolle (zuerst unbestätigt), wenn ihre Adresse eingeladen ist
create or replace function public._on_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare i public.staff_invites;
begin
  select * into i from public.staff_invites where lower(email) = lower(new.email);
  if i.email is not null then
    insert into public.staff(user_id, email, name, role) values (new.id, lower(new.email), i.name, i.role)
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created_mzd on auth.users;
create trigger on_auth_user_created_mzd after insert on auth.users
  for each row execute function public._on_auth_user();

-- ---------------------------------------------------------------------
-- Rechte: nur die API-Funktionen sind aufrufbar
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  public.d_names(), public.d_login(uuid, text), public.d_logout(text), public.d_change_pin(text, text, text),
  public.d_home(text), public.d_plans(text), public.d_form(text, uuid), public.d_save_form(text, uuid, jsonb),
  public.d_request(text, date, text, text, text), public.d_cancel_request(text, uuid)
to anon, authenticated;

grant execute on function
  public.s_me(), public.s_overview(), public.s_period(uuid),
  public.s_create_period(date, date, text, date, text), public.s_update_period(uuid, text, date, text),
  public.s_set_status(uuid, text), public.s_set_day(date, int, boolean, text),
  public.s_set_cells(jsonb), public.s_set_wishes(uuid, jsonb), public.s_requests(boolean),
  public.s_handle_request(uuid, boolean, text), public.s_drivers(), public.s_reset_pin(uuid),
  public.s_billing(int), public.s_log(uuid), public.s_settings(),
  public.a_delete_period(uuid), public.a_save_driver(jsonb), public.a_set_setting(text, jsonb),
  public.a_staff(), public.a_invite(text, text, text), public.a_remove_staff(text), public.a_approve_staff(text)
to authenticated;

-- Supabase vergibt sonst automatisch Rechte an neue Funktionen
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
