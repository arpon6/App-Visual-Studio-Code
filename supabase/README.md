# Guía de Migración Supabase - Mi Club

Esta carpeta contiene los scripts necesarios para migrar datos del proyecto antiguo al nuevo.

## Valoraciones nutricionales: despliegue seguro

**La migración preparada aún debe aplicarse y probarse en el proyecto real.** No
importes diciembre antes de hacerlo: la configuración antigua permite consultar las
valoraciones directamente, aunque la pantalla filtre por jugador. El Excel de agosto
y los datos iniciales de su esquema están bajo seguimiento de Git; revisa quién tiene
acceso al repositorio y a su historial.

Esta migración cambia el acceso de **toda la aplicación**: se entra con correo y
contraseña de Supabase Auth, no con el usuario y la contraseña de `app_users`. Los
cambios de rol quedan reservados a `SUPER_ADMIN`, y las contraseñas se gestionan
en Supabase Auth. Coordina el despliegue y haz una copia de seguridad antes de empezar.
Mientras no se aplique la migración de base de datos, el código nuevo no garantiza la
privacidad. Prueba primero en un proyecto de ensayo.

1. En Supabase Authentication, comprueba que cada perfil de `app_users` tiene una
   cuenta Auth con el **mismo ID y correo**, que hay un `SUPER_ADMIN` y que cada
   jugador tiene el `player_id` correcto en `app_users`. Si alguna cuenta no coincide,
   detente y concilia los perfiles y sus referencias antes de continuar. El script
   no crea cuentas ni modifica sus IDs. Establece contraseñas nuevas para evitar
   reutilizar las que estaban guardadas en texto plano.
2. Despliega este código y aplica `valoraciones-nutricionales-seguridad.sql` desde
   el SQL Editor en una ventana coordinada. El script es transaccional y se detiene
   si hay perfiles sin cuenta Auth coincidente o no existe un `SUPER_ADMIN`. La
   aplicación anterior dejará de iniciar sesión tras aplicar las nuevas políticas.
   No vuelvas a ejecutar una versión antigua del esquema que habilite políticas abiertas.
3. Entra con una cuenta de personal. En «Valoraciones nutricionales», abre
   «Vincular valoraciones pendientes» y selecciona expresamente el jugador correcto
   para cada valoración de agosto. Las filas sin vincular solo las ve el personal;
   los dorsales no se usan como prueba de identidad.
4. Antes de importar diciembre, prueba sin sesión, con dos jugadores y con personal,
   tanto en la aplicación como mediante consultas directas a la API: cada jugador
   debe leer solo sus filas y no poder escribir, cambiar roles ni consultar contraseñas;
   el personal debe poder leer las valoraciones. Revisa también que el resto de la
   aplicación funciona con las cuentas migradas.
5. En «Importar mes», selecciona diciembre de 2026 y pega la tabla completa del
   Excel con su cabecera. Confirma la identidad de cada fila o déjala sin vincular.
   Las filas sin vincular no serán visibles para los jugadores hasta que se revisen.
   Comprueba que la tabla muestra agosto y diciembre y que las celdas sin dato se
   presentan como «—». Volver a importar un mismo mes y dorsal sustituye sus datos.

## Estadísticas de partidos

Para activar las asistencias y tarjetas rojas, ejecuta `estadisticas-asistencias-rojas.sql`
en el editor SQL de Supabase. Las actas antiguas conservan sus datos, pero sus tarjetas
rojas no se pueden deducir de la columna anterior: vuelve a cargar cada PDF y guarda el
partido para extraerlas. Las asistencias se introducen manualmente al crear o editar cada
partido y se conservan al volver a importar su PDF.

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