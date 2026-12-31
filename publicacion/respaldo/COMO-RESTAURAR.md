# Cómo recuperar la base

Hace falta la clave de cifrado de los respaldos (sin ella el archivo no se puede abrir) y una computadora con Docker. Son los mismos pasos que se ensayan en cada respaldo.

1. Bajá los archivos de la rama con la fecha que querés recuperar y parate en esa carpeta.
2. Verificá, juntá y descifrá. Pide la clave:
   `sha256sum -c SHA256SUMS && cat copia.gpg.* | gpg -d | tar -x`
3. Creá un proyecto nuevo de Supabase, vacío. **Nunca encima de PROD:** el script se niega si hay tablas.
4. En ese proyecto, "Connect" → "Session pooler" tiene los datos de conexión. Con ellos:
   ```
   source imagen.sh
   docker run --rm -it -v "$PWD:/copia" -e PGHOST=<host> -e PGPORT=5432 -e PGDATABASE=postgres \
     -e PGUSER=postgres.<proyecto> -e PGPASSWORD=<clave> -e PGSSLMODE=require -e DETALLE=default \
     --entrypoint bash "$IMAGEN" /copia/restaurar.sh /copia
   ```
   Entra todo o no cambia nada: si falla, se puede repetir.
5. Apuntá la app al proyecto nuevo (URL y claves de API) y borrá los archivos descifrados.

La copia trae los datos, los usuarios con sus contraseñas, la estructura, los permisos, las tareas programadas y el registro de migraciones. No trae la configuración del panel de Supabase (correos, límites de sesión) ni las claves de API: el proyecto nuevo tiene las suyas.
