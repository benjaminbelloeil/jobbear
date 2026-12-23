import { LEGAL } from '../../pages/legal/legal'

/** "What the AI reads" in the privacy policy: what it gets today, and an announced change. */
export default function AiReads({ lang }: { lang: 'en' | 'es' }) {
  const whole = LEGAL.aiReadsWholeEmail
  const from = LEGAL.aiReadsWholeEmailFrom?.[lang]
  if (lang === 'es') {
    return (
      <>
        <p>
          De cada correo guardado, la IA recibe el{' '}
          <strong>
            {whole ? 'asunto y el texto completo' : 'asunto y los primeros 500 caracteres'}
          </strong>
          , {whole && 'hasta 20,000 caracteres, '}sin enlaces. Responde con una etiqueta, como
          “rechazo” o “entrevista”, qué tan segura está y la empresa, el puesto y la ubicación que
          leyó ahí. No recibe {whole ? 'archivos adjuntos' : 'el resto del correo'}, ni tus notas,
          ni tus otras postulaciones.
        </p>
        {from && (
          <p>
            <strong>A partir del {from}</strong>, la IA leerá el texto completo de cada correo,
            hasta 20,000 caracteres y sin enlaces, en lugar de solo el inicio. Los rechazos y las
            invitaciones suelen venir más abajo, y no los veía.
          </p>
        )}
      </>
    )
  }
  return (
    <>
      <p>
        For each saved email, the AI gets the{' '}
        <strong>
          {whole ? 'subject and the whole text' : 'subject and the first 500 characters'}
        </strong>
        , {whole && 'up to 20,000 characters, '}with links removed. It answers with a label such as
        “rejection” or “interview”, how sure it is, and the company, job title and location it read
        there. It doesn’t get {whole ? 'attachments' : 'the rest of the email'}, your notes, or your
        other applications.
      </p>
      {from && (
        <p>
          <strong>From {from}</strong>, the AI will read the whole text of each email, up to 20,000
          characters and with links removed, instead of only the start. Rejections and invites often
          come further down, and it was missing them.
        </p>
      )}
    </>
  )
}
