-- Diagnostic script to check Ivan's wellness responses
-- Check what values are stored for Ivan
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
FROM wellness_responses
WHERE event_date >= NOW()::date - interval '7 days'
ORDER BY created_at DESC
LIMIT 50;

-- Check if there are mismatches between direct columns and serialized molestias
SELECT 
  id,
  animo as animo_column,
  fisico as fisico_column,
  molestias,
  CASE 
    WHEN molestias LIKE '%"animo"%' THEN 
      SUBSTRING(molestias, POSITION('"animo":' IN molestias) + 8, 2)
    ELSE NULL 
  END as animo_from_molestias,
  CASE 
    WHEN molestias LIKE '%"fisico"%' THEN 
      SUBSTRING(molestias, POSITION('"fisico":' IN molestias) + 9, 2)
    ELSE NULL 
  END as fisico_from_molestias
FROM wellness_responses
WHERE event_date >= NOW()::date - interval '7 days'
ORDER BY created_at DESC
LIMIT 50;
