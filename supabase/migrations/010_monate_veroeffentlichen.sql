-- 010: Nur einzelne Monate einer Periode veröffentlichen.
-- Die gewählten Monate werden als eigene, veröffentlichte Periode abgetrennt;
-- der Rest bleibt im bisherigen Zustand (z. B. Umfrage offen).

create or replace function public._period_title(p_start date, p_end date) returns text
language sql immutable as $$
  select case
    when date_trunc('month', p_start) = date_trunc('month', p_end)
      then (array['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'])[extract(month from p_start)::int]
           || ' ' || extract(year from p_start)::int
    else (array['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'])[extract(month from p_start)::int]
           || case when extract(year from p_start) <> extract(year from p_end) then ' ' || extract(year from p_start)::int else '' end
           || ' – ' || (array['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'])[extract(month from p_end)::int]
           || ' ' || extract(year from p_end)::int
  end
$$;

-- p_months: JSON-Liste im Format 'YYYY-MM'
create or replace function public.s_publish_months(p_period uuid, p_months jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff(); p public.periods; v_all text[]; v_sel text[]; v_start date; v_end date;
  v_rest_start date; v_rest_end date; v_new uuid; n int;
begin
  select * into p from public.periods where id = p_period for update;
  if p.id is null then raise exception 'Periode nicht gefunden.'; end if;
  if p.status = 'veroeffentlicht' then raise exception 'Diese Periode ist schon veröffentlicht.'; end if;

  select array_agg(m order by m) into v_all
    from (select distinct to_char(date, 'YYYY-MM') m from public.days where period_id = p.id) x;
  select array_agg(m order by m) into v_sel from (select distinct jsonb_array_elements_text(p_months) m) x where m = any(v_all);
  if v_sel is null or array_length(v_sel, 1) = 0 then raise exception 'Bitte mindestens einen Monat wählen.'; end if;

  -- Alle Monate gewählt: ganz normal veröffentlichen
  if array_length(v_sel, 1) = array_length(v_all, 1) then
    perform public.s_set_status(p.id, 'veroeffentlicht');
    return p.id;
  end if;

  -- Die Auswahl muss am Anfang oder am Ende der Periode liegen und zusammenhängen
  n := array_length(v_sel, 1);
  if v_sel = v_all[1:n] then
    v_start := p.start_date; v_end := (to_date(v_sel[n], 'YYYY-MM') + interval '1 month - 1 day')::date;
    v_rest_start := v_end + 1; v_rest_end := p.end_date;
  elsif v_sel = v_all[array_length(v_all, 1) - n + 1:array_length(v_all, 1)] then
    v_start := to_date(v_sel[1], 'YYYY-MM'); v_end := p.end_date;
    v_rest_start := p.start_date; v_rest_end := v_start - 1;
  else
    raise exception 'Bitte zusammenhängende Monate am Anfang oder am Ende der Periode wählen.';
  end if;

  insert into public.periods(title, start_date, end_date, status, deadline, note)
  values (public._period_title(v_start, v_end), v_start, v_end, 'planung', p.deadline, null)
  returning id into v_new;
  update public.days set period_id = v_new where period_id = p.id and date between v_start and v_end;
  insert into public.submissions(driver_id, period_id, submitted_at, by_staff)
  select driver_id, v_new, submitted_at, by_staff from public.submissions where period_id = p.id
  on conflict do nothing;
  update public.periods set start_date = v_rest_start, end_date = v_rest_end,
         title = public._period_title(v_rest_start, v_rest_end)
   where id = p.id;
  perform public.s_set_status(v_new, 'veroeffentlicht');
  return v_new;
end $$;

revoke execute on function public._period_title(date, date) from public, anon, authenticated;
revoke execute on function public.s_publish_months(uuid, jsonb) from public, anon;
grant execute on function public.s_publish_months(uuid, jsonb) to authenticated;
