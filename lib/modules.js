// Precios de fábrica. Los que valen son los de la tabla platform_modules (Admin → Módulos y precios,
// ver lib/plan-catalog.js); estos se usan solo si la base no responde.
// Marketing IA, el Asistente IA y el Radar se pueden contratar solos (sin la Base) o sumados a los demás módulos.
export const PRICES = { base: 15000, costs: 9000, whatsapp: 25000, recurring: 9000, marketing: 29000, asistente: 29000, radar: 15000 };

// Todos los módulos, en el orden en que se muestran. flag = columna de subscriptions; needsBase = no anda sin la Base.
export const MODULES = [
  { key: 'base', flag: 'has_base', label: 'Base', desc: 'Agenda, pedidos online, señas, clientes y catálogo' },
  { key: 'costs', flag: 'has_costs', label: 'Costos y producción', desc: 'Recetas, precio mínimo, producción y rentabilidad', needsBase: true },
  { key: 'recurring', flag: 'has_recurring', label: 'Pedidos recurrentes', desc: 'Suscripciones semanales de los clientes', needsBase: true },
  { key: 'whatsapp', flag: 'has_whatsapp', label: 'Bot de WhatsApp', desc: 'Toma pedidos por WhatsApp', needsBase: true },
  { key: 'marketing', flag: 'has_marketing', label: 'Marketing IA', desc: 'Publicaciones, reels y kits de venta' },
  { key: 'asistente', flag: 'has_assistant', label: 'Asistente IA', desc: 'Chat en el catálogo que atiende 24 h' },
  { key: 'radar', flag: 'has_radar', label: 'Radar de oportunidades', desc: 'Qué vender y dónde comprar más barato' },
];

export const DEFAULT_CATALOG = Object.fromEntries(MODULES.map((m) => [m.key, { price: PRICES[m.key], visible: true }]));

// Límites del Agente de Marketing por mes calendario.
export const MARKETING_LIMITS = { pieces: 60, kits: 10, perDay: 25 };

// Límites del Asistente IA: conversaciones por mes calendario (sin contar las de prueba) y mensajes por charla.
export const ASSISTANT_LIMITS = { conversations: 300, perConversation: 30, trialConversations: 50 };

// Excepción de un negocio para un módulo (subscriptions.module_overrides):
// mode 'visible' = se lo ofrecemos aunque no esté a la venta; 'free' = lo usa sin cargo; 'hidden' = no lo ve.
// price = precio especial por mes para ese negocio.
export function overrideOf(sub, key) {
  const o = sub?.module_overrides?.[key];
  const price = Number(o?.price);
  return { mode: ['visible', 'free', 'hidden'].includes(o?.mode) ? o.mode : '', price: Number.isInteger(price) && price > 0 ? price : null };
}

// ¿Lo tiene dentro de un plan activo? Las suscripciones viejas no tienen has_base: cuentan como Base contratada.
export function paysModule(sub, key) {
  if (sub?.status !== 'active') return false;
  if (key === 'base') return sub.has_base !== false;
  return !!sub[MODULES.find((m) => m.key === key).flag];
}

// Qué se le ofrece a un negocio y a qué precio: { key: { price, listPrice, free, offered } }.
export function offersFor(sub, catalog = DEFAULT_CATALOG) {
  return Object.fromEntries(MODULES.map(({ key }) => {
    const o = overrideOf(sub, key);
    const general = catalog[key] || DEFAULT_CATALOG[key];
    const free = o.mode === 'free';
    const offered = !free && o.mode !== 'hidden' && (o.mode === 'visible' || general.visible !== false);
    return [key, { price: o.price ?? general.price, listPrice: general.price, free, offered }];
  }));
}

// Nombres de lo que tiene contratado (para Plan y los mails).
export function planNames(sub) {
  const base = sub.has_base !== false || overrideOf(sub, 'base').mode === 'free';
  return MODULES.filter((m) => (m.key === 'base' ? sub.has_base !== false : !!sub[m.flag] && (!m.needsBase || base))).map((m) => m.label);
}

// Arma el cobro a partir de lo que eligió el dueño. Solo cobra lo que se le ofrece: lo que va sin cargo
// no suma y no queda como contratado, y lo oculto se ignora aunque venga en el formulario.
export function quotePlan(sub, catalog, { onlyAgents, wanted }) {
  const offers = offersFor(sub, catalog);
  if (!onlyAgents && !offers.base.offered && !offers.base.free) return { error: 'Ese plan no está disponible para tu cuenta.' };
  const chosen = MODULES.filter((m) => {
    if (!offers[m.key].offered) return false;
    if (m.key === 'base') return !onlyAgents;
    return (!m.needsBase || !onlyAgents) && !!wanted[m.key];
  });
  if (!chosen.length) return { error: onlyAgents ? 'Elegí al menos un agente de IA.' : 'No hay nada para pagar: elegí un módulo para sumar.' };
  return {
    on: Object.fromEntries(MODULES.map((m) => [m.key, chosen.includes(m)])),
    names: chosen.map((m) => m.label),
    monthly: chosen.reduce((t, m) => t + offers[m.key].price, 0),
  };
}

// Qué puede usar un negocio. Orden: suspendido → nada; lo que está en su plan activo, siempre;
// oculto para él → no; sin cargo → sí; en prueba → lo que se le ofrece.
// bakery es opcional: si el equipo de HakkiraApp suspendió el negocio desde /admin, no tiene acceso a nada.
// show = módulos que aparecen en el menú y en los carteles (los que usa o puede contratar).
export function moduleAccess(sub, bakery = null, catalog = DEFAULT_CATALOG) {
  const offers = offersFor(sub, catalog);
  const suspended = !!bakery?.suspended_at;
  const trial = !suspended && !!(sub && sub.status === 'trial' && new Date(sub.trial_ends_at) > new Date());
  const active = !suspended && !!(sub && sub.status === 'active');
  const has = (key) => !suspended && (paysModule(sub, key) || offers[key].free || (trial && offers[key].offered));
  const base = has('base');
  const use = Object.fromEntries(MODULES.map((m) => [m.key, has(m.key) && (!m.needsBase || base)]));
  const { marketing, asistente: assistant, radar } = use;
  return {
    base,
    costs: use.costs,
    whatsapp: use.whatsapp,
    recurring: use.recurring,
    marketing,
    // Contrató solo Marketing IA: la app muestra solo Marketing, productos, ajustes y plan.
    marketingOnly: !base && marketing,
    assistant,
    // Contrató el Asistente sin la Base: el catálogo muestra productos y el chat, pero no toma pedidos online.
    assistantOnly: !base && assistant,
    // Radar de oportunidades: servicio del Asistente IA para el dueño, con precio propio (se puede contratar solo).
    radar,
    // Solo agentes de IA (uno o varios), sin la Base: menú corto.
    agentsOnly: !base && (marketing || assistant || radar),
    show: Object.fromEntries(MODULES.map((m) => [m.key, use[m.key] || offers[m.key].offered || offers[m.key].free])),
    trial,
    active,
    trialEnds: sub ? sub.trial_ends_at : null,
    status: suspended ? 'suspended' : sub ? sub.status : 'none',
  };
}
