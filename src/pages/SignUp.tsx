import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { signUp, clearTokenCache } from '../auth';
import { Wordmark } from '../components/Logo';
import { Loader2 } from 'lucide-react';

export function SignUpPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setLoading(true);
    try {
      const { error: err } = await signUp.email({ name: name || email.split('@')[0], email, password });
      if (err) {
        setError(err.message ?? 'Sign up failed');
        return;
      }
      clearTokenCache();
      navigate('/', { replace: true });
    } catch {
      setError('Sign up failed. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <Wordmark size={40} />
        <h1>Create your account</h1>
        <p className="auth-sub">Start doomscrolling repositories in seconds.</p>

        <form onSubmit={submit} className="auth-form">
          <label>
            <span>Display name</span>
            <input type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder=" optional" />
          </label>
          <label>
            <span>Email</span>
            <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            <span>Password</span>
            <input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn--primary btn--block" disabled={loading}>
            {loading ? <Loader2 size={16} className="spin" /> : null} Create account
          </button>
        </form>

        <div className="auth-divider"><span>or</span></div>
        <p className="auth-switch">
          Already have an account? <Link to="/signin">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
