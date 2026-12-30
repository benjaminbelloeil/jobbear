import { Link } from 'react-router-dom'

import { REPO_URL } from '../../components/landing/siteLinks'
import AiReads from '../../components/legal/AiReads'
import Fact from '../../components/legal/Fact'
import LegalPage, { type LegalSection } from '../../components/legal/LegalPage'
import { aiReads, LEGAL } from './legal'

/** Spanish version of Privacy.tsx. Change both together: same sections, same promises. */

const COMPANIES = [
  {
    name: 'Railway',
    does: 'Aloja la aplicación y su base de datos',
    sees: 'todo lo que hay en tu cuenta y los registros del servidor',
  },
  {
    name: 'Cloudflare',
    does: 'Sirve el sitio web, cuenta las visitas, recibe los correos reenviados y guarda la lista de espera y los respaldos cifrados',
    sees: 'los correos cuando pasan, los registros de la lista de espera, tu dirección IP y qué páginas se abren',
  },
  {
    name: 'Google (Gemini API)',
    does: 'IA que clasifica tus correos',
    sees: aiReads().es,
  },
  {
    name: 'Anthropic (Claude API)',
    does: 'IA que clasifica tus correos cuando la usamos en lugar de Gemini',
    sees: aiReads().es,
  },
  {
    name: 'Google (inicio de sesión)',
    does: 'Nos dice quién eres, solo si eliges «Continue with Google»',
    sees: 'que entraste a JobBear. Nos da tu correo, tu nombre y tu número de cuenta de Google, y guardamos el correo y el número. No podemos ver tu Gmail',
  },
  {
    name: 'Google (Gmail)',
    does: 'Envía los correos que confirmas, solo si conectas tu Gmail',
    sees: 'cada correo que envías desde JobBear, con el currículum que adjuntes. Nos da tu dirección de correo y una clave que solo permite enviar. No podemos leer tu Gmail',
  },
  {
    name: 'Microsoft (Outlook)',
    does: 'Envía los correos que confirmas, solo si conectas tu Outlook',
    sees: 'cada correo que envías desde JobBear, con el currículum que adjuntes. Nos da tu dirección de correo y una clave que solo permite enviar. No podemos leer tu Outlook',
  },
  {
    name: 'Apple (iCloud) o Yahoo',
    does: 'Envían los correos que confirmas, solo si conectas ese buzón donde JobBear lo ofrezca',
    sees: 'cada correo que envías desde JobBear, con el currículum que adjuntes. Tú nos das una contraseña de aplicación que creaste ahí. También podría abrir tu buzón, pero solo la usamos para enviar',
  },
  {
    name: 'Las empresas a las que escribes',
    does: 'Reciben los correos que les envías. JobBear también abre su sitio web público para buscar una dirección de contacto',
    sees: 'el correo que confirmaste, desde tu propia dirección. Su sitio web ve una visita de nuestro servidor, sin nada sobre ti',
  },
  {
    name: 'Resend',
    does: 'Envía los correos de inicio de sesión y los avisos de renovación',
    sees: 'tu correo electrónico y el contenido de esos mensajes',
  },
  {
    name: 'Polar',
    does: 'Vende los pases y se encarga del pago, los impuestos y los comprobantes',
    sees: 'tu correo electrónico, tu número de cuenta y tus datos de pago, y tu dirección IP cuando abres la página de pago',
  },
  {
    name: 'Sentry',
    does: 'Recibe informes de errores, cuando están activados',
    sees: 'el error y en qué parte del código ocurrió, sin texto de correos ni enlaces de inicio de sesión',
  },
  {
    name: 'Google Fonts',
    does: 'Entrega las dos tipografías de este sitio',
    sees: 'tu dirección IP y tu tipo de navegador',
  },
  {
    name: 'Microsoft (Outlook)',
    does: 'Aloja el buzón de soporte',
    sees: 'lo que escribes a soporte',
  },
  {
    name: 'Linear',
    does: 'Guarda la lista de solicitudes de soporte',
    sees: 'lo que escribes a soporte, con tu nombre y tu correo electrónico',
  },
  {
    name: 'Greenhouse, Lever, Ashby, Workable y SmartRecruiters',
    does: 'Sitios de empleo donde JobBear busca la descripción de un empleo al que postulaste',
    sees: 'la empresa y el puesto, o la vacante que se pidió, desde nuestro servidor, sin ningún dato tuyo',
  },
]

const contact = <a href={`mailto:${LEGAL.contact}`}>{LEGAL.contact}</a>

