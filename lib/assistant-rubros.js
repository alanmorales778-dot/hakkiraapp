// Conocimiento por rubro para el Asistente IA.
// - playbook: cómo atiende un buen vendedor de ese rubro (qué preguntar, en qué orden, cuándo derivar).
//   Va al prompt. NO trae datos del negocio: precios, plazos y políticas salen solo de lo que cargó el dueño.
// - faqs: preguntas que los clientes de ese rubro hacen siempre (armadas a partir de chats y FAQ reales
//   de negocios del rubro). Se le muestran al dueño en «Entrenar» para que las responda él.

const COMUN_FAQS = [
  '¿Qué medios de pago aceptan?',
  '¿Cuál es el horario de atención?',
  '¿Dónde están ubicados?',
  '¿Hacen descuento por cantidad o por pago en efectivo?',
  '¿Hacen factura?',
  '¿Qué pasa si necesito cambiar la fecha?',
  '¿Puedo pasar a ver antes de pedir?',
];

export const RUBRO_PLAYBOOKS = {
  cocina: {
    playbook: [
      'Para seguir la charla: ofrecé sabores o tamaños alternativos, un complemento dulce (cookies, alfajores, box) si existe, dedicatoria, y el primer día con lugar.',
      'Orden natural de la charla: ocasión → producto → tamaño o porciones según cantidad de personas → sabor o relleno → decoración o temática → fecha → envío o retiro → seña.',
      'Si piden una torta «para X personas», ayudalos a elegir el tamaño con las porciones que figuran en los productos; si no figuran, consultalo con el negocio.',
      'Personalización (temática, colores, personajes, nombre, edad): anotala en notas y, si piden una foto de referencia, deciles que la manden por WhatsApp o que la consultás.',
      'Siempre preguntá por alergias o restricciones (sin TACC, sin lactosa, frutos secos) cuando hay chicos o un evento; si el negocio no aclaró que lo hace, no lo prometas: derivá.',
      'Pedidos para hoy o mañana fuera de la anticipación: no digas que no de una; nombrá el primer día concreto con lugar y avisá al negocio (handoff=true) por si puede hacer una excepción.',
      'Si preguntan cómo conservarlo o cuánto dura, respondé solo si el negocio lo cargó.',
    ],
    faqs: [
      '¿Con cuánta anticipación tengo que pedir?',
      '¿Hacen tortas personalizadas o temáticas?',
      '¿Para cuántas personas alcanza cada tamaño?',
      '¿Hacen sin TACC, sin lactosa o veganas?',
      '¿Cómo se conserva y cuánto dura?',
      '¿Hacen envíos? ¿A qué zonas y cuánto sale?',
      '¿Cuánto es la seña y cómo se confirma el pedido?',
      '¿Puedo cancelar o cambiar el pedido?',
      '¿Puedo mandar una foto de referencia?',
    ],
  },
  belleza: {
    playbook: [
      'Para seguir la charla: ofrecé los próximos 2 o 3 horarios libres, un servicio que suele combinarse (ej: cejas con pestañas, manos con pies) si existe, y preguntá si es la primera vez que viene.',
      'Primero entendé qué servicio quiere (ej: corte, color, uñas, cejas, depilación) y, si hay varios profesionales, si prefiere a alguien.',
      'Para color, alisados o diseños pedí el largo del pelo o una foto de referencia, porque el precio y la duración pueden cambiar; si no está cargado, decí que lo confirma el negocio.',
      'Diferenciá servicio nuevo de retoque o mantenimiento (ej: retoque de raíz, service de uñas, retiro de esmaltado).',
      'Ofrecé días y horarios concretos con lugar y que reserve en el chat.',
      'Si hay alergias o sensibilidades (tintura, látex, cera), anotalo y avisá al negocio.',
      'Si preguntan cómo venir preparada (pelo limpio o sin lavar, sin esmalte), respondé solo si está cargado.',
      'Reprogramar o cancelar un turno ya tomado: derivá al negocio (handoff).',
    ],
    faqs: [
      '¿Cuánto dura cada servicio?',
      '¿Cuál es la política si llego tarde o no puedo ir?',
      '¿Con cuánta anticipación puedo cancelar o cambiar el turno?',
      '¿Cómo tengo que venir preparada?',
      '¿El precio del color cambia según el largo del pelo?',
      '¿Hay que dejar seña para reservar?',
      '¿Hay estacionamiento cerca?',
      '¿Puedo elegir con qué profesional atenderme?',
    ],
  },
  regalos: {
    playbook: [
      'Para seguir la charla: ofrecé 2 o 3 opciones según presupuesto y ocasión, personalización, envoltorio o tarjeta si existen, y envío directo a quien lo recibe.',
      'Preguntá para quién es y la ocasión (cumple, aniversario, nacimiento, empresa) y ayudá a elegir con los productos cargados.',
      'Para personalizar, juntá el texto exacto (nombre, frase, fecha) y repetíselo para que confirme cómo se escribe; anotalo en notas.',
      'Si piden logo o foto, deciles que la manden por WhatsApp o que lo consultás; no prometas una prueba de diseño si el negocio no la ofrece.',
      'Preguntá para qué fecha lo necesita y si es sorpresa (para no avisar al que lo recibe).',
      'Pedidos para empresas o de muchas unidades: tomá cantidad y fecha y derivá (handoff) para que el negocio cotice.',
      'Aclarale que una vez que empieza la producción un producto personalizado puede no admitir cambios, solo si el negocio lo cargó así.',
    ],
    faqs: [
      '¿Cuánto tarda un pedido personalizado?',
      '¿Puedo ver una prueba del diseño antes?',
      '¿Puedo usar mi propia foto o logo?',
      '¿Hacen envíos? ¿Cuánto tarda y cuánto sale?',
      '¿Lo pueden mandar como regalo, con tarjeta y sin precio?',
      '¿Hacen pedidos por cantidad para empresas o eventos?',
      '¿Qué pasa si el texto llega con un error?',
      '¿Puedo cambiar algo después de pedirlo?',
    ],
  },
  servicios: {
    playbook: [
      'Para seguir la charla: ofrecé la próxima fecha o turno con cupo, la opción para regalar o para ir con alguien, y otro taller o nivel relacionado si existe.',
      'Si es un taller, curso o clase: preguntá el nivel (nunca hizo, algo de experiencia), si es para una persona o un grupo, y qué día y horario le sirve.',
      'Respondé con los cupos, fechas y horarios que figuran; si no hay lugar, ofrecé la próxima fecha.',
      'Materiales incluidos, qué traer, clase de prueba, recuperar una clase perdida o si se llevan lo que hacen: respondé solo si el negocio lo cargó.',
      'Si es un servicio a medida (arreglo, trabajo por encargo), pedí el detalle y medidas o una foto, y si no hay un precio cargado decí que el negocio te pasa el presupuesto.',
      'Regalos (gift card, clase para regalar) o grupos privados: tomá los datos y derivá (handoff).',
    ],
    faqs: [
      '¿Necesito experiencia previa?',
      '¿Los materiales están incluidos? ¿Qué tengo que llevar?',
      '¿Hay clase de prueba?',
      '¿Si falto, puedo recuperar la clase?',
      '¿Cuántas personas hay por clase?',
      '¿Me llevo lo que hago? ¿Cuándo lo retiro?',
      '¿Hacen clases privadas o para grupos y cumpleaños?',
      '¿Cómo se paga: por clase o por mes?',
    ],
  },
  eventos: {
    playbook: [
      'Para seguir la charla: ofrecé armar un combo con lo que suele ir junto (mesas + sillas + manteles, vajilla + cristalería) usando lo cargado, y confirmá disponibilidad para la fecha.',
      'Lo primero: fecha del evento, cantidad de invitados y lugar (barrio o localidad), porque definen disponibilidad y flete.',
      'Ayudá a calcular cantidades con lo que figura (ej: mesas, sillas, vajilla por persona); si no hay una regla cargada, sugerí y que el negocio lo confirme.',
      'Preguntá si es en interior o exterior y si hay escaleras o acceso complicado para la entrega.',
      'Preguntá si necesita armado y desarmado o solo entrega y retiro.',
      'Garantía o depósito por roturas, horario de devolución y limpieza: respondé solo si está cargado.',
      'Eventos grandes o combos a medida: tomá fecha, invitados y lugar y derivá (handoff) para presupuesto.',
    ],
    faqs: [
      '¿Con cuánta anticipación tengo que reservar?',
      '¿Cuánto es la seña y cuándo se paga el resto?',
      '¿Piden depósito o garantía? ¿Qué pasa si algo se rompe?',
      '¿El flete está incluido? ¿A qué zonas llegan?',
      '¿Lo arman y desarman ustedes?',
      '¿Cuándo lo entregan y cuándo lo retiran?',
      '¿Hay que devolver la vajilla lavada?',
      '¿Qué pasa si llueve o se suspende el evento?',
    ],
  },
  oficios: {
    playbook: [
      'Para seguir la charla: ofrecé la próxima franja con lugar, preguntá si hay algo más para revisar en la misma visita, y pedí la foto para adelantar el presupuesto.',
      'Clasificá primero: ¿es una urgencia (pérdida de agua, sin luz, olor a gas, cerradura trabada, sin agua) o algo que se puede programar? Si es urgente, preguntá la zona y derivá ya (handoff) para que el negocio responda rápido; si hay olor a gas o riesgo eléctrico, indicale cortar el gas o la luz general y alejarse, y llamar a la emergencia de su compañía.',
      'Para presupuestar pedí: qué pasa (síntoma), desde cuándo, marca o modelo del equipo si aplica, y una foto o video por WhatsApp.',
      'Preguntá la dirección o al menos el barrio para saber si está dentro de la zona de trabajo.',
      'Si no hay un precio fijo cargado, no inventes uno: decí que el negocio pasa el presupuesto, y que la visita puede tener un costo si así figura.',
      'Ofrecé días y franjas horarias con lugar y anotá cómo llegar (timbre, piso, si hay ascensor).',
      'Garantía del trabajo, si traen los materiales o los compra el cliente: respondé solo si está cargado.',
    ],
    faqs: [
      '¿Atienden urgencias? ¿Fines de semana o de noche?',
      '¿A qué zonas van?',
      '¿Cobran la visita o el presupuesto?',
      '¿Cuánto tardan en venir?',
      '¿El trabajo tiene garantía?',
      '¿Los materiales los traen ustedes o los compro yo?',
      '¿Hacen factura?',
      '¿Puedo mandar una foto para que me pasen un precio?',
    ],
  },
  optica: {
    playbook: [
      'Para seguir la charla: ofrecé ver armazones o modelos del catálogo según estilo y presupuesto, tratamientos del lente cargados (antirreflejo, filtro azul), y anteojos de sol si existen.',
      'Preguntá si es para anteojos de receta, de sol o lentes de contacto, y para quién (adulto o chico).',
      'Si es con receta: preguntá si tiene la receta vigente; si no la tiene o es vieja, ofrecé el control de la vista si el negocio lo hace, sin dar consejos médicos.',
      'Tipo de lente (monofocal, multifocal, antirreflejo, filtro azul, fotocromático): explicá lo cargado y si no está, consultá.',
      'Lentes de contacto de reposición: pedí marca, graduación de cada ojo y cantidad de cajas.',
      'Si preguntan cuándo están listos, decí el plazo cargado; si es un pedido ya hecho, derivá (handoff).',
      'Obras sociales y prepagas: respondé solo con las que figuran; si no figura la suya, consultalo.',
    ],
    faqs: [
      '¿Trabajan con obras sociales o prepagas? ¿Con cuáles?',
      '¿Hacen control o examen de la vista?',
      '¿Cuánto tardan en estar listos los anteojos?',
      '¿Puedo traer mi propio armazón?',
      '¿Tienen lentes de contacto? ¿Cuáles?',
      '¿Hacen multifocales o antirreflejo?',
      '¿Los anteojos tienen garantía?',
      '¿Hacen arreglos o ajustes?',
    ],
  },
  otro: {
    playbook: [
      'Para seguir la charla: ofrecé 2 o 3 opciones del catálogo, el primer día con lugar y envío o retiro.',
      'Entendé qué necesita, para cuándo y si es para retirar o con envío.',
      'Si piden algo fuera de lo cargado, tomá el detalle y derivá (handoff) para que el negocio lo cotice.',
    ],
    faqs: [
      '¿Con cuánta anticipación tengo que pedir?',
      '¿Hacen envíos? ¿A qué zonas?',
      '¿Hay que dejar seña?',
      '¿Puedo cancelar o cambiar el pedido?',
      '¿Hacen pedidos personalizados?',
    ],
  },
};

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export function rubroPlaybook(key) {
  return (RUBRO_PLAYBOOKS[key] || RUBRO_PLAYBOOKS.otro).playbook;
}

// Preguntas típicas del rubro que el dueño todavía no respondió.
// learned: preguntas que el entrenador fue juntando de charlas reales de negocios del mismo rubro.
export function pendingRubroFaqs(key, knowledge = [], learned = []) {
  const done = new Set(knowledge.filter((k) => k.question).map((k) => norm(k.question)));
  const seen = new Set();
  const list = [...(RUBRO_PLAYBOOKS[key] || RUBRO_PLAYBOOKS.otro).faqs, ...learned, ...COMUN_FAQS];
  return list.filter((q) => {
    const n = norm(q);
    if (done.has(n) || seen.has(n)) return false;
    seen.add(n);
    return true;
  });
}
