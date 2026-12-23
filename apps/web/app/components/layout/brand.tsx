/** La marca: un fleje colgado de su riel. El mismo dibujo que `public/favicon.svg`. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path
        d="M6 9.5h20"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="stroke-primary-foreground"
      />
      <rect
        x="7.5"
        y="13"
        width="17"
        height="11"
        rx="2.5"
        className="fill-tag"
      />
      <path
        d="M11 20.5h6M20 16.5v4M11 16.75h2.5"
        fill="none"
        strokeWidth="1.75"
        strokeLinecap="round"
        className="stroke-tag-foreground"
      />
    </svg>
  );
}
