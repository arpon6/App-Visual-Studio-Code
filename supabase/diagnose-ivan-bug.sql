-- Diagnostic query to find Ivan's wellness responses and check for data discrepancies
-- This will help identify if values are being saved correctly or if there's an off-by-one error

SELECT 
  w.id,
  w.player_id,
  w.event_date,
  w.event_type,
  w.rpe,
  w.animo,
  w.fisico,
  w.molestias,
  w.created_at,
  p.nombre as player_name
FROM wellness_responses w
LEFT JOIN plantilla p ON w.player_id = p.id
WHERE p.nombre = 'Ivan'
   OR p.nombre ILIKE '%ivan%'
   OR w.player_id ILIKE '%ivan%'
ORDER BY w.event_date DESC, w.created_at DESC
LIMIT 50;

-- Check for duplicate entries that might indicate sync conflicts
SELECT 
  player_id,
  event_date,
  event_type,
  COUNT(*) as count,
  COUNT(DISTINCT id) as unique_ids,
  MIN(created_at) as first_created,
  MAX(created_at) as last_created
FROM wellness_responses
WHERE event_date >= NOW()::date - interval '7 days'
GROUP BY player_id, event_date, event_type
HAVING COUNT(*) > 1
ORDER BY last_created DESC;

-- Check the structure of molestias JSON to see if values might be stored differently
SELECT 
  id,
  player_id,
  animo as animo_column,
  fisico as fisico_column,
  molestias,
  event_date,
  event_type
FROM wellness_responses
WHERE event_date >= NOW()::date - interval '7 days'
  AND (animo IS NOT NULL OR fisico IS NOT NULL)
ORDER BY created_at DESC
LIMIT 20;
