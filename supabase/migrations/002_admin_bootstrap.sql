-- Der MZD-Hauptzugang wird bei der Registrierung direkt bestätigt,
-- damit es einen ersten Admin gibt. Alle anderen bestätigt der Admin.
create or replace function public._on_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare i public.staff_invites;
begin
  select * into i from public.staff_invites where lower(email) = lower(new.email);
  if i.email is not null then
    insert into public.staff(user_id, email, name, role, approved)
    values (new.id, lower(new.email), i.name, i.role, lower(new.email) = 'mzdplus@spitex-abs.ch')
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
revoke execute on function public._on_auth_user() from public, anon, authenticated;
