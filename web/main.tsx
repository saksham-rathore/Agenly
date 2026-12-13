import { createRoot } from 'react-dom/client';
import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import '@fontsource-variable/geist-mono/wght.css';
import './style.css';
import { Landing } from './landing';
import { Brand, session, api } from './shared';
import { Workspace } from './workspace';

function Auth({ signup }: { signup: boolean }) {
  const [shown, toggle] = useState(false),
    [error, fail] = useState(''),
    [busy, set] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    set(true);
    fail('');
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      const result = await api('/auth/' + (signup ? 'register' : 'login'), 'POST', data);
      sessionStorage.setItem('agenly', JSON.stringify(result));
      location.replace('/workspace');
    } catch (e) {
      fail((e as Error).message);
      set(false);
    }
  }
  return (
    <main className="auth">
      <Brand />
      <form onSubmit={submit}>
        <h1>{signup ? 'Create your account' : 'Welcome back'}</h1>
        <p>{signup ? 'Set up your first AI agent.' : 'Sign in to your Agenly workspace.'}</p>
        <label>
          Email address
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={255}
            placeholder="you@example.com"
          />
        </label>
        <label>
          Password
          <span className="password">
            <input
              name="password"
              autoComplete={signup ? 'new-password' : 'current-password'}
              required
              type={shown ? 'text' : 'password'}
              minLength={12}
              maxLength={200}
              placeholder={signup ? 'At least 12 characters' : 'Enter your password'}
            />
            <button
              type="button"
              aria-label={shown ? 'Hide password' : 'Show password'}
              onClick={() => toggle(!shown)}
            >
              {shown ? <EyeOff /> : <Eye />}
            </button>
          </span>
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button disabled={busy} className="btn dark">
          {busy ? 'Please wait…' : signup ? 'Create account' : 'Sign in'}
          <ArrowRight />
        </button>
        <div>
          {signup ? 'Already have an account?' : 'New to Agenly?'}{' '}
          <a href={signup ? '/signin' : '/signup'}>{signup ? 'Sign in' : 'Sign up'}</a>
        </div>
      </form>
    </main>
  );
}
const path = location.pathname,
  workspace = path.startsWith('/workspace'),
  auth = ['/signin', '/signup'].includes(path);
if (workspace && !session) location.replace('/signin');
else if (auth && session) location.replace('/workspace');
else {
  document.title =
    (workspace
      ? 'Workspace'
      : auth
        ? path === '/signup'
          ? 'Sign up'
          : 'Sign in'
        : 'AI agents on your schedule') + ' · Agenly';
  createRoot(document.getElementById('root')!).render(
    workspace ? <Workspace /> : auth ? <Auth signup={path === '/signup'} /> : <Landing />,
  );
}
