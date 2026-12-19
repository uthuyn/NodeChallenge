import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import './index.css';

async function start() {
  // `pnpm dev:mock`: the generated MSW handlers answer in the browser; no backend needed (ADR-0011).
  if (import.meta.env.VITE_API_MOCK === 'true') {
    const { setupWorker } = await import('msw/browser');
    const { createScenario } = await import('./lib/api/mock/scenario');
    await setupWorker(...createScenario().handlers).start({ onUnhandledFrame: 'bypass' });
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
