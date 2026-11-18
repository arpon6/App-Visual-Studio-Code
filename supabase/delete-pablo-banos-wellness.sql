-- Script para eliminar datos de wellness de Pablo Baños de la base de datos
-- NOTA: Este script es OPCIONAL. Los datos de wellness de Pablo Baños ya no aparecerán
-- en las tablas de la página de wellness porque está filtrado en el código.
-- 
-- Solo ejecuta este script si deseas eliminar permanentemente sus registros de wellness
-- de la base de datos de Supabase.

-- Primero, verifica qué datos tiene Pablo Baños en wellness:
-- SELECT w.* FROM wellness_responses w
-- JOIN plantilla p ON w.player_id = p.id
-- WHERE p.first_name || ' ' || p.last_name1 ILIKE '%Pablo Baños%'
-- ORDER BY w.event_date DESC;

-- Para ELIMINAR todos los registros de wellness de Pablo Baños, descomenta y ejecuta:
-- DELETE FROM wellness_responses w
-- WHERE w.player_id IN (
--   SELECT id FROM plantilla 
--   WHERE (first_name || ' ' || last_name1) ILIKE '%Pablo Baños%'
-- );
