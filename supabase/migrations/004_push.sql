-- Push-Benachrichtigungen (Web Push)
-- Die Datenbank meldet Ereignisse an die Edge Function «push», die sie an die Handys verschickt.

do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net nicht verfügbar'; end $$;

create table if not exists public.push_subscriptions (
  id         bigint generated always as identity primary key,
  driver_id  uuid references public.drivers(id) on delete cascade,
  user_id    uuid references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now(),
  check ((driver_id is null) <> (user_id is null))
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- Schlüssel werden von der Edge Function beim ersten Aufruf selbst erzeugt;
-- das Geheimnis für den Aufruf aus der Datenbank entsteht hier zufällig.
create table if not exists public.push_config (
  id          int primary key default 1 check (id = 1),
  secret      text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  function_url text not null default 'https://sfgueazzdafaacrievhd.supabase.co/functions/v1/push',
  public_key  text,
  private_key text
);
insert into public.push_config(id) values (1) on conflict do nothing;
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;

-- ---------- Abonnieren ----------
create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = public as $$
  select public_key from public.push_config where id = 1
$$;

create or replace function public.d_push_subscribe(p_token text, p_sub jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  if coalesce(p_sub->>'endpoint', '') !~ '^https://' then raise exception 'Ungültige Anmeldung für Benachrichtigungen.'; end if;
  insert into public.push_subscriptions(driver_id, endpoint, p256dh, auth)
  values (v_id, p_sub->>'endpoint', p_sub->'keys'->>'p256dh', p_sub->'keys'->>'auth')
  on conflict (endpoint) do update set driver_id = excluded.driver_id, user_id = null,
    p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end $$;

create or replace function public.d_push_unsubscribe(p_token text, p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and driver_id = v_id;
end $$;

create or replace function public.s_push_subscribe(p_sub jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  if coalesce(p_sub->>'endpoint', '') !~ '^https://' then raise exception 'Ungültige Anmeldung für Benachrichtigungen.'; end if;
  insert into public.push_subscriptions(user_id, endpoint, p256dh, auth)
  values (s.user_id, p_sub->>'endpoint', p_sub->'keys'->>'p256dh', p_sub->'keys'->>'auth')
  on conflict (endpoint) do update set user_id = excluded.user_id, driver_id = null,
    p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end $$;

create or replace function public.s_push_unsubscribe(p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = s.user_id;
end $$;

-- ---------- Versand ----------
-- p_to: Fahrer-ID, 'drivers' (alle Fahrer) oder 'staff' (Büro)
create or replace function public._push(p_to text, p_title text, p_body text, p_url text, p_tag text default null)
returns void language plpgsql security definer set search_path = public as $$
declare c public.push_config;
begin
  select * into c from public.push_config where id = 1;
  if c.public_key is null then return; end if;                -- Push noch nicht eingerichtet
  if not exists (select 1 from public.push_subscriptions s
                  where (p_to = 'staff' and s.user_id is not null)
                     or (p_to = 'drivers' and s.driver_id is not null)
                     or (s.driver_id::text = p_to)) then return; end if;
  perform net.http_post(
    url := c.function_url,
    body := jsonb_build_object('to', p_to, 'title', p_title, 'body', left(p_body, 180), 'url', p_url, 'tag', p_tag),
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', c.secret),
    timeout_milliseconds := 8000);
exception when others then
  raise warning 'Push nicht gesendet: %', sqlerrm;   -- eine Benachrichtigung darf nie eine Änderung verhindern
end $$;

create or replace function public._wd(p_date date) returns text language sql immutable as $$
  select (array['So','Mo','Di','Mi','Do','Fr','Sa'])[extract(dow from p_date)::int + 1] || ' ' || to_char(p_date, 'FMDD.FMMM.')
$$;

create or replace function public._trg_push_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.from_staff then
    if new.driver_id is null then
      perform public._push('drivers', 'Mitteilung vom Mahlzeitendienst', new.body, '#/nachrichten', 'msg');
    else
      perform public._push(new.driver_id::text, 'Nachricht von ' || coalesce(split_part(new.author, ' ', 1), 'Mahlzeitendienst'), new.body, '#/nachrichten', 'msg');
    end if;
  else
    perform public._push('staff', 'Nachricht von ' || coalesce(new.author, 'Fahrer'), new.body, '#/admin/nachrichten/' || new.driver_id, 'msg-' || new.driver_id);
  end if;
  return null;
end $$;
drop trigger if exists push_message on public.messages;
create trigger push_message after insert on public.messages for each row execute function public._trg_push_message();

create or replace function public._trg_push_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  select display_name into v_name from public.drivers where id = new.driver_id;
  if tg_op = 'INSERT' then
    perform public._push('staff', 'Neue Anfrage von ' || v_name,
      public._wd(new.date) || ': ' || case when new.kind = 'abmelden' then 'kann nicht fahren' || coalesce(' (' || new.reason || ')', '') else 'kann zusätzlich fahren' end
        || coalesce(' – «' || new.message || '»', ''), '#/admin/anfragen', 'req');
  elsif new.status in ('angenommen', 'abgelehnt') and old.status = 'offen' then
    perform public._push(new.driver_id::text,
      case when new.status = 'angenommen' then 'Anfrage bestätigt' else 'Anfrage abgelehnt' end,
      public._wd(new.date) || ': ' || case
        when new.status = 'angenommen' and new.kind = 'abmelden' then 'Du bist abgemeldet.'
        when new.status = 'angenommen' then 'Du bist eingeteilt. Danke!'
        else 'Leider nicht möglich.' end || coalesce(' ' || new.answer, ''),
      '#/home', 'req-' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists push_request on public.change_requests;
create trigger push_request after insert or update of status on public.change_requests for each row execute function public._trg_push_request();

create or replace function public._trg_push_plan() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Änderungen durch eine bestätigte Anfrage werden schon dort gemeldet
  if exists (select 1 from public.change_requests r where r.driver_id = new.driver_id and r.date = new.date
              and (r.status = 'offen' or r.handled_at > now() - interval '10 seconds')) then return null; end if;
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
drop trigger if exists push_plan on public.plan_log;
create trigger push_plan after insert on public.plan_log for each row execute function public._trg_push_plan();

create or replace function public._trg_push_period() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'offen' and old.status is distinct from 'offen' then
    perform public._push('drivers', 'Neue Umfrage: ' || new.title,
      'Bitte trage ein, wann du fahren kannst' || coalesce(' – bis ' || to_char(new.deadline, 'FMDD.FMMM.YYYY'), '') || '.', '#/home', 'period-' || new.id);
  elsif new.status = 'veroeffentlicht' and old.status is distinct from 'veroeffentlicht' then
    perform public._push('drivers', 'Neuer Einsatzplan: ' || new.title, 'Der Plan ist veröffentlicht. Schau dir deine Einsätze an.', '#/home', 'period-' || new.id);
  end if;
  return null;
end $$;
drop trigger if exists push_period on public.periods;
create trigger push_period after update of status on public.periods for each row execute function public._trg_push_period();

revoke execute on function public._push(text, text, text, text, text), public._wd(date),
  public._trg_push_message(), public._trg_push_request(), public._trg_push_plan(), public._trg_push_period()
  from public, anon, authenticated;
grant execute on function public.push_public_key(), public.d_push_subscribe(text, jsonb), public.d_push_unsubscribe(text, text)
  to anon, authenticated;
grant execute on function public.s_push_subscribe(jsonb), public.s_push_unsubscribe(text) to authenticated;
