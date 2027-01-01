# Administración de la plataforma

Se entra en `/plataforma` con correo, clave y un código de 6 dígitos. La sesión vive solo en la
memoria de esa pestaña: cerrar, recargar o salir obliga a ingresar de nuevo. No comparte nada con
la sesión del resto de la app, y la cuenta administradora no tiene locales.

Los datos los protege la base: `is_platform_admin()` exige la doble verificación (`aal2`).

## Modo soporte (SF-7, sin pantalla todavía)
Los tableros del cliente se abren dentro de `/plataforma`, con el cliente de Supabase de
`lib/platform-client.ts`. `has_support_access()` ya mira esa misma sesión, y las rutas de la API
aceptan su token en `Authorization`. No hace falta guardar la sesión en el navegador.

## Si se pierde el celular
1. **Con el dispositivo de respaldo:** entrar con su código, quitar el perdido y sumar otro. La
   pantalla avisa mientras haya uno solo.
2. **Sin ninguno:** quien administra el proyecto de Supabase abre Authentication → Users, elige la
   cuenta y quita sus factores de MFA. El próximo ingreso pide la clave y activa un dispositivo
   nuevo. Antes hay que confirmar por otra vía que el pedido es de esa persona.

## Si alguien olvida su clave
En **Claves olvidadas**, escribir el correo con el que ingresa y mandarle el enlace por WhatsApp. Sirve
una sola vez, vence en 24 horas y generar otro anula el anterior. Antes hay que confirmar que quien lo
pide es esa persona. Al usarlo se cierran todas sus sesiones. Queda registro de quién lo generó y si se
usó. El dueño no puede generarlo: esa persona puede tener acceso a otro cliente. La clave de una cuenta
administradora no se cambia así.
