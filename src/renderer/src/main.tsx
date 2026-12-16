import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';

async function mount(): Promise<void> {
  const container = document.getElementById('root');
  if (!container) throw new Error('Missing #root mount element');
  // Dev-only browser adapter: the trial runs without injecting a developer toolbar into the app UI.
  if (import.meta.env.DEV && import.meta.env.VITE_BROWSER_PREVIEW === 'true' && !window.gym) {
    try {
      const { installBrowserPreviewBridge } = await import('./dev/browser-preview');
      installBrowserPreviewBridge();
    } catch (error) {
      console.error('Browser preview bridge failed to load', error);
    }
  }

  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void mount();
