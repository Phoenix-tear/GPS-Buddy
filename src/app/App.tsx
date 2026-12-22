import app from '../../app.config.json';
import { formatVersion } from '../core/version';

export function App() {
  return (
    <main className="welcome">
      <svg viewBox="0 0 120 120" className="welcome-mark" aria-hidden="true">
        <circle cx="60" cy="60" r="46" />
        <ellipse cx="60" cy="60" rx="20" ry="46" />
        <path d="M14 60h92M22 36h76M22 84h76" />
        <path className="route" d="M26 80Q56 22 96 44" />
      </svg>
      <h1>{app.appName}</h1>
      <p>Your journey on a live 3D map, using only your phone&apos;s GPS.</p>
      <small data-testid="version">{formatVersion(__APP_VERSION__)}</small>
    </main>
  );
}
