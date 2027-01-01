-- Phase 33: madrasa organisation type inside MaamulTech.
-- Madrasa records (Qur'aan marks, subcis, advances) live in the school
-- workspace AppState like assignments; only the org type is relational.
alter table public.schools add column if not exists type text not null default 'school';
alter table public.invitations add column if not exists school_type text not null default 'school';
do $$ begin
  if not exists (select 1 from pg_constraint where conname='schools_type_check') then
    alter table public.schools add constraint schools_type_check check (type in ('school','madrasa'));
  end if;
end $$;
