interface LogoProps {
  size?: number;
  className?: string;
  decorative?: boolean;
}

export function Logo({ size = 36, className, decorative = true }: LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      width={size}
      height={size}
      className={className}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'Daily Routine'}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
    >
      <rect width="512" height="512" rx="116" fill="#2F6B4F" />
      <circle cx="438" cy="70" r="164" fill="#3A7A5C" />
      <rect x="112" y="98" width="288" height="344" rx="44" fill="#1F2823" opacity="0.22" />
      <rect x="112" y="84" width="288" height="344" rx="44" fill="#FFFDF8" />
      <circle cx="256" cy="196" r="62" fill="#F6F1E7" stroke="#1F2823" strokeWidth="18" />
      <path
        d="M256 156 V196 L288 212"
        fill="none"
        stroke="#1F2823"
        strokeWidth="17"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M168 298 V384"
        fill="none"
        stroke="#1F2823"
        opacity="0.2"
        strokeWidth="10"
        strokeLinecap="round"
      />
      <circle cx="168" cy="298" r="18" fill="#2F5D8C" />
      <circle cx="168" cy="341" r="18" fill="#8A4E0C" />
      <circle cx="168" cy="384" r="18" fill="#A8432F" />
      <path
        d="M206 298 H344 M206 341 H318 M206 384 H300"
        fill="none"
        stroke="#1F2823"
        opacity="0.16"
        strokeWidth="12"
        strokeLinecap="round"
      />
    </svg>
  );
}
