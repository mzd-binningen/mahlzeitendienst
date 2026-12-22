-- Wer hier eingeladen ist, ist bei der Registrierung sofort freigeschaltet.
-- Die Einladung selbst ist die Freigabe; nur eingeladene Adressen erhalten überhaupt einen Zugang.
create or replace function public._on_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare i public.staff_invites;
begin
  select * into i from public.staff_invites where lower(email) = lower(new.email);
  if i.email is not null then
    insert into public.staff(user_id, email, name, role, approved)
    values (new.id, lower(new.email), i.name, i.role, true)
    on conflict (user_id) do nothing;
  end if;
  return new;
end $$;
revoke execute on function public._on_auth_user() from public, anon, authenticated;

-- Bereits registrierte, aber noch wartende Zugänge mit Einladung freischalten
update public.staff s set approved = true
 where not s.approved and exists (select 1 from public.staff_invites i where lower(i.email) = lower(s.email));
