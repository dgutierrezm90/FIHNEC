// Textos de la ayuda. Los nombres entre comillas deben coincidir con los botones de cada pantalla:
// "Muéstrame" los busca por ese texto (show) o por un selector (css).
export interface GuideStep { title: string; detail: string; show?: string; css?: string; adminOnly?: boolean }
export interface GuideTopic { name: string; intro: string; steps: GuideStep[] }

export const GUIDES: Record<string, GuideTopic> = {
  organizaciones: {
    name: 'Mis organizaciones', intro: 'Aquí eliges el capítulo o avance en el que vas a trabajar.',
    steps: [
      { title: 'Entrar a una organización', detail: 'Toca "Abrir" en la que quieras usar.', show: 'Abrir' },
      { title: 'Crear una organización', detail: 'Toca "Nueva organización", completa los datos y toca "Crear organización".', show: 'Nueva organización', adminOnly: true },
      { title: 'Cambiar sus datos', detail: 'Toca "Configurar" para editar datos, precios, junta directiva y usuarios.', show: 'Configurar', adminOnly: true }
    ]
  },
  inicio: {
    name: 'Inicio', intro: 'Es el resumen de tu organización. Desde aquí llegas a todo.',
    steps: [
      { title: 'Tomar asistencia', detail: 'El recuadro azul muestra la reunión. Toca su botón para ir a Asistencia.', css: '.hero a' },
      { title: 'Ir a otra sección', detail: 'Usa los accesos rápidos o el menú (a la izquierda en computadora, abajo en el teléfono; allí "Más" muestra el resto).', css: '.shortcuts' },
      { title: 'Letra más grande o colores', detail: 'Toca "Letra y colores" (en el teléfono, "Letra", arriba). Tu elección se guarda en tu cuenta.' },
      { title: 'Reunión sin internet', detail: 'Antes de salir, toca "Preparar para usar sin conexión" en cada equipo que vayas a usar.', show: 'Preparar para usar sin conexión' }
    ]
  },
  asistencia: {
    name: 'Asistencia', intro: 'Aquí se anota quién llegó y quién cena. Cada marca se guarda sola.',
    steps: [
      { title: 'Abrir la reunión', detail: 'Si todavía no está abierta, revisa la fecha y toca "Abrir reunión". Solo se puede marcar con la reunión abierta.', show: 'Abrir reunión' },
      { title: 'Marcar a una persona', detail: 'Toca "Asiste", "Cena" o "Primera vez". Para quitar una marca, tócala otra vez.', css: '.person .toggles' },
      { title: 'Buscar a alguien', detail: 'Escribe el nombre o el celular en el buscador.', css: 'input[type="search"]' },
      { title: 'Agregar un visitante', detail: 'Toca "Registrar visitante", escribe el nombre y toca "Guardar asistencia".', show: 'Registrar visitante' },
      { title: 'Equipo de servicio', detail: 'Al final de la pantalla, toca "Editar equipo", elige las personas y toca "Guardar equipo".', show: 'Editar equipo' },
      { title: 'Cerrar la reunión', detail: 'Al terminar, toca "Cerrar reunión" y luego "Confirmar cierre". Después solo se puede consultar.', show: 'Cerrar reunión' },
      { title: 'Ver reuniones anteriores', detail: 'Toca "Historial" y elige la reunión.', show: 'Historial' }
    ]
  },
  membresia: {
    name: 'Membresía', intro: 'Aquí están los miembros, quiénes forman parte de la membresía y sus pagos.',
    steps: [
      { title: 'Agregar una persona', detail: 'Toca "Nuevo ingreso", completa la ficha y toca "Incorporar".', show: 'Nuevo ingreso' },
      { title: 'Corregir sus datos', detail: 'Toca "Miembros", luego "Editar" junto a la persona y al final "Guardar ficha".', show: 'Miembros' },
      { title: 'Ponerla en la membresía', detail: 'En "Miembros", marca la casilla de membresía. Quitarla no borra sus pagos.', show: 'Miembros' },
      { title: 'Registrar un pago', detail: 'En "Pagos", toca el mes de la persona, marca "Pagado" y toca "Guardar pago".', css: '.member .months' },
      { title: 'Aporte nacional', detail: 'Toca el botón "Nacional" de la persona, marca "Pagado" y guarda.', css: '.member header button' },
      { title: 'Corregir un pago', detail: 'Toca el mismo mes, quita la marca "Pagado" y guarda.' },
      { title: 'Cargar o descargar listas', detail: '"Importar Excel" carga varias personas a la vez; "Exportar" baja la lista en Excel o PDF.', show: 'Importar Excel' }
    ]
  },
  eventos: {
    name: 'Eventos especiales', intro: 'Aquí se programan eventos, se anota a las personas y se marca quién entra.',
    steps: [
      { title: 'Crear un evento', detail: 'Toca "Nuevo evento", indica nombre, fecha, cupos y monto por persona, y toca "Guardar evento".', show: 'Nuevo evento' },
      { title: 'Editar o abrir el evento', detail: 'En "Detalle" están "Editar evento", "Abrir evento" y la pancarta.', show: 'Detalle' },
      { title: 'Inscribir a una persona', detail: 'En "Levantamiento", toca "Inscribir", indica entradas y abono, y toca "Guardar inscripción".', show: 'Inscribir' },
      { title: 'Cambiar o saldar', detail: 'Junto a cada inscrito: "Editar" cambia sus datos y "Saldar" registra lo que falta por pagar.', css: '.admin-list li' },
      { title: 'Marcar la entrada el día del evento', detail: 'Toca "Ingreso" y marca "Ingresó". El evento debe estar abierto.', show: 'Ingreso' },
      { title: 'Programa del evento', detail: 'Al final, toca "Editar programa" para maestro de ceremonias, visión y testimonios.', show: 'Editar programa' }
    ]
  },
  visitas: {
    name: 'Visitas', intro: 'Coordina visitas entre capítulos y avances, activos o inactivos.',
    steps: [
      { title: 'Programar una visita', detail: 'Toca "Programar visita", elige el destino e indica la fecha, la hora, el nombre y el teléfono del contacto.', show: 'Programar visita' },
      { title: 'Completar la lista', detail: 'Puedes guardar sin asistentes y usar "Editar asistentes" para completar la lista. Hasta que haya al menos dos, el calendario marca la visita en rojo.' },
      { title: 'Consultar la agenda', detail: 'Elige "Salientes" o "Recibidas" y toca un día marcado en el calendario. Toca "Ver todas" para ver toda la agenda.' },
      { title: 'Confirmar una visita', detail: 'Toca "Confirmar realizada" e indica la fecha real. En Salientes, agrega los miembros que fueron para que sus salidas se incluyan en Reportes.', show: 'Confirmar realizada' }
    ]
  },
  rifas: {
    name: 'Rifas', intro: 'Aquí registras los números y sus pagos por rifa.',
    steps: [
      { title: 'Crear una rifa', detail: 'Toca "Nueva rifa" e indica el premio, su foto, el precio por número y la fecha y hora del sorteo.', show: 'Nueva rifa' },
      { title: 'Asignar un número', detail: 'Toca un número disponible, escribe el nombre y el teléfono de la persona y toca "Guardar número".', css: '.ticket-grid' },
      { title: 'Registrar el pago', detail: 'Vuelve a tocar el número, cambia el estado a "Pagado" y guarda.' }
    ]
  },
  sael: {
    name: 'SAEL', intro: 'Aquí programas las convocatorias y llevas las listas de inscritos del capítulo.',
    steps: [
      { title: 'Programar una convocatoria', detail: 'Toca "Programar SAEL" e indica el nivel, la fecha, el lugar y los cupos del capítulo.', show: 'Programar SAEL' },
      { title: 'Elegir nivel y convocatoria', detail: 'Filtra por nivel y selecciona la convocatoria que deseas consultar.', css: 'fihnec-sael .toolbar select' },
      { title: 'Inscribir a una persona', detail: 'Escribe su nombre completo y toca "Inscribir persona". Si necesitas liberar un cupo, retira a la persona de la lista.', show: 'Inscribir persona' }
    ]
  },
  contabilidad: {
    name: 'Contabilidad', intro: 'Aquí puedes consultar el saldo y los movimientos de caja del capítulo.',
    steps: [
      { title: 'Abrir caja', detail: 'Indica la fecha de apertura y el dinero disponible al comienzo de ese día. Toca "Abrir caja".', show: 'Abrir caja' },
      { title: 'Registrar dinero recibido', detail: 'Toca "Registrar ingreso" y anota la categoría, la fecha, el monto y el concepto. Los números cobrados se registran desde Rifas.', show: 'Registrar ingreso' },
      { title: 'Registrar pagos', detail: 'Toca "Registrar gasto". Para un pago de SAEL, elige "Pagos de SAEL" y su convocatoria.', show: 'Registrar gasto' },
      { title: 'Consultar los movimientos', detail: 'El saldo suma el capital inicial y los ingresos, y resta los gastos. Usa "Actualizar libro" para consultar el último saldo.', show: 'Actualizar libro' }
    ]
  },
  reportes: {
    name: 'Reportes', intro: 'Consulta las primeras llegadas y el historial de visitas y salidas.',
    steps: [
      { title: 'Elegir el periodo', detail: 'Indica un año y selecciona un mes o "Todo el año". Toca "Consultar".', show: 'Consultar' },
      { title: 'Ver los gráficos', detail: 'Elige "Primeras llegadas", "Visitas por organización" o "Salidas por miembro".', show: 'Primeras llegadas' },
      { title: 'Ver los destinos de un miembro', detail: 'En "Salidas por miembro", elige un nombre para ver a qué capítulos o avances fue.', show: 'Salidas por miembro' }
    ]
  },
  configuracion: {
    name: 'Configuración', intro: 'Datos de la organización, precios, junta directiva y usuarios.',
    steps: [
      { title: 'Datos y precios', detail: 'En "Organización", cambia los datos, el precio de la cena, la cuota y el aporte, y toca "Guardar organización".', show: 'Organización' },
      { title: 'Junta directiva', detail: 'Toca "Junta directiva", elige miembro, cargo y año, y toca "Guardar integrante". Para cambiarlo, toca "Editar".', show: 'Junta directiva' },
      { title: 'Dar acceso a una persona', detail: 'Toca "Usuarios", escribe su correo, marca sus permisos y toca "Guardar usuario". Lo hace el administrador global.', show: 'Usuarios' },
      { title: 'Primera vez de un usuario', detail: 'Una cuenta nueva define su contraseña con "Recuperar contraseña" en la pantalla de ingreso.' }
    ]
  }
};
