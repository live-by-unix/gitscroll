import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { signIn, authClient } from '../auth';
import { Wordmark } from '../components/Logo';
import { clearTokenCache } from '../auth';
import { Github, Chrome, Loader2 } from 'lucide-react';

export function SignInPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [socialLoading, setSocialLoading] = useState<string | null>(null);

  const redirect = params.get('redirect') ?? '/';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { error: err } = await signIn.email({ email, password });
      if (err) {
        setError(err.message ?? 'Sign in failed');
        return;
      }
      clearTokenCache();
      navigate(redirect, { replace: true });
    } catch {
      setError('Sign in failed. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const social = async (provider: 'github' | 'google') => {
    setError('');
    setSocialLoading(provider);
    try {
      await signIn.social({ provider, callbackURL: redirect });
    } catch {
      setError(`${provider} sign-in failed`);
      setSocialLoading(null);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Wordmark size={40} />
        <h1>Welcome back</h1>
        <p className="auth-sub">Sign in to like, save, and join the discussion.</p>

        <div className="auth-social">
          <button className="btn btn--outline btn--block" onClick={() => social('github')} disabled={!!socialLoading}>
            {socialLoading === 'github' ? <Loader2 size={16} className="spin" /> : <Github size={16} />}
            Continue with GitHub
          </button>
          <button className="btn btn--outline btn--block" onClick={() => social('google')} disabled={!!socialLoading}>
            {socialLoading === 'google' ? <Loader2 size={16} className="spin" /> : <Chrome size={16} />}
            Continue with Google
          </button>
        </div>

        <div className="auth-divider"><span>or</span></div>

        <form onSubmit={submit} className="auth-form">
          <label>
            <span>Email</span>
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            <span>Password</span>
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn--primary btn--block" disabled={loading}>
            {loading ? <Loader2 size={16} className="spin" /> : null} Sign in
          </button>
        </form>

        <p className="auth-switch">
          New to Gitscroll? <Link to="/signup">Create an account</Link>
        </p>
      </div>
    </div>
  );
}
