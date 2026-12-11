import { Link } from 'react-router-dom';

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Gitscroll logo">
      <rect x="4" y="4" width="56" height="56" rx="14" fill="var(--accent, #1f6feb)" />
      <path d="M18 22h28M18 32h20M18 42h24" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <path d="M44 20l6 6-6 6" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ size = 32 }: { size?: number }) {
  return (
    <Link to="/" className="wordmark" aria-label="Gitscroll home">
      <Logo size={size} />
      <span className="wordmark-text">
        git<span className="wordmark-accent">scroll</span>
      </span>
    </Link>
  );
}
