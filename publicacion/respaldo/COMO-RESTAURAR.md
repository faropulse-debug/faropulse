# Cómo recuperar la base

Hace falta la clave de cifrado de los respaldos. Sin ella el archivo no se puede abrir.

1. Elegí la rama con la fecha que querés recuperar y bajá sus archivos.
2. Verificá y juntá las partes: `sha256sum -c SHA256SUMS && cat copia.gpg.* > copia.gpg`
3. Descifrá: `gpg -d -o copia.dump copia.gpg`
4. Creá un proyecto nuevo de Supabase, vacío. **No restaures encima de PROD.**
5. Cargá la estructura y los datos de la app:
   `pg_restore --no-owner --schema=public --schema=supabase_migrations --clean --if-exists -d "<conexión del proyecto nuevo>" copia.dump`
6. Cargá los usuarios. Supabase ya trae las tablas de `auth`:
   `pg_restore --no-owner --data-only --schema=auth -d "<conexión del proyecto nuevo>" copia.dump`
7. Compará, activá `pg_cron` y su limpieza (migración `20261231000001`), y recién ahí apuntá la app al proyecto nuevo.

La copia tiene `public` (los datos), `auth` (los usuarios) y `supabase_migrations` (qué migraciones hay). No tiene la configuración del panel de Supabase ni las claves de API: un proyecto nuevo trae las suyas.
