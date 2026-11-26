-- Script para revisar y limpiar datos de Wellness para Ivan
-- Ejecutar en Supabase SQL Editor

-- 1. REVISAR: Ver todos los registros de wellness de Ivan
SELECT 
  id,
  player_id,
  event_date,
  event_type,
  rpe,
  animo,
  fisico,
  molestias,
  created_at
FROM wellness_responses w
WHERE EXISTS (
  SELECT 1 FROM plantilla p 
  WHERE p.id = w.player_id 
  AND (p.nombre ILIKE '%Ivan%' OR p.nombre = 'Ivan')
)
ORDER BY created_at DESC
LIMIT 100;

-- 2. REVISAR: Detectar valores potencialmente corrupted (que tengan -1)
SELECT 
  w.id,
  w.player_id,
  w.event_date,
  w.event_type,
  w.animo,
  w.fisico,
  w.rpe,
  p.nombre,
  CASE 
    WHEN w.animo = 3 THEN 'Podría ser 4 (off-by-one)'
    WHEN w.fisico = 3 THEN 'Podría ser 4 (off-by-one)'
    ELSE NULL
  END as issue,
  w.created_at
FROM wellness_responses w
LEFT JOIN plantilla p ON w.player_id = p.id
WHERE (p.nombre ILIKE '%Ivan%' OR w.player_id::text ILIKE '%ivan%')
  AND (
    (w.event_type = 'pre_entrenamiento' AND w.animo <= 3) OR
    (w.event_type = 'pre_entrenamiento' AND w.fisico <= 3)
  )
ORDER BY w.created_at DESC;

-- 3. VERIFICAR: Comparar si molestias JSON tiene valores diferentes a las columnas directas
SELECT 
  w.id,
  w.animo as animo_column,
  w.fisico as fisico_column,
  w.event_type,
  SUBSTRING(w.molestias, 1, 150) as molestias_preview,
  CASE 
    WHEN w.molestias LIKE '%"animo"%' THEN 'animo en molestias'
    ELSE 'animo NO en molestias'
  END as animo_location,
  w.created_at
FROM wellness_responses w
WHERE EXISTS (
  SELECT 1 FROM plantilla p 
  WHERE p.id = w.player_id 
  AND (p.nombre ILIKE '%Ivan%' OR p.nombre = 'Ivan')
)
  AND w.event_type = 'pre_entrenamiento'
ORDER BY w.created_at DESC
LIMIT 50;

-- 4. LIMPIAR (SOLO si confirmas que son valores duplicados/incorrectos):
-- Eliminar registros duplicados de hoy (mantener el más reciente)
-- DELETE FROM wellness_responses
-- WHERE id NOT IN (
--   SELECT MAX(id) FROM wellness_responses
--   WHERE EXISTS (
--     SELECT 1 FROM plantilla p 
--     WHERE p.id = player_id 
--     AND p.nombre ILIKE '%Ivan%'
--   )
--   GROUP BY player_id, event_date, event_type
-- )
-- AND EXISTS (
--   SELECT 1 FROM plantilla p 
--   WHERE p.id = player_id 
--   AND p.nombre ILIKE '%Ivan%'
-- );

-- 5. VALIDAR: Después de hacer cambios, revisar de nuevo
-- SELECT COUNT(*) as total_registros,
--        COUNT(DISTINCT event_date) as dias_con_registros,
--        COUNT(DISTINCT event_type) as tipos_registrados
-- FROM wellness_responses
-- WHERE EXISTS (
--   SELECT 1 FROM plantilla p 
--   WHERE p.id = player_id 
--   AND p.nombre ILIKE '%Ivan%'
-- );
