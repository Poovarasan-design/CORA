interface CoraLogoProps {
  size?: number
  className?: string
}

export function CoraLogo({ size = 28, className = '' }: CoraLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      <path
        d="M23.6 9.2A10.2 10.2 0 1 0 23.6 22.8"
        stroke="#0F172A"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M14.5 10H20A2 2 0 0 1 22 12V20A2 2 0 0 1 20 22H14.5A2 2 0 0 1 12.5 20V12A2 2 0 0 1 14.5 10ZM15.35 13.7H19.15A0.75 0.75 0 0 1 19.15 15.2H15.35A0.75 0.75 0 0 1 15.35 13.7ZM15.35 16.8H17.45A0.75 0.75 0 0 1 17.45 18.3H15.35A0.75 0.75 0 0 1 15.35 16.8Z"
        fill="#6366F1"
      />
    </svg>
  )
}
