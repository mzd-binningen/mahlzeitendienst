-- Abrechnung festhalten: Zeiträume (z. B. 2 Monate) werden als «abgerechnet» markiert.
-- Pläne, deren Tage alle in abgerechneten Zeiträumen liegen, gelten als «Abgerechnet».

create table if not exists public.billings (
  id          bigint generated always as identity primary key,
  start_date  date not null,
  end_date    date not null,
  trips       int not null,
  amount      numeric(10,2) not null,
  rate        numeric(10,2) not null,
  details     jsonb not null,           -- Fahrten pro Fahrer zum Zeitpunkt der Abrechnung
  created_at  timestamptz not null default now(),
  created_by  text,
  check (end_date >= start_date)
);
alter table public.billings enable row level security;
revoke all on public.billings from anon, authenticated;

insert into public.settings(key, value) values ('billing_months', '2') on conflict (key) do nothing;

create or replace function public._period_billed(p_period uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.days d where d.period_id = p_period)
               and not exists (select 1 from public.days d where d.period_id = p_period
                                and not exists (select 1 from public.billings b where d.date between b.start_date and b.end_date))
         then (select max(b.created_at) from public.billings b join public.periods p on p.id = p_period
                where b.start_date <= p.end_date and b.end_date >= p.start_date) end
$$;

create or replace function public.s_billings() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', b.id, 'start_date', b.start_date, 'end_date', b.end_date, 'trips', b.trips, 'amount', b.amount, 'rate', b.rate,
      'details', b.details, 'created_at', b.created_at, 'created_by', b.created_by,
      'changed_after', (select count(*) from public.plan_log l where l.date between b.start_date and b.end_date and l.changed_at > b.created_at
                          and (l.old_plan = '1' or l.new_plan = '1')))
      order by b.start_date desc) from public.billings b), '[]');
end $$;

create or replace function public.a_bill(p_start date, p_end date) returns bigint
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin(); v_rate numeric := coalesce((public._setting('rate_per_trip') #>> '{}')::numeric, 10);
  v_details jsonb; v_trips int; v_id bigint;
begin
  if p_end < p_start then raise exception 'Das Enddatum liegt vor dem Startdatum.'; end if;
  if exists (select 1 from public.billings where start_date <= p_end and end_date >= p_start) then
    raise exception 'Dieser Zeitraum ist bereits ganz oder teilweise abgerechnet.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'full_name', x.full_name, 'trips', x.n) order by x.sort_order), '[]'), coalesce(sum(x.n), 0)
    into v_details, v_trips
    from (select d.display_name name, trim(coalesce(d.first_name, d.display_name) || ' ' || coalesce(d.last_name, '')) full_name, d.sort_order, count(*) n
            from public.entries e join public.drivers d on d.id = e.driver_id
           where e.plan = '1' and d.billable and e.date between p_start and p_end
           group by d.id) x;
  insert into public.billings(start_date, end_date, trips, amount, rate, details, created_by)
  values (p_start, p_end, v_trips, v_trips * v_rate, v_rate, v_details, coalesce(s.name, s.email))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.a_unbill(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin();
begin
  delete from public.billings where id = p_id;
end $$;

-- Übersicht und Planansicht kennen jetzt den Status «abgerechnet»
create or replace function public.s_overview() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); v_today date := public._today();
  v_active int := (select count(*) from public.drivers where active);
begin
  return jsonb_build_object(
    'today', v_today,
    'active_drivers', v_active,
    'role', s.role,
    'last_backup_at', case when s.role = 'admin' then (select (value #>> '{}')::timestamptz from public.settings where key = 'last_backup_at') end,
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'title', p.title, 'status', p.status, 'start_date', p.start_date,
        'end_date', p.end_date, 'deadline', p.deadline, 'version', p.version,
        'changed_at', coalesce(p.changed_at, p.published_at),
        'billed_at', public._period_billed(p.id),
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

create or replace function public.s_period_billed(p_period uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return public._period_billed(p_period);
end $$;

create or replace function public.a_set_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin();
begin
  if p_key not in ('default_required','rate_per_trip','event_start','event_end','event_location','billing_months') then
    raise exception 'Unbekannte Einstellung.';
  end if;
  if p_key = 'billing_months' and (p_value #>> '{}')::int not in (1, 2, 3, 4, 6, 12) then
    raise exception 'Bitte 1, 2, 3, 4, 6 oder 12 Monate wählen.';
  end if;
  insert into public.settings(key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
end $$;

revoke execute on function public._period_billed(uuid) from public, anon, authenticated;
revoke execute on function public.s_billings(), public.a_bill(date, date), public.a_unbill(bigint), public.s_period_billed(uuid),
  public.s_overview(), public.a_set_setting(text, jsonb) from public, anon;
grant execute on function public.s_billings(), public.a_bill(date, date), public.a_unbill(bigint), public.s_period_billed(uuid),
  public.s_overview(), public.a_set_setting(text, jsonb) to authenticated;
