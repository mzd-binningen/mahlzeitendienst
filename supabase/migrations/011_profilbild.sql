-- 011: Freiwilliges Profilbild der Fahrer:innen.
-- Das Bild wird im Browser auf 256×256 px verkleinert und als JPEG (data-URL) gespeichert.
-- Sichtbar nur für angemeldete Fahrer:innen und das Büro, nie auf der öffentlichen Namensliste.

alter table public.drivers add column if not exists avatar text;
alter table public.drivers add column if not exists avatar_at timestamptz;
alter table public.drivers drop constraint if exists drivers_avatar_check;
alter table public.drivers add constraint drivers_avatar_check
  check (avatar is null or (avatar like 'data:image/jpeg;base64,%' and length(avatar) <= 90000));

create or replace function public.d_set_avatar(p_token text, p_data text) returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  if p_data is not null and (p_data not like 'data:image/jpeg;base64,%' or length(p_data) > 90000
                             or substr(p_data, 24) !~ '^[A-Za-z0-9+/=]+$') then
    raise exception 'Dieses Bild kann nicht gespeichert werden. Bitte ein anderes Foto wählen.';
  end if;
  update public.drivers set avatar = p_data, avatar_at = case when p_data is null then null else now() end where id = v_id;
end $$;

create or replace function public._avatars() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(id, avatar), '{}') from public.drivers where avatar is not null and active
$$;

create or replace function public.d_avatars(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_id uuid := public._driver(p_token);
begin
  return public._avatars();
end $$;

create or replace function public.s_avatars() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  return public._avatars();
end $$;

-- Das Büro kann ein unpassendes Bild entfernen
create or replace function public.s_remove_avatar(p_driver uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff := public._staff();
begin
  update public.drivers set avatar = null, avatar_at = null where id = p_driver;
end $$;

revoke execute on function public._avatars() from public, anon, authenticated;
grant execute on function public.d_set_avatar(text, text), public.d_avatars(text) to anon, authenticated;
revoke execute on function public.s_avatars(), public.s_remove_avatar(uuid) from public, anon;
grant execute on function public.s_avatars(), public.s_remove_avatar(uuid) to authenticated;
