import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';

export function NotFoundPage() {
  return (
    <div className="state">
      <Compass size={44} />
      <h1 className="page__title">404 — lost in the scroll</h1>
      <p>This page doesn't exist.</p>
      <Link to="/" className="btn btn--primary">Back to For You</Link>
    </div>
  );
}
