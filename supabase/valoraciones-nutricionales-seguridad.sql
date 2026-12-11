-- Ejecutar solo después de preparar las cuentas de Supabase Auth y coordinar
-- el despliegue del nuevo inicio de sesión. Véase README.md.
begin;

do $$
begin
  if exists (
    select 1
    from public.app_users a
    where not exists (
      select 1 from auth.users u
      where u.id = a.id and lower(u.email) = lower(a.email)
    )
  ) then
    raise exception 'Hay perfiles sin una cuenta Auth con el mismo ID y correo. No se ha aplicado la migración.';
  end if;
  if not exists (select 1 from public.app_users where role = 'SUPER_ADMIN') then
    raise exception 'Debe existir al menos un perfil SUPER_ADMIN antes de migrar.';
  end if;
end $$;

create or replace function public.club_current_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role::text from public.app_users where id = auth.uid()
$$;

revoke all on function public.club_current_role() from public, anon, authenticated;
grant execute on function public.club_current_role() to authenticated;

alter table public.app_users enable row level security;
alter table public.valoraciones_nutricionales enable row level security;
alter table public.valoraciones_nutricionales
  add column if not exists player_id bigint references public.plantilla(id);

create unique index if not exists valoraciones_nutricionales_periodo_player_id_idx
  on public.valoraciones_nutricionales (periodo, player_id)
  where player_id is not null;

do $$
declare policy_record record;
begin
  for policy_record in
    select tablename, policyname from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename in ('app_users', 'valoraciones_nutricionales')
  loop
    execute format('drop policy %I on public.%I', policy_record.policyname, policy_record.tablename);
  end loop;
end $$;

revoke all on table public.app_users from public, anon, authenticated;
revoke all (id, email, username, role, player_id, password)
  on public.app_users from public, anon, authenticated;
grant select (id, email, username, role, player_id) on public.app_users to authenticated;
grant update (role) on public.app_users to authenticated;

create policy app_users_read on public.app_users
  for select to authenticated
  using (public.club_current_role() is not null);
create policy app_users_update_role on public.app_users
  for update to authenticated
  using (public.club_current_role() = 'SUPER_ADMIN')
  with check (public.club_current_role() = 'SUPER_ADMIN');

revoke all on table public.valoraciones_nutricionales from public, anon, authenticated;
grant select, insert, update, delete on public.valoraciones_nutricionales to authenticated;

create policy valoraciones_read on public.valoraciones_nutricionales
  for select to authenticated
  using (
    public.club_current_role() in ('entrenador', 'cuerpo_tecnico', 'preparador_fisico', 'directivo', 'SUPER_ADMIN')
    or (
      public.club_current_role() = 'jugador'
      and player_id is not null
      and player_id = (select a.player_id from public.app_users a where a.id = auth.uid())
    )
  );
create policy valoraciones_insert on public.valoraciones_nutricionales
  for insert to authenticated
  with check (public.club_current_role() in ('entrenador', 'cuerpo_tecnico', 'preparador_fisico', 'directivo', 'SUPER_ADMIN'));
create policy valoraciones_update on public.valoraciones_nutricionales
  for update to authenticated
  using (public.club_current_role() in ('entrenador', 'cuerpo_tecnico', 'preparador_fisico', 'directivo', 'SUPER_ADMIN'))
  with check (public.club_current_role() in ('entrenador', 'cuerpo_tecnico', 'preparador_fisico', 'directivo', 'SUPER_ADMIN'));
create policy valoraciones_delete on public.valoraciones_nutricionales
  for delete to authenticated
  using (public.club_current_role() in ('entrenador', 'cuerpo_tecnico', 'preparador_fisico', 'directivo', 'SUPER_ADMIN'));

commit;
