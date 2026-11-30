type Props = { className?: string; onDark?: boolean }

export default function Logo({ className = '', onDark = false }: Props) {
  return <span className={`stash-logo${onDark ? ' on-dark' : ''} ${className}`}>
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <path className="logo-top" d="M82 14V47H34.5A16.5 16.5 0 0 1 34.5 14Z" />
      <path className="logo-bottom" d="M18 53H65.5A16.5 16.5 0 0 1 65.5 86H18Z" />
    </svg>
    <span>stash</span>
  </span>
}
