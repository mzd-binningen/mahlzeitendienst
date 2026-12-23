#!/bin/bash
set -e
P="psql -h /tmp -p 5433 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists mzd" -c "create database mzd" 2>/dev/null
$P -d mzd -c "create schema extensions; create extension pgcrypto schema extensions;"
$P -d mzd -f test/supabase_stub.sql
$P -d mzd -f supabase/migrations/001_schema.sql 2>&1 | grep -v NOTICE || true
$P -d mzd -f private/seed.sql
$P -d mzd -c "insert into auth.users(id,email,encrypted_password) values ('11111111-1111-1111-1111-111111111111','mzdplus@spitex-abs.ch', extensions.crypt('test-pass-123', extensions.gen_salt('bf')));"
$P -d mzd -f supabase/migrations/002_admin_bootstrap.sql
$P -d mzd -f supabase/migrations/003_nachrichten_offene_tage.sql
$P -d mzd -f supabase/migrations/004_push.sql
$P -d mzd -f supabase/migrations/005_datenschutz.sql
$P -d mzd -f supabase/migrations/006_sicherung.sql
$P -d mzd -f supabase/migrations/007_abrechnung_status.sql
$P -d mzd -f supabase/migrations/008_tausch_ferien_erinnerung.sql
$P -d mzd -f supabase/migrations/009_einladung_freigeschaltet.sql
$P -d mzd -f supabase/migrations/010_monate_veroeffentlichen.sql
$P -d mzd -f supabase/migrations/011_profilbild.sql
$P -d mzd -c "update public.staff set approved = true"
echo reset-ok
