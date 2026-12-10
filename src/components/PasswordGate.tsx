import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { EDITIONS, EditionContext, loadEdition, saveEdition, type Edition } from '../lib/edition';

export default function PasswordGate({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState<Edition | null>(loadEdition);
  const [selected, setSelected] = useState<Edition | null>(null);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');

  const title = (unlocked ?? selected)?.title ?? 'Hitster';
  useEffect(() => {
    document.title = title;
  }, [title]);

  function select(edition: Edition | null) {
    setSelected(edition);
    setInput('');
    setError('');
  }

  function leaveEdition() {
    saveEdition(null);
    setUnlocked(null);
    select(null);
  }

  if (unlocked) {
    return <EditionContext value={{ edition: unlocked, leaveEdition }}>{children}</EditionContext>;
  }

  if (!selected) {
    return (
      <div className="centered-page">
        <div className="card">
          <h1>Hitster</h1>
          <p>Welche Edition möchtet ihr spielen?</p>
          {Object.values(EDITIONS).map((edition) => (
            <button key={edition.id} onClick={() => select(edition)}>
              {edition.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (selected?.password && input === selected.password) {
      saveEdition(selected);
      setUnlocked(selected);
    } else {
      setError('Falsches Passwort.');
    }
  }

  return (
    <div className="centered-page">
      <form onSubmit={handleSubmit} className="card">
        <h1>{selected.title}</h1>
        <p>Bitte Passwort eingeben:</p>
        <input
          type="password"
          aria-label="Passwort"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          autoFocus
        />
        <button type="submit">Weiter</button>
        {error && <p className="error">{error}</p>}
        <button type="button" className="link-button" onClick={() => select(null)}>
          Zurück zur Auswahl
        </button>
      </form>
    </div>
  );
}
