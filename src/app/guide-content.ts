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
      { title: 'Ir a otra sección', detail: 'Usa los accesos rápidos o el menú (a la izquierda en computadora, abajo en el teléfono).', css: '.shortcuts' },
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