const SECTIONS: LegalSection[] = [
  {
    id: 'who',
    title: 'Quién es responsable',
    body: (
      <>
        <p>
          Este aviso cubre jobbear.org, incluidas la aplicación y la demo. El responsable de tus
          datos es <Fact value={LEGAL.operator} missing="nombre legal" />, con domicilio en{' '}
          <Fact value={LEGAL.address} missing="domicilio" />. Escribe a {contact} para cualquier
          asunto sobre tus datos.
        </p>
        <p>
          JobBear es de código abierto, así que otras personas pueden operar su propia copia. Si
          usas una copia en otra dirección, el responsable de tus datos es quien la opera, no
          nosotros.
        </p>
      </>
    ),
  },
  {
    id: 'what-we-keep',
    title: 'Qué datos guarda JobBear',
    body: (
      <>
        <ul>
          <li>
            <strong>Tu cuenta:</strong> tu correo electrónico, tu nombre si lo agregas, cuándo te
            registraste y cuándo entraste por última vez, cuál de nuestros enlaces te trajo (por
            ejemplo, “reddit”), tus ajustes, tu zona horaria (la que indica tu navegador) y tu
            dirección privada de reenvío.
          </li>
          <li>
            <strong>Tu búsqueda de empleo:</strong> las empresas, postulaciones, notas e historial
            de estados que escribes, importas o llegan por correo, y las descripciones de puesto y
            los currículums (PDF) que guardas. Los currículums y las descripciones nunca se envían a
            la IA.
          </li>
          <li>
            <strong>Los correos que reenvías:</strong> remitente, dirección de respuesta, asunto,
            fecha, texto, enlaces y lo que decidió la IA. Si el correo trae una invitación de
            calendario, JobBear la lee y guarda el título, la hora y los enlaces del evento, no el
            archivo. Los demás archivos adjuntos nunca se leen ni se guardan. Las fechas de
            entrevistas y los plazos que aparecen en el texto los lee el propio código de JobBear,
            no la IA. Las alertas de empleo y boletines conocidos, y los remitentes que bloqueas, se
            descartan sin guardarse.
          </li>
          <li>
            <strong>Los correos que envías desde JobBear:</strong> a quién, el asunto y la hora,
            pero no el texto. Si conectas tu Gmail u Outlook, guardamos su dirección y una clave
            cifrada que solo permite enviar. Con iCloud o Yahoo, guardamos su dirección y tu
            contraseña de aplicación, cifrada. Las borramos cuando desconectas el buzón o eliminas
            tu cuenta. Nada se envía hasta que lo confirmas. De cada empresa guardamos también la
            dirección de contacto que escribiste o que JobBear encontró en su sitio web.
          </li>
          <li>
            <strong>Pagos:</strong> qué pase compraste, cuándo, el importe, los reembolsos y si la
            renovación automática está activa. Los datos de tu tarjeta van a Polar y nunca llegan a
            JobBear.
          </li>
          <li>
            <strong>Solicitudes de inicio de sesión:</strong> el correo escrito y la hora, para
            limitar cuántos correos puede recibir una dirección. El enlace solo se guarda cifrado de
            forma irreversible.
          </li>
          <li>
            <strong>La lista de espera:</strong> tu correo electrónico, el pase que elegiste y la
            fecha.
          </li>
          <li>
            <strong>Registros del servidor:</strong> datos técnicos que pueden incluir tu dirección
            IP, la página solicitada y el asunto de un correo clasificado. Nunca el texto del
            correo.
          </li>
        </ul>
        <p>
          Los correos reenviados también contienen datos de otras personas, como el nombre y el
          correo de quien recluta. JobBear los usa solo para mantener al día tus postulaciones.
        </p>
        <p>
          JobBear no pide datos personales sensibles, como tu salud, tus creencias o tu origen
          étnico. Por favor, no reenvíes correos ni escribas notas que los contengan.
        </p>
      </>
    ),
  },
  {
    id: 'ai',
    title: 'Qué lee la IA',
    body: (
      <>
        <AiReads lang="es" />
        <p>
          Si la IA está lo bastante segura, JobBear cambia por sí solo el estado de esa postulación,
          o la agrega cuando el correo confirma que te postulaste. Si no, el correo espera en tu
          bandeja a que decidas. En Settings eliges qué tan segura debe estar, y puedes cambiar
          cualquier estado a mano.
        </p>
        <p>
          Usamos la API Gemini de Google o la API Claude de Anthropic. Los correos de los clientes
          solo pasan por planes de pago. En esos planes, <a href={LEGAL.googleAiTerms}>Google</a> no
          usa lo que enviamos para mejorar sus productos y{' '}
          <a href={LEGAL.anthropicTerms}>Anthropic</a> no entrena sus modelos con ello. JobBear no
          entrena ninguna IA con tus datos.
        </p>
      </>
    ),
  },
  {
    id: 'why',
    title: 'Para qué los usamos',
    body: (
      <>
        <p>
          Estas son las finalidades. Solo la lista de espera requiere tu consentimiento por
          separado. Las demás son necesarias para darte el servicio, excepto saber cuál de nuestros
          enlaces te trajo: si no quieres, escríbenos y lo borramos.
        </p>
        <ul>
          <li>
            <strong>Darte el servicio que contrataste:</strong> tu cuenta, postulaciones, correos
            reenviados, correos que envías, clasificación con IA, pases y avisos de renovación.
          </li>
          <li>
            <strong>Saber qué enlaces nuestros traen gente:</strong> el enlace desde el que te
            registraste.
          </li>
          <li>
            <strong>Mantenerlo seguro y funcionando:</strong> registros, informes de errores y
            límites de inicio de sesión.
          </li>
          <li>
            <strong>Avisarte cuando abra el servicio:</strong> la lista de espera (con tu
            consentimiento, que puedes retirar escribiéndonos).
          </li>
          <li>
            <strong>Cumplir obligaciones fiscales y contables:</strong> los registros de pagos.
          </li>
        </ul>
        <p>No vendemos tus datos, no mostramos anuncios y no te seguimos en otros sitios.</p>
      </>
    ),
  },
  {
    id: 'companies',
    title: 'Empresas que los manejan',
    body: (
      <>
        <p>JobBear depende de estas empresas. Cada una recibe solo lo que necesita.</p>
        <dl className="divide-y divide-birch-300 border-y border-birch-300">
          {COMPANIES.map((company) => (
            <div key={company.name} className="py-4 sm:grid sm:grid-cols-[11rem_1fr] sm:gap-6">
              <dt className="font-semibold text-bark">{company.name}</dt>
              <dd>
                {company.does}.
                <span className="mt-1 block">
                  <strong>Ve:</strong> {company.sees}.
                </span>
              </dd>
            </div>
          ))}
        </dl>
        <p>
          Algunas trabajan fuera de tu país, incluso en Estados Unidos. Polar es quien te vende el
          pase, así que también trata tus datos de pago según su propio aviso de privacidad. Al
          crear una cuenta aceptas que estas empresas reciban lo indicado, porque sin ello JobBear
          no puede funcionar. Solo compartimos datos con alguien más si la ley lo exige.
        </p>
        <p>
          <strong>Lo que recibimos de Google:</strong> el uso que JobBear hace de la información
          recibida de las API de Google cumplirá la{' '}
          <a href={LEGAL.googleUserData}>
            Política de Datos del Usuario de los Servicios de API de Google
          </a>
          , incluidos los requisitos de Uso Limitado (Limited Use). Usamos tu conexión con Gmail
          solo para enviar los correos que confirmas. Nunca vendemos lo que Google nos da, ni lo
          usamos para anuncios o para entrenar IA.
        </p>
      </>
    ),
  },
  {
    id: 'how-long',
    title: 'Cuánto tiempo los guardamos',
    body: (
      <ul>
        <li>
          <strong>Tu cuenta y todo lo que contiene</strong> se conserva hasta que la elimines,
          también después de que termine una prueba o un pase, para que puedas leerla y exportarla.
        </li>
        <li>
          <strong>Al eliminar tu cuenta,</strong> se borra de inmediato de la base de datos activa y
          no se puede recuperar. Los respaldos cifrados se borran a los 30 días y los registros
          duran hasta que se reemplazan.
        </li>
        <li>
          <strong>Polar conserva los comprobantes</strong> el tiempo que exija la ley fiscal,
          incluso después de que elimines tu cuenta de JobBear.
        </li>
        <li>
          <strong>
            Los registros de la lista de espera y las solicitudes de inicio de sesión sin cuenta
          </strong>{' '}
          se conservan hasta que nos pidas borrarlos o dejemos de necesitarlos.
        </li>
      </ul>
    ),
  },
  {
    id: 'your-choices',
    title: 'Tus opciones y derechos ARCO',
    body: (
      <>
        <p>
          En la aplicación, <Link to="/settings?tab=account">Settings</Link> te permite descargar
          todo lo que hay en tu cuenta en un archivo o eliminarla. También puedes dejar de reenviar
          correos, bloquear a un remitente o desconectar tu buzón cuando quieras.
        </p>
        <p>
          Puedes pedirnos acceder a tus datos, rectificarlos, cancelarlos u oponerte a su uso
          (derechos ARCO), limitar su uso o divulgación, y retirar tu consentimiento. Escribe a{' '}
          {contact} desde el correo de tu cuenta y dinos qué quieres. Si escribes desde otra
          dirección, primero comprobaremos tu identidad. Te responderemos, y lo haremos si procede,
          en un máximo de 20 días.
        </p>
        <p>
          Si la respuesta no te satisface, puedes acudir a la Secretaría Anticorrupción y Buen
          Gobierno o, fuera de México, a la autoridad de protección de datos de donde vives.
        </p>
      </>
    ),
  },
  {
    id: 'cookies',
    title: 'Cookies, conteo de visitas y almacenamiento del navegador',
    body: (
      <>
        <p>
          JobBear no usa cookies. Para saber cuántas personas visitan el sitio y qué páginas abren,
          usa Cloudflare Web Analytics, que no usa cookies ni guarda nada en tu navegador. Por cada
          página que abres, le envía a Cloudflare la dirección de la página (sin nada de lo que va
          después de un “?”, así que nunca un código de acceso), el sitio del que vienes, tu país,
          tu tipo de dispositivo, navegador y sistema, y qué tan rápido cargó la página. Nosotros
          solo vemos totales, no quién eres, durante un máximo de seis meses. Un bloqueador de
          contenido lo detiene, y JobBear funciona igual sin él.
        </p>
        <p>
          JobBear también guarda algunas cosas en el almacenamiento de tu navegador: tu sesión, si
          quieres mantenerla abierta, cómo entraste la última vez (con tu correo, si elegiste
          mantener la sesión abierta), preferencias de diseño como la barra lateral contraída, qué
          proveedor de correo eliges para escribir, qué avisos cerraste y, hasta que cierres la
          pestaña, cuál de nuestros enlaces te trajo. Las páginas de pago de Polar pueden usar sus
          propias cookies.
        </p>
        <p>
          Si usas la extensión de JobBear para el navegador, lee una página cuando haces clic en
          ella: el enlace, el título, la empresa, la ubicación y la descripción del empleo. En
          LinkedIn e Indeed toma solo el enlace, el título de la pestaña y el texto que tú mismo
          hayas seleccionado, también cuando abres otro empleo en la misma pestaña. Si lo activas,
          lee además la página de la empresa que se abre al postularte; Chrome te pide permitirlo
          para todos los sitios web, pero solo lee las páginas abiertas desde la pestaña del empleo.
          Se conecta a tu cuenta cuando has iniciado sesión en JobBear en el mismo navegador.
          Entonces tu clic también guarda el empleo en tu cuenta, si la página indica el título y la
          empresa; si no, se guarda cuando pulsas Guardar. Para saber si ya lo guardaste y para
          buscar una descripción que falte en la bolsa de trabajo de la empresa, nos envía el
          enlace, el título, la empresa y la ubicación del empleo. Una descripción encontrada
          después se agrega al empleo guardado. Conserva la dirección de tu JobBear y una clave que
          solo permite agregar empleos, comprobar los guardados y deshacer uno recién agregado;
          nosotros guardamos una copia cifrada de un solo sentido (hash), nunca la clave. Puedes
          desconectarla en sus ajustes o en los tuyos.
        </p>
      </>
    ),
  },
  {
    id: 'security',
    title: 'Cómo los protegemos',
    body: (
      <p>
        Los datos viajan por conexiones cifradas, entras a JobBear sin contraseña y cada cuenta solo
        puede abrir sus propios datos. Ningún servicio es perfectamente seguro. Si una vulneración
        te pone en riesgo, te avisaremos. Para informar de una falla, consulta nuestra{' '}
        <a href={`${REPO_URL}/blob/main/.github/SECURITY.md`}>página de seguridad</a>.
      </p>
    ),
  },
  {
    id: 'changes',
    title: 'Edad y cambios',
    body: (
      <>
        <p>JobBear es para personas de 18 años o más.</p>
        <p>
          Si cambiamos algo importante de este aviso, como una nueva empresa que vea tus correos,
          escribiremos a quienes tengan cuenta al menos {LEGAL.noticeDays} días antes. Todas las
          versiones anteriores son públicas en <a href={REPO_URL}>el código fuente</a>.
        </p>
      </>
    ),
  },
]

export default function PrivacyEs() {
  return (
    <LegalPage
      lang="es"
      title="Aviso de privacidad"
      updated={LEGAL.privacyUpdated}
      summary={
        <>
          <p>
            JobBear guarda tus postulaciones y los correos de empleo que reenvías para dar
            seguimiento a tu búsqueda. Una IA lee {LEGAL.aiReadsWholeEmail ? '' : 'el inicio de '}
            cada correo para clasificarlo.
          </p>
          <p>
            Tus datos no se venden ni se usan para anuncios. Puedes descargarlos o borrarlos todos
            cuando quieras.
          </p>
        </>
      }
      sections={SECTIONS}
    />
  )
}
