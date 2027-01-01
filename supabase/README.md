# Guía de Migración Supabase - Mi Club

Esta carpeta contiene los scripts necesarios para migrar datos del proyecto antiguo al nuevo.

## Sincronización del Repositorio ABP

Si el guardado muestra `there is no unique or exclusion constraint matching the on conflict specification`,
ejecuta `match-plans-title-unique.sql` en SQL Editor del mismo proyecto Supabase que utiliza la aplicación.
El script añade la restricción necesaria para sincronizar las pizarras entre dispositivos. No borra datos:
si detecta títulos duplicados, se detiene y los deja intactos para revisarlos antes.

## Estadísticas de partidos

Para activar las asistencias y tarjetas rojas, ejecuta `estadisticas-asistencias-rojas.sql`
en el editor SQL de Supabase. Las actas antiguas conservan sus datos, pero sus tarjetas
rojas no se pueden deducir de la columna anterior: vuelve a cargar cada PDF y guarda el
partido para extraerlas. Las asistencias se introducen manualmente al crear o editar cada
partido y se conservan al volver a importar su PDF.

## Editor de tareas

Las tareas se guardan en `shared_state` con el prefijo `task_editor_v1:` y se comparten
entre dispositivos. La lista se actualiza manualmente; si otra persona guarda la misma
tarea, hay que actualizarla y volver a abrirla antes de guardar. Al eliminarla se
sustituye su contenido por una marca de eliminación.

La página se oculta a los jugadores, pero las políticas actuales de `shared_state`
permiten el acceso anónimo: **los proyectos no están protegidos por rol en la base de
datos**. No guardes información confidencial hasta disponer de autenticación y políticas
RLS adecuadas. La exportación MP4 requiere soporte nativo del navegador.

## Avisos de cumpleaños

El calendario genera los cumpleaños a partir de `plantilla.birth_date`; no es necesario
crear eventos manuales. El cron de Vercel consulta diariamente la plantilla y envía un
correo a los usuarios de personal (entrenadores, preparadores físicos, directivos y
administradores), incluidos los roles antiguos `cuerpo_tecnico` y `admin`. Cada usuario
debe tener una dirección de correo en `app_users`.

El cron está configurado a las 06:00 UTC (07:00 u 08:00 en Madrid según la época del
año). Requiere la tabla de `birthday_email_notifications.sql` y las variables de
servidor `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`,
`BREVO_SENDER_EMAIL` y `CRON_SECRET` en Vercel. Los cambios de código y cron deben
desplegarse para entrar en vigor. Los errores se consultan en los registros de la
función; si la entrega queda indeterminada, comprueba Brevo antes de reintentar para
evitar correos duplicados.

## 📋 Requisitos previos

1. **Service Role Keys**: Necesitas las claves de servicio de ambos proyectos
   - Ve a Settings > API en cada proyecto Supabase
   - Copia la `service_role` key (no la anon key)

2. **Node.js**: Ya instalado en tu sistema

3. **Herramientas adicionales**:
   - Para usuarios: `curl` y `jq` (instala con `npm install -g jq`)

## 🔄 Pasos de migración

### 1. Exportar usuarios del proyecto antiguo

```bash
# Edita export-users.sh y configura las variables SUPABASE_OLD_* y SUPABASE_NEW_*
# Ejecuta:
./supabase/export-users.sh
```

Esto crea `users_export.json` con todos los usuarios.

### 2. Importar usuarios en el proyecto nuevo

```bash
# Ejecuta después del paso 1:
./supabase/import-users.sh
```

**⚠️ Importante**: Las contraseñas se resetean a `temporal123`. Los usuarios deberán cambiarlas.

### 3. Migrar Storage (buckets y archivos)

```bash
# Instala dependencias:
npm install @supabase/supabase-js fs-extra

# Edita migrate-storage.js con tus claves
# Ejecuta:
node supabase/migrate-storage.js
```

## 📁 Archivos incluidos

- `export-users.sh` - Exporta usuarios del proyecto antiguo
- `import-users.sh` - Importa usuarios en el proyecto nuevo
- `migrate-storage.js` - Copia buckets y archivos de Storage
- `migration-data.sql` - SQL para crear tablas y migrar datos

## 🔐 Seguridad

- Nunca compartas las `service_role` keys
- Estas claves tienen acceso total a tu proyecto
- Úsalas solo para migración y bórralas después

## 🆘 Solución de problemas

- **Error de permisos**: Verifica que las service keys sean correctas
- **Rate limits**: Los scripts incluyen pausas para evitar límites
- **Archivos grandes**: El script de storage maneja archivos de cualquier tamaño

## ✅ Verificación

Después de la migración, verifica:
- Usuarios en Authentication > Users
- Buckets en Storage
- Datos en Table Editor