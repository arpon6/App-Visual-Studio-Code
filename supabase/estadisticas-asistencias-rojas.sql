-- Ejecutar en el editor SQL de Supabase antes de utilizar las nuevas columnas.
alter table estadisticas_actas add column if not exists asistencias int not null default 0;
alter table estadisticas_actas add column if not exists tarjetas_rojas int not null default 0;
