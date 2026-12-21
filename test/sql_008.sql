\set ON_ERROR_STOP 1
select id as erich from drivers where display_name='Erich' \gset
select id as chr from drivers where display_name='Christina' \gset
select id as mar from drivers where display_name='Margrit' \gset
insert into driver_sessions(token_hash, driver_id, expires_at) values (encode(sha256('tok-erich'::bytea),'hex'), :'erich', now()+interval '1 day'), (encode(sha256('tok-chr'::bytea),'hex'), :'chr', now()+interval '1 day');
update push_config set public_key='test';
insert into push_subscriptions(driver_id, endpoint, p256dh, auth) select id, 'https://x/'||id, 'k', 'a' from drivers where active;
insert into push_subscriptions(user_id, endpoint, p256dh, auth) values ('11111111-1111-1111-1111-111111111111', 'https://x/staff', 'k', 'a');
select e.date as d from entries e join days dy using(date) join periods p on p.id=dy.period_id
 where e.driver_id=:'erich' and e.plan='1' and e.date>_today()+1 and p.status='veroeffentlicht'
   and not exists (select 1 from entries x where x.driver_id=:'chr' and x.date=e.date and x.plan in ('1','K')) order by 1 limit 1 \gset
\echo === Tausch am :d
truncate net.calls;
select 'offer', d_offer_swap('tok-erich', :'d', 'Arzttermin') is not null;
select 'chr sieht Angebote', jsonb_array_length(d_home_extra('tok-chr')->'swaps');
select 'push beim Angebot', count(*) from net.calls;
truncate net.calls;
select id as sw from change_requests where kind='tausch' \gset
select d_take_swap('tok-chr', :'sw');
select 'erich takers', d_home_extra('tok-erich')->'takers';
set role authenticated; select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111"}',false) \g /dev/null
select 'staff sieht', r->>'kind', r->>'taker' from jsonb_array_elements(s_requests()) r where r->>'kind'='tausch';
select s_handle_request(:'sw', true, null);
reset role;
select 'nachher', d.display_name, e.plan from entries e join drivers d on d.id=e.driver_id where e.date=:'d' and d.id in (:'erich',:'chr') order by 2;
select 'push', body->>'to', body->>'title', body->>'body' from net.calls order by id;

\echo === Ferien
truncate net.calls;
-- Zeitraum, der einen veröffentlichten Einsatz von Margrit und die unveröffentlichte Periode enthält
select min(e.date) as f1 from entries e join days dy using(date) join periods p on p.id=dy.period_id
 where e.driver_id=:'mar' and e.plan='1' and e.date>_today()+1 and p.status='veroeffentlicht' \gset
select 'Ferien ab', :'f1';
insert into driver_sessions(token_hash, driver_id, expires_at) values (encode(sha256('tok-mar'::bytea),'hex'), :'mar', now()+interval '1 day');
select 'add', d_add_absence('tok-mar', :'f1', (:'f1'::date + 13), 'Ferien Tessin');
select 'F gesetzt', count(*) filter (where plan='F'), 'auto-Anfragen', (select count(*) from change_requests where driver_id=:'mar' and auto and status='offen')
  from entries where driver_id=:'mar' and date between :'f1' and (:'f1'::date+13);
select 'push', body->>'to', body->>'title', body->>'body' from net.calls order by id;
select 'tage', e.date, dy.closed, e.plan, e.wish from entries e join days dy using(date) where e.driver_id=:'mar' and e.date between :'f1' and (:'f1'::date+13) order by 2;
select 'home absences', jsonb_array_length(d_home_extra('tok-mar')->'absences');
-- neue Periode in den Ferien: Margrit sofort F
select max(end_date)+1 as np from periods \gset
select 'add2', d_add_absence('tok-mar', :'np', (:'np'::date+5), null);
set role authenticated;
select s_create_period(:'np', (:'np'::date+30), 'Testperiode', null, null) as pid \gset
reset role;
select 'neue Periode F', count(*) from entries where driver_id=:'mar' and date between :'np' and (:'np'::date+5) and plan='F' and wish='nicht';
-- löschen
select d_delete_absence('tok-mar', (select id from absences where driver_id=:'mar' order by start_date limit 1));
select 'nach löschen F', count(*) filter (where plan='F'), 'offene auto', (select count(*) from change_requests where driver_id=:'mar' and auto and status='offen')
  from entries where driver_id=:'mar' and date between :'f1' and (:'f1'::date+13);

\echo === Erinnerung
update periods set status='offen', deadline=_today()+3 where id=:'pid';
select 'form ferien', count(*) filter (where (x->>'ferien')::bool) from (select jsonb_array_elements(d_form('tok-mar', :'pid')->'days') x) z;
select 'save form ignoriert Ferien', d_save_form('tok-mar', :'pid', (select jsonb_agg(jsonb_build_object('date', date, 'wish', 'kann')) from days where period_id=:'pid'));
select 'wish in Ferien', string_agg(distinct wish, ',') from entries where driver_id=:'mar' and date between :'np' and (:'np'::date+5);
truncate net.calls;
select 'auto', _remind_survey();
select 'nochmals (keine Doppelten)', _remind_survey();
select 'push', count(*), min(body->>'body') from net.calls;
set role authenticated;
select 'missing', jsonb_array_length(s_missing(:'pid')), 's_remind', s_remind(:'pid');
