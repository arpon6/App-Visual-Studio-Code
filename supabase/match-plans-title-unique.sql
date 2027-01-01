-- Las pizarras ABP identifican cada plan por su titulo. La restriccion permite
-- usar upsert atomico al guardarlas. Esta migracion no elimina datos: si hay
-- titulos duplicados, se detiene para que puedan revisarse antes de continuar.

begin;

do $$
begin
  if exists (
    select 1
    from public.match_plans
    group by title
    having count(*) > 1
  ) then
    raise exception 'Hay titulos duplicados en match_plans. No se modifico ningun dato; revisa los duplicados antes de ejecutar esta migracion.';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.match_plans'::regclass
      and conname = 'match_plans_title_key'
  ) then
    alter table public.match_plans
      add constraint match_plans_title_key unique (title);
  end if;
end
$$;

commit;