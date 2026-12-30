import { TRIAL_DAYS } from '../../../lib/passes'
import type { LandingCopy } from './types'

const PASS_FEATURES = [
  'JobBear lee las respuestas y actualiza tus postulaciones',
  'Envía correos de seguimiento desde tu propio Gmail, sin salir de JobBear',
  'IA incluida, sin necesidad de una clave',
  'Tu propia dirección para reenviar correos de trabajo',
  'Nosotros nos encargamos de actualizaciones y respaldos',
  `Pruébalo gratis ${TRIAL_DAYS} días, sin tarjeta`,
  'Cuando termina, sigues llevando el control a mano gratis',
]
const SHORT_SEARCH = 'Para una búsqueda corta. No hay que instalar nada.'

/** The Spanish landing page. Change it together with en.ts: same facts, same promises. */
export const es: LandingCopy = {
  lang: 'es',
  home: '/es',
  otherLanguage: { path: '/', lang: 'en', short: 'EN', label: 'English' },
  nav: [
    { id: 'compare', label: 'Comparar' },
    { id: 'how', label: 'Cómo funciona' },
    { id: 'why', label: 'Por qué' },
    { id: 'your-ai', label: 'Tu IA' },
    { id: 'pricing', label: 'Precios' },
  ],
  startFree: 'Empieza gratis',
  signIn: 'Entrar',
  header: { label: 'Sitio', openMenu: 'Abrir menú', closeMenu: 'Cerrar menú' },
  hero: {
    headline: ['Descubre qué', 'te está dando', 'respuestas.'],
    lead: 'No es una bolsa de trabajo ni otra hoja de cálculo.',
    body: 'JobBear lleva el control de tus postulaciones: lee los correos de los reclutadores, actualiza solo el estado de cada una y te muestra qué canales sí te dan respuestas.',
    seeHow: 'Mira cómo funciona',
    note: `Sin tarjeta. Llevar el control a mano es gratis, y las funciones de correo son gratis ${TRIAL_DAYS} días.`,
    appLanguage: 'Por ahora la app está en inglés. Tus correos pueden estar en español.',
  },
  demo: {
    summary:
      'Ejemplo: llega a tu correo una invitación a entrevista, JobBear la reconoce y, en tu lista de JobBear, la postulación pasa sola de Enviada a En entrevistas.',
    replay: 'Repetir',
    says: ['', '¡Correo!', 'Leyendo…', '¡Una entrevista!', 'A tu lista…', 'Ya lo actualicé.'],
    stations: ['Tu correo', 'El oso lee', 'Tu lista'],
    inbox: 'Recibidos',
    oneNew: '1 nuevo',
    upToDate: 'Al día',
    now: 'ahora',
    subject: { before: '¿Podemos ', middle: 'agendar una entrevista', after: '?' },
    preview: 'Al equipo le encantó tu perfil. ¿Puedes la próxima semana?',
    verdict: 'Invitación a entrevista',
    oldMail: [
      ['Northwind Labs', 'Tu prueba técnica', 'mar'],
      ['Halcyon Data', 'Gracias por postularte', 'lun'],
      ['Tidepool', 'Recibimos tu postulación', '28 sep'],
    ],
    tracker: 'JobBear · Postulaciones',
    active: '3 activas',
    role: 'Prácticas en datos',
    applied: 'Enviada',
    interviewing: 'En entrevistas',
    otherApps: {
      assessment: ['Prácticas en backend', 'Prueba técnica'],
      applied: ['Desarrollo de software', 'Enviada'],
    },
    moved: 'Pasó a En entrevistas por el correo',
  },
  sure: (percent) => `${percent}% segura`,
  compare: {
    title: 'No es una bolsa de trabajo. Tampoco otra hoja de cálculo.',
    body: 'Las bolsas de trabajo te ayudan a encontrar vacantes. Las hojas de cálculo solo saben lo que tú escribes. JobBear empieza cuando ya te postulaste y mantiene todo al día con los correos que te mandan los reclutadores.',
    caption: 'Comparación entre bolsas de trabajo, hojas de cálculo y JobBear',
    moment: 'Momento',
    boards: 'Bolsas de trabajo',
    sheets: 'Hojas de cálculo',
    rows: [
      [
        'Para qué sirve',
        'Encontrar vacantes y postularte',
        'La lista que tú armas y mantienes',
        'Seguir cada postulación después de enviarla',
      ],
      [
        'Te escribe un reclutador',
        'La respuesta llega a tu correo; la bolsa no se entera',
        'Lo lees y editas la fila a mano',
        'Lee el correo y actualiza el estado por ti',
      ],
      [
        'Dar seguimiento',
        'Te toca buscar la dirección y escribir',
        'Tú llevas las fechas y escribes cada correo',
        'Ya escrito cuando toca enviarlo. Con un pase, sale de tu propio Gmail cuando lo confirmas',
      ],
      [
        'Ver qué pasó',
        'Casi siempre dice solo “Enviada”, y poco más',
        'Solo el último dato, a menos que anotes cada cambio',
        'Cada cambio de estado, con el correo que lo causó',
      ],
      [
        'Saber qué funciona',
        'No muestra qué canales te dan respuestas',
        'Se puede, si armas las fórmulas y las tablas dinámicas',
        'Porcentaje de respuestas y entrevistas por canal, ya incluido',
      ],
      [
        'Dónde están tus datos',
        'En los servidores de la bolsa de trabajo',
        'En el archivo o la nube donde la guardes',
        'En tu cuenta de JobBear, o en tu propia computadora si la instalas tú',
      ],
    ],
  },
  how: {
    title: 'Cómo funciona',
    body: 'Cinco pasos para pasar de un montón de correos a saber en qué usar tu semana.',
    emailLink: 'Más sobre la lectura de correos (en inglés)',
    step: (n) => `Paso ${n}`,
    steps: [
      [
        'Agrega a qué te postulaste',
        'Pega el puesto y dónde lo encontraste, o importa tu archivo de Notion. Cada postulación empieza como Enviada y guarda su canal, para que después puedas comparar.',
      ],
      [
        'Conecta tu correo con JobBear',
        'Reenvía tus correos de trabajo a tu dirección privada de JobBear, desde cualquier proveedor. JobBear solo ve lo que reenvías, nunca borra nada y solo envía un correo cuando tú lo confirmas.',
      ],
      [
        'El oso clasifica cada respuesta',
        'Cuando la IA está segura, el estado cambia y el correo queda guardado como motivo. Cuando no lo está, el correo espera a que tú digas sí o no.',
      ],
      [
        'Da seguimiento sin salir de JobBear',
        'Cuando una empresa deja de responder, el correo de seguimiento ya está escrito (por ahora en inglés, y puedes cambiar el texto). Con un pase, lo revisas, confirmas una vez y sale de tu propio Gmail con tu currículum. Las respuestas te llegan a ti.',
      ],
      [
        'Mira qué te está dando respuestas',
        'El porcentaje de respuestas por canal y una conclusión clara para usar esta semana. Solo señala un ganador cuando los números lo respaldan, y puedes compartirla como imagen sin nombres de empresas.',
      ],
    ],
  },
  scenes: {
    newApplication: 'Nueva postulación',
    apps: [
      ['Northwind Labs', 'Prácticas en backend', 'recomendación'],
      ['Halcyon Data', 'Desarrollo de software', 'LinkedIn'],
      ['Tidepool', 'Backend junior', 'sitio de la empresa'],
    ],
    via: (role, source) => `${role}, por ${source}`,
    importAll: 'O importa todo de una vez desde un archivo de Notion.',
    emails: [
      'Siguientes pasos de tu postulación',
      'Agendemos tu entrevista',
      'Novedades sobre tu postulación',
    ],
    emailsRead: '3 correos leídos',
    readOnly: 'solo lo que reenvías',
    sureSubject: '“Agendemos tu entrevista”',
    movedTo: 'Meridian Maps pasó a',
    automatically: 'automáticamente',
    unsureSubject: '“Una duda sobre tu disponibilidad”',
    unsure: 'No es suficiente, así que espera a que digas sí o no.',
    ready: 'Listo',
    sent: 'Enviado',
    sendQuestion: '¿Enviar 2 correos desde sam@gmail.example?',
    withResume: 'Con tu currículum',
    sendYes: 'Sí, enviar 2 correos',
    bySource: 'Obtuvieron respuesta, por canal',
    sources: [
      ['Recomendación', 75],
      ['Sitio web', 25],
      ['LinkedIn', 16],
      ['Bolsa', 11],
    ],
    finding: 'Te responden más por recomendación que por LinkedIn.',
    advice: 'Esta semana: pide dos recomendaciones más.',
  },
  preview: {
    title: 'Toda tu búsqueda en una pantalla.',
    body: 'El panel real, con datos de ejemplo y en inglés, como está hoy la app: respuestas por canal, postulaciones por semana y las que llevan días sin respuesta.',
    sampleData: 'Datos de ejemplo',
  },
  why: {
    title: 'Hecho a partir de las quejas de quienes buscan trabajo.',
    body: 'Leímos reseñas de herramientas populares de IA para buscar trabajo y resolvimos los problemas que más se repetían.',
    whatWeDo: 'Lo que hace JobBear: ',
    answers: [
      {
        heard: 'Cientos de postulaciones, unas cuantas entrevistas y ni idea de por qué.',
        answer:
          'Porcentaje de respuestas y entrevistas por canal, para que sepas en qué usar tu semana. Cuando faltan datos, JobBear te dice que todavía es pronto para saberlo.',
      },
      {
        heard: 'La IA se equivoca con toda seguridad.',
        answer:
          'JobBear solo actúa por su cuenta cuando la IA está segura. Lo que queda por debajo de tu límite espera a que digas sí o no.',
      },
      {
        heard: '¿Me dejaron en visto o solo van lento?',
        answer:
          'Cada postulación cuenta los días sin respuesta, y el correo de seguimiento ya está escrito cuando toca preguntar. Tras 21 días de silencio se marca sola como “ghosted”, y puedes deshacerlo.',
      },
      {
        heard: 'Vacantes repetidas, vencidas o que ni existen.',
        answer: 'JobBear no publica vacantes. Sigue las que tú elegiste.',
      },
      {
        heard: 'Muy caro, sube de precio y cancelar es difícil.',
        answer:
          'Instalarla por tu cuenta es gratis. El pase termina solo. Solo se renueva si tú lo activas, y puedes cancelar cuando quieras.',
      },
    ],
  },
  ai: {
    title: 'Usa tu propia clave de IA, o nosotros la ponemos.',
    body: 'Instala JobBear por tu cuenta con una clave de Anthropic o Google y págales centavos por el uso. Con un pase, la IA está incluida.',
    facts: [
      'Tu clave se queda en tu propio servidor. Nosotros nunca la vemos.',
      'A la IA solo le llegan el asunto y el texto del correo, nunca los archivos adjuntos.',
      'Cambia de una a otra cuando quieras. Tu historial no se mueve.',
    ],
    providers: 'Proveedores de IA que funcionan con JobBear',
    by: 'por',
    confidence: 'Seguridad',
    aboveThreshold: 'Supera tu límite, así que hizo el cambio por su cuenta.',
  },
  pricing: {
    title: 'Llevarlo a mano es gratis. Con un pase, JobBear se encarga del correo.',
    body: 'La cuenta gratis incluye el registro completo de tus postulaciones, sin límite de tiempo. Agrega un pase por los 30 o 90 días que dure tu búsqueda y JobBear lo actualiza con tus correos y envía tus seguimientos desde tu propio Gmail. Termina solo, a menos que elijas renovarlo. O instala todo por tu cuenta, gratis.',
    demo: 'Prueba la demo sin registrarte',
    bestValue: 'Más conveniente',
    // In much of Latin America a bare "$" means the local peso.
    price: (amount, currency) => (currency === 'usd' ? `US${amount}` : amount),
    priceLabel: (founding, listed, days) =>
      `Precio de fundador ${founding}, precio normal ${listed}, por ${days} días.`,
    forDays: (days) => `por ${days} días`,
    passes: {
      pass_30: { blurb: { usd: SHORT_SEARCH, mxn: SHORT_SEARCH }, features: PASS_FEATURES },
      pass_90: {
        blurb: {
          usd: 'La mayoría de las búsquedas dura más de un mes. Menos de US$7 al mes con el precio de fundador.',
          mxn: 'La mayoría de las búsquedas dura más de un mes. Menos de MX$110 al mes con el precio de fundador.',
        },
        features: ['Puedes pausarlo dos veces y conservar tus días', ...PASS_FEATURES],
      },
    },
    selfHosted: {
      title: 'Por tu cuenta',
      forever: 'gratis, para siempre',
      body: 'Instálala en tu computadora o servidor con Docker.',
      features: [
        'Lista, panel y estadísticas por canal',
        'Estados actualizados con tus correos',
        'Tu propia clave de Claude o Gemini',
        'Gmail, o reenvío desde cualquier proveedor',
        'Correos de seguimiento desde tu propio Gmail',
        'Tú haces las actualizaciones y los respaldos',
      ],
      guide: 'Guía (en inglés)',
    },
    founding: 'El precio de fundador es para los primeros 50 compradores, en su primer pase.',
    note: {
      usd: 'Precios en dólares estadounidenses, impuestos incluidos; en Estados Unidos, Canadá e India los impuestos se suman al pagar.',
      mxn: 'Precios en pesos mexicanos, impuestos incluidos.',
    },
  },
  install: {
    title: '¿Prefieres instalarla tú?',
    body: {
      before:
        'JobBear es de código abierto. Usa la app completa con Docker y tu propia clave de IA. La ',
      middle: 'guía de instalación',
      after: ' (en inglés) explica la configuración.',
    },
    label: 'Comandos de instalación',
    copy: 'Copiar',
    copied: 'Copiado',
    copiedStatus: 'Comandos de instalación copiados',
  },
  final: {
    title: 'Deja de adivinar qué pasó con tus postulaciones.',
    body: `Lleva el control a mano gratis, o reenvía tus correos de trabajo y deja que el oso los lea, gratis ${TRIAL_DAYS} días.`,
    runIt: 'Instálala tú',
    bearAwake: 'El oso de JobBear saludando',
    bearAsleep: 'El oso de JobBear, dormido',
  },
  footer: {
    about:
      'Una app de código abierto que lleva el control de tus postulaciones y lee los correos de los reclutadores, para que sepas qué sí funciona.',
    homePage: 'Página principal',
    pageSections: 'Secciones de la página',
    onThisPage: 'En esta página',
    emailReading: 'Cómo lee tus correos (en inglés)',
    project: 'Proyecto',
    source: 'Código en GitHub',
    license: 'Licencia (AGPL-3.0)',
    contributing: 'Cómo colaborar',
    security: 'Seguridad',
    contact: 'Contacto',
    freeToSelfHost: 'Gratis si la instalas tú, con licencia AGPL-3.0.',
    privacy: { label: 'Privacidad', path: '/privacidad' },
    terms: { label: 'Términos', path: '/terminos' },
  },
}
