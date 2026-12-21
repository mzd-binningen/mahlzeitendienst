-- Datensicherung: Admin lädt alle Pläne als Excel herunter (monatlich empfohlen)

create or replace function public.a_backup() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin(); v jsonb;
begin
  v := jsonb_build_object(
    'created_at', now(),
    'periods', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'start_date', start_date, 'end_date', end_date,
                 'status', status, 'version', version, 'changed_at', coalesce(changed_at, published_at)) order by start_date) from public.periods), '[]'),
    'days', coalesce((select jsonb_agg(jsonb_build_object('date', date, 'period_id', period_id, 'required', required, 'closed', closed, 'note', note) order by date) from public.days), '[]'),
    'drivers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', display_name, 'first_name', first_name, 'last_name', last_name,
                 'active', active, 'billable', billable, 'sort_order', sort_order, 'note', note) order by sort_order, display_name) from public.drivers), '[]'),
    'entries', coalesce((select jsonb_agg(jsonb_build_array(e.date, e.driver_id, e.wish, e.plan, e.wish_note) order by e.date) from public.entries e), '[]'),
    'requests', coalesce((select jsonb_agg(jsonb_build_object('date', r.date, 'driver', d.display_name, 'kind', r.kind, 'reason', r.reason,
                 'message', r.message, 'status', r.status, 'answer', r.answer, 'handled_by', r.handled_by, 'handled_at', r.handled_at,
                 'created_at', r.created_at) order by r.created_at)
                 from public.change_requests r join public.drivers d on d.id = r.driver_id), '[]'),
    'log', coalesce((select jsonb_agg(jsonb_build_object('date', l.date, 'driver', d.display_name, 'old', l.old_plan, 'new', l.new_plan,
                 'by', l.changed_by, 'at', l.changed_at) order by l.changed_at)
                 from public.plan_log l join public.drivers d on d.id = l.driver_id), '[]'));
  insert into public.settings(key, value) values ('last_backup_at', to_jsonb(now()))
  on conflict (key) do update set value = excluded.value;
  return v;
end $$;

create or replace function public.a_last_backup() returns timestamptz
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._admin();
begin
  return (select (value #>> '{}')::timestamptz from public.settings where key = 'last_backup_at');
end $$;

revoke execute on function public.a_backup(), public.a_last_backup() from public, anon;
grant execute on function public.a_backup(), public.a_last_backup() to authenticated;
