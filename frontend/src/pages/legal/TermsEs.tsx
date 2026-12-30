import { Link } from 'react-router-dom'

import { REPO_URL } from '../../components/landing/siteLinks'
import Fact from '../../components/legal/Fact'
import LegalPage, { type LegalSection } from '../../components/legal/LegalPage'
import { LEGAL } from './legal'

/**
 * Spanish version of Terms.tsx. Change both together: same sections, same promises.
 * A standard contract made in Mexico is only valid in Spanish (LFPC, article 85), so this is
 * the version that counts there.
 */

const contact = <a href={`mailto:${LEGAL.contact}`}>{LEGAL.contact}</a>

const SECTIONS: LegalSection[] = [
  {
    id: 'agreement',
    title: 'El acuerdo',
    body: (
      <>
        <p>
          Estos términos son entre tú y <Fact value={LEGAL.operator} missing="nombre legal" />{' '}
          (“nosotros”), quien opera JobBear en jobbear.org. Al crear una cuenta los aceptas. Si no
          estás de acuerdo, no uses el servicio alojado.
        </p>
        <p>
          Operar tu propia copia es distinto: eso lo cubre la{' '}
          <a href={`${REPO_URL}/blob/main/LICENSE`}>licencia AGPL-3.0</a>, no estos términos.
        </p>
      </>
    ),
  },
  {
    id: 'account',
    title: 'Tu cuenta',
    body: (
      <ul>
        <li>Debes tener 18 años o más.</li>
        <li>
          Entras con un enlace que enviamos a tu correo, así que protege ese buzón: quien pueda
          abrirlo puede abrir tu cuenta.
        </li>
        <li>
          Mantén en privado tu dirección de reenvío. Quien la conozca puede enviar correos a tu
          cuenta.
        </li>
        <li>Cada cuenta es para una persona, y cada persona tiene una sola prueba gratis.</li>
      </ul>
    ),
  },
  {
    id: 'passes',
    title: 'Plan gratis, prueba y pases',
    body: (
      <ul>
        <li>
          Con una cuenta gratis puedes registrar tus postulaciones a mano, sin límite de tiempo.
          Para que JobBear lea tu correo, o envíe correos desde tu propio Gmail, necesitas un pase.
        </li>
        <li>
          Puedes probarlo gratis durante 7 días, una sola vez. Los días empiezan cuando presionas el
          botón y no se pide tarjeta.
        </li>
        <li>
          Un pase te da 30 o 90 días por un solo pago. Si compras antes, los días nuevos se suman a
          los que te quedan.
        </li>
        <li>
          El precio de fundador, mientras se ofrezca, es solo para el primer pase de cada persona.
          Los pases siguientes y las renovaciones tienen el precio normal.
        </li>
        <li>Un pase termina solo, a menos que actives la renovación automática.</li>
        <li>
          Cuando ya no tienes una prueba ni un pase activos, JobBear deja de leer tu correo y de
          enviar desde tu Gmail. Conservas tus datos y puedes seguir registrando a mano.
        </li>
        <li>
          Puedes pausar un Season Pass dos veces. Mientras está en pausa, JobBear no lee ni envía
          correos y tus días no corren. Para pausarlo, la renovación automática debe estar
          desactivada.
        </li>
        <li>
          Polar es el vendedor. Muestra el precio y los impuestos antes de que pagues, cobra y envía
          el comprobante, según sus propios términos.
        </li>
      </ul>
    ),
  },
  {
    id: 'renewal',
    title: 'Renovación automática',
    body: (
      <>
        <p>
          La renovación automática está desactivada a menos que la actives en Settings, en la
          pestaña Billing. Comprar un pase nunca la activa.
        </p>
        <ul>
          <li>
            El primer cobro llega cuando se acaban tus días actuales. Si no te queda ninguno, se
            hace de inmediato. Después se cobra cada 30 o 90 días, según lo que hayas elegido.
          </li>
          <li>
            Te escribimos una semana antes de cada cobro con la fecha, el importe y cómo cancelar.
            Si la activas cuando falta menos de una semana, te escribimos poco después de activarla.
          </li>
          <li>
            Puedes cancelar en el mismo lugar en cualquier momento, con efecto inmediato y sin
            penalización. Conservas los días que pagaste y no se cobra nada más.
          </li>
          <li>Si un cobro falla, no se agregan días hasta que el pago se complete.</li>
          <li>Si el precio va a cambiar, te avisaremos antes de cobrarte el nuevo.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'refunds',
    title: 'Reembolsos',
    body: (
      <>
        <p>
          Si un pase no es para ti, escribe a {contact} dentro de los{' '}
          <strong>{LEGAL.refundDays} días posteriores al cobro</strong> y te devolveremos todo, por
          cualquier motivo. Cada persona puede hacerlo una vez.
        </p>
        <p>
          Después de esa vez, también reembolsamos un cobro dentro de los {LEGAL.refundDays} días
          si:
        </p>
        <ul>
          <li>
            fue una renovación automática que no querías y no has usado JobBear desde entonces;
          </li>
          <li>se te cobró dos veces o por error; o</li>
          <li>JobBear no funcionó como se describe y no pudimos arreglarlo.</li>
        </ul>
        <p>
          Los días reembolsados se descuentan de tu pase. No se permite abrir más cuentas para
          obtener más reembolsos, pruebas gratis o precios de fundador, y podemos rechazar esos
          reembolsos. Nada de esto limita los derechos de reembolso o cancelación que te da la ley.
        </p>
      </>
    ),
  },
  {
    id: 'fair-use',
    title: 'Uso justo',
    body: (
      <>
        <p>Por favor, no:</p>
        <ul>
          <li>reenvíes correos que no tengas derecho a compartir, ni nada ilegal;</li>
          <li>
            intentes entrar sin permiso, ver datos de otras personas o sobrecargar el servicio
            (puedes probar tu propia copia);
          </li>
          <li>revendas el acceso al servicio alojado ni compartas tu cuenta.</li>
        </ul>
        <p>
          Podemos pausar o cerrar una cuenta que lo haga. Salvo que sea urgente, te escribiremos
          antes para que puedas corregirlo.
        </p>
      </>
    ),
  },
  {
    id: 'your-data',
    title: 'Tus datos son tuyos',
    body: (
      <p>
        Lo que pones en JobBear es tuyo. Nos permites guardarlo y procesarlo solo para darte el
        servicio, como describe el <Link to="/privacidad">aviso de privacidad</Link>.
      </p>
    ),
  },
  {
    id: 'ai',
    title: 'La IA puede equivocarse',
    body: (
      <p>
        JobBear usa IA para clasificar correos, y a veces etiquetará mal alguno o no lo verá. Lee
        siempre el correo original antes de actuar, sobre todo por horarios de entrevista, fechas
        límite y ofertas. JobBear no se postula por ti ni puede prometer respuestas, entrevistas o
        un empleo.
      </p>
    ),
  },
  {
    id: 'availability',
    title: 'Cambios e interrupciones',
    body: (
      <p>
        Trabajamos para que JobBear funcione, pero puede fallar o cambiar. Si algún día cerramos el
        servicio alojado, te daremos al menos 30 días para exportar tus datos y te reembolsaremos
        los días no usados de tu pase.
      </p>
    ),
  },
  {
    id: 'leaving',
    title: 'Si te vas',
    body: (
      <p>
        Puedes eliminar tu cuenta cuando quieras en <Link to="/settings?tab=account">Settings</Link>
        . Es inmediato, detiene la renovación automática y no se puede deshacer. Los días no usados
        no se reembolsan automáticamente, así que pide antes el reembolso si te corresponde.
      </p>
    ),
  },
  {
    id: 'liability',
    title: 'De qué somos responsables',
    body: (
      <>
        <p>
          <strong>Si eres consumidor en México,</strong> respondemos como establece la ley, y el
          límite siguiente no se aplica a ti.
        </p>
        <p>
          En otros lugares, y hasta donde la ley lo permita, no respondemos por pérdidas indirectas,
          como una entrevista perdida o una oferta que no llegó, y lo máximo que te deberíamos es lo
          que nos pagaste en los 12 meses anteriores al problema.
        </p>
      </>
    ),
  },
  {
    id: 'law',
    title: 'Cambios a estos términos y ley aplicable',
    body: (
      <>
        <p>
          Si cambiamos algo importante, te escribiremos al menos {LEGAL.noticeDays} días antes. Un
          pase que ya compraste conserva los términos con los que lo compraste hasta que termine, a
          menos que la ley exija el cambio. Si no estás de acuerdo, puedes irte y te reembolsaremos
          los días no usados.
        </p>
        <p>
          Estos términos siguen la ley de México. Si vives en otro país y eres consumidor, también
          conservas la protección de sus leyes. En México puedes acudir a la Procuraduría Federal
          del Consumidor (<a href="https://www.gob.mx/profeco">PROFECO</a>) si tienes una queja que
          no resolvemos.
        </p>
        <p>
          También hay una <Link to="/terms">versión en inglés</Link>. Para contratos celebrados en
          México, vale esta versión en español.
        </p>
        <p>
          ¿Preguntas o quejas? Escribe a {contact}, llama al{' '}
          <a href={`tel:${LEGAL.phone?.replaceAll(' ', '')}`}>
            <Fact value={LEGAL.phone} missing="teléfono" />
          </a>{' '}
          o acude a <Fact value={LEGAL.address} missing="domicilio" />.
        </p>
      </>
    ),
  },
]

export default function TermsEs() {
  return (
    <LegalPage
      lang="es"
      title="Términos del servicio"
      updated={LEGAL.termsUpdated}
      summary={
        <>
          <p>
            Prueba JobBear gratis durante 7 días y compra un pase si quieres seguir. Nada se renueva
            a menos que tú lo actives, y si tu primer pase no es para ti, puedes recuperar tu dinero
            dentro de {LEGAL.refundDays} días.
          </p>
          <p>Tus datos son tuyos. La IA se equivoca, así que revisa el correo original.</p>
        </>
      }
      sections={SECTIONS}
    />
  )
}
