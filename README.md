# FIHNEC

Aplicación de gestión de capítulos y avances en Angular 22, PrimeNG 22 y Supabase. El diseño parte del prototipo incluido en el repositorio. El emblema procede de [FIHNEC América Latina](https://fihnec.com/logo-fihnec-2025.png).

## Desarrollo local

Requiere Node.js 24 y npm.

```bash
npm ci
npm start
```

Abre `http://localhost:4200`. `npm run build` genera el sitio estático en `dist/fihnec/browser`.

La aplicación apunta a `supabase-fihnec` por defecto, mediante su URL y clave publicable. Para conectar un proyecto distinto, copia `.env.example` a `.env.local` y configura `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY`. El navegador usa la sesión de cada persona, sujeta a las políticas de seguridad por fila. Las claves administrativas pertenecen únicamente a Supabase o a un backend autorizado.

## Acceso inicial

1. Crea o invita a la persona en **Authentication → Users** del proyecto Supabase.
2. Crea el capítulo o avance en `fihnec_organizacion`, con tipo `capitulo` o `avance`. Si el capítulo ya lleva una secuencia, establece `numero_evento_inicial` antes del primer evento registrado.
3. Crea el perfil en `fihnec_sys_usuario` con el UUID de Auth, el nombre y el correo.
4. Vincula el UUID del perfil con `org_id` en `fihnec_sys_usuario_org`. Marca `activo` y los permisos aplicables. `es_admin` da acceso a Configuración. `gestiona_membresia` habilita Membresía y Eventos. `gestiona_eventos` habilita Eventos.

Configuración permite editar el capítulo, registrar integrantes de junta y consultar las asignaciones. El administrador global también puede crear cuentas, asignarlas y cambiar permisos en la pestaña **Usuarios**; los pasos anteriores quedan para el primer acceso. El repositorio contiene las migraciones de estructura y de operaciones de cierre de reunión y equipo de servicio.

Las migraciones se aplican mediante el editor SQL del proyecto `supabase-fihnec`. Si se adopta Supabase CLI para futuras migraciones, registra primero las versiones ya aplicadas en el historial remoto.

El administrador global puede crear capítulos y avances desde **Administración de organizaciones**, configurar sus datos y acceder a sus módulos operativos. El permiso está vinculado al UUID de su cuenta de Supabase Auth.

## Gestión de usuarios

Para habilitarla en un proyecto Supabase:

1. Ejecuta `supabase/migrations/20261127000000_fihnec_usuarios_admin.sql` en el editor SQL.
2. Despliega la Edge Function `fihnec-crear-usuario` (`supabase/functions/fihnec-crear-usuario/index.ts`) con **Verify JWT** activado. Si cambia el dominio de la aplicación, actualiza `ALLOWED_ORIGINS`.
3. Configura un SMTP propio en **Authentication**: [el correo incluido de Supabase solo envía a miembros del equipo](https://supabase.com/docs/guides/auth/auth-smtp).

Las cuentas nuevas se crean sin contraseña. Cada persona la define con **Recuperar contraseña**.

## Cargos y precios

Aplica `supabase/migrations/20261128000000_fihnec_cargos_y_precios.sql` **antes** de publicar la versión que usa precios. Define los cargos de la junta directiva y agrega por organización el precio de la cena, la cuota de membresía y el aporte a la nacional (**Configuración → Organización**).

## Membresía y alimentos

Aplica `supabase/migrations/20261129000000_fihnec_membresia_y_cenas.sql` antes de publicar. La lista de membresía se marca en **Membresía → Miembros**; el año va de octubre a septiembre y el aporte nacional se registra en el año en que inicia el periodo. Cada pago y cada reunión guardan el precio vigente; los registros sin precio guardado se calculan con el actual.

## Equipo de servicio y eventos especiales

Aplica `supabase/migrations/20261130000000_fihnec_equipo_y_eventos.sql` antes de publicar. En reuniones, la organización visitante se elige entre las organizaciones activas o se escribe. Los eventos especiales piden monto por persona; el **levantamiento** registra entradas y abonos, y el estado de pago se calcula a partir de ellos.

## Visitas programadas

Aplica en orden las migraciones de Visitas hasta `supabase/migrations/20261201000005_fihnec_visitas_coordinacion.sql`. En **Visitas**, el administrador elige el capítulo o avance de destino, indica su fecha y hora local, y anota el nombre y teléfono del contacto. Para entrar desde una organización inactiva, abre **Mis organizaciones → Abrir agenda de visitas**.

En el calendario, usa **Salientes** o **Recibidas** para ver lo programado. El origen puede guardar una visita sin asistentes y completar la lista más tarde con **Editar asistentes**. Los días con alguna visita de menos de dos asistentes llevan una marca roja. Los días cuyas visitas tienen de dos a diez asistentes llevan una marca verde.

La agenda requiere conexión y se puede usar antes o después de abrir una reunión. Las marcas de asistencia que se generaron con versiones anteriores se conservan.

## Rifas

Aplica `supabase/migrations/20261201000001_fihnec_rifas.sql` antes de publicar. En **Rifas**, los administradores del capítulo pueden registrar el premio, su foto, el precio por número y la fecha y hora del sorteo. Cada rifa tiene números del 1 al 100. Al elegir un número se registra el nombre, el teléfono y el estado del pago. La foto se guarda en un bucket privado y el módulo requiere conexión.

## SAEL

Aplica `supabase/migrations/20261201000002_fihnec_sael.sql` antes de publicar. En **SAEL**, los administradores del capítulo programan convocatorias de nivel 1, 2, 3 o 4 con fecha, lugar y cupos. Para consultar la lista se elige el nivel y la convocatoria. Cada inscripción usa un cupo y, al retirar a una persona, el cupo vuelve a estar disponible. El módulo requiere conexión.

## Contabilidad

Aplica `supabase/migrations/20261201000006_fihnec_contabilidad.sql` después de las migraciones de Rifas y SAEL. En **Contabilidad**, el administrador de un capítulo activo abre su caja con el saldo al inicio de una fecha. A partir de esa fecha se incluyen los cobros y reversiones de rifas registrados. Al instalar el módulo se recuperan de Rifas los números que ya figuran como pagados con su fecha de cobro. Los cambios de estado previos a la instalación que ya no figuran en Rifas no se pueden reconstruir.

Registra los ingresos y gastos al cobrar o pagar. Para SAEL, elige **Registrar gasto → Pagos de SAEL** y selecciona la convocatoria. Cambia el estado del número desde **Rifas** para registrar su cobro o reversión. Los movimientos registrados manualmente se pueden anular y quedan visibles en el libro. El saldo se calcula en Supabase como capital inicial más ingresos netos menos gastos.

## Reportes

Aplica `supabase/migrations/20261201000007_fihnec_reportes.sql` después de las migraciones de Visitas. En **Reportes**, los administradores eligen un año completo o un mes. El apartado compara las primeras llegadas a reuniones regulares y eventos especiales, muestra visitas recibidas y salientes por capítulo o avance, y permite consultar las salidas de cada miembro y sus destinos. Los datos se pueden exportar en Excel o PDF.

Las primeras llegadas usan **Primera vez** con asistencia o ingreso confirmado. Cada tipo de reunión se cuenta por separado. En eventos especiales las inscripciones sin vínculo a un miembro cuentan por registro con ingreso confirmado. Para las visitas, usa **Visitas → Confirmar realizada** con la fecha real. En **Salientes → Confirmar realizada** o **Editar realización**, selecciona los miembros que fueron. Los nombres previstos de la agenda siguen disponibles para consulta. Las visitas históricas sin confirmación se pueden registrar desde la misma agenda.

## Filtros

Membresía permite filtrar por membresía, estado, tipo y padrino; Pagos añade la cuota del mes elegido y el aporte nacional. Asistencia filtra por marca, miembros o visitantes y tipo, con varias opciones a la vez, y la selección queda guardada por usuario (en su cuenta y en el equipo); los inscritos de eventos, por pago, quiénes, forma de pago e ingreso. Los reportes exportan la lista filtrada e indican los filtros usados.

## Uso sin conexión

La aplicación se puede abrir sin internet (service worker, solo en la versión publicada). Antes del evento, con señal, usa **Preparar para usar sin conexión** en la organización. Sin señal se puede consultar lo descargado, marcar asistencia y cenas, registrar visitantes y marcar el ingreso a eventos especiales; los cambios quedan en el equipo (IndexedDB) y se envían al volver la conexión. Lo que el servidor rechaza queda en **Por revisar**. Abrir o cerrar reuniones, inscribir, cobrar y el resto de pantallas necesitan internet. Al salir se borra la copia local; los cambios sin enviar se conservan. No requiere migraciones.

## Diseño y accesibilidad

La interfaz usa azul marino y dorado, con Atkinson Hyperlegible Next y Bricolage Grotesque (Google Fonts). En teléfono los módulos quedan en una barra inferior. **Inicio** resume la reunión vigente; en membresía, "Debe N meses" cuenta los meses sin pago desde octubre hasta el mes actual, incluido. Las preferencias de cada persona se describen en **Apariencia**.

## Apariencia

El botón **Letra y colores** permite a cada persona elegir la escala (90 a 150 %) y el tema (claro, oscuro o automático). La preferencia se guarda en los metadatos de su cuenta y en el dispositivo; no requiere migración.

## Ayuda para usuarios nuevos

Cada pantalla abre una guía por pasos la primera vez; "Muéstrame" resalta el botón de cada paso y "Ayuda" la vuelve a abrir. Lo ya visto se guarda en los metadatos de la cuenta y en el dispositivo. Los textos están en `src/app/guide-content.ts`: si cambia el nombre de un botón, hay que actualizarlo ahí.

## Importar miembros y pagos

Abre **Membresía → Importar Excel** dentro de la organización de destino. Selecciona **Miembros** o **Cuotas y aportes nacionales** y descarga la plantilla correspondiente. Completa la hoja desde la fila 2, conserva los encabezados y revisa la vista previa antes de confirmar. Se admiten archivos `.xlsx` de hasta 5 MB y 1000 filas.

Importa primero los miembros. La aplicación acepta la plantilla y el formato del Excel del capítulo con el encabezado `No Clasif` y `Nombre y Apellidos`. En ese formato, lee la tabla principal y solicita cuáles tipos se marcan como activos. La columna `Membresia` del Excel del capítulo queda fuera del importador de fichas.

El celular es opcional. La importación cruza las fichas por celular o por nombre y fecha de ingreso dentro de la organización. Si las dos claves apuntan a personas distintas, reporta la fila. La cédula se conserva como dato de la ficha. En **Membresía → Miembros** se calculan los días y el resumen desde la fecha de ingreso, en la zona horaria de la organización.

Para pagos, usa `Mensual` con un mes del 1 al 12 o `Nacional` con el mes vacío. Incluye la fecha de pago cuando el estado sea `Pagado`. La plantilla de pagos identifica al miembro por celular. Si el miembro no tiene celular, puedes registrar sus pagos en su ficha desde **Membresía → Pagos**. Si una fila falla, se revierte el archivo completo.

## Publicación en Vercel

1. Importa este repositorio como proyecto de Vercel con raíz en este directorio. `vercel.json` define Angular, la compilación, el directorio de salida y las rutas para abrir enlaces directos.
2. Configura `PRIMEUI_LICENSE_KEY` en las variables de entorno del proyecto. [PrimeNG 22 requiere una clave de PrimeUI](https://primeng.dev/installation). Para usar un proyecto Supabase distinto del predeterminado, agrega sus dos variables publicables.
3. En **Supabase → Authentication → URL Configuration**, configura el dominio publicado como **Site URL** y agrega `https://tu-dominio/recuperar` a las rutas de redirección permitidas. Para probar recuperación en desarrollo, agrega `http://localhost:4200/recuperar`.
4. Publica y prueba con una cuenta asignada. Comprueba inicio y cierre de sesión, los módulos habilitados por su rol y la recuperación de contraseña.

La recuperación usa el flujo PKCE de Supabase. Abre el enlace desde el mismo navegador en el que solicitaste el correo.
