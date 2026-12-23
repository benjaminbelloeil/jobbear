/** Microsoft Outlook's icon, simplified for 20px. simple-icons has no Microsoft marks. */
export default function OutlookMark({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden>
      <path fill="#0364b8" d="M10 4.2C10 3.5 10.5 3 11.2 3H19v7h-9z" />
      <path fill="#0078d4" d="M10 10h9v7h-9z" />
      <path fill="#28a8ea" d="M19 3h7.8c.7 0 1.2.5 1.2 1.2V10h-9z" />
      <path fill="#50d9ff" d="M19 10h9v7h-9z" />
      <path
        fill="#1490df"
        d="M8 15.5 19.5 22 32 15.5v12c0 .8-.7 1.5-1.5 1.5h-21c-.8 0-1.5-.7-1.5-1.5z"
      />
      <path fill="#28a8ea" d="M32 15.5v12c0 .8-.7 1.5-1.5 1.5h-21c-.5 0-.9-.2-1.2-.6z" />
      <rect y="8" width="17" height="17" rx="1.6" fill="#0f6cbd" />
      <path
        fill="#fff"
        fillRule="evenodd"
        d="M8.5 11.6c2.8 0 4.7 2 4.7 4.9s-1.900 4.900-4.700 4.900-4.700-2-4.700-4.900 1.900-4.900 4.700-4.900zm0 2c-1.500 0-2.400 1.200-2.400 2.900s.900 2.900 2.400 2.900 2.400-1.200 2.400-2.900-.900-2.900-2.400-2.900z"
      />
    </svg>
  )
}
