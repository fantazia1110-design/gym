import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';

async function mount(): Promise<void> {
  const container = document.getElementById('root');
  if (!container) throw new Error('Missing #root mount element');
  let trialBar: ReactNode = null;
  // Dev-only browser trial adapter; eliminated entirely from `vite build` production output.
  if (import.meta.env.DEV && import.meta.env.VITE_BROWSER_PREVIEW === 'true' && !window.gym) {
    const { installBrowserPreviewBridge } = await import('./dev/browser-preview');
    installBrowserPreviewBridge();
    try {
      const { PreviewBar } = await import('./dev/PreviewBar');
      trialBar = <PreviewBar />;
    } catch (error) {
      // A dev-only toolbar chunk failure must never leave #root blank or block the real app.
      console.error('Browser-trial toolbar failed to load', error);
    }
  }

  createRoot(container).render(
    <StrictMode>
      <div className="flex h-full flex-col">
        {trialBar}
        <div className="min-h-0 flex-1">
          <App />
        </div>
      </div>
    </StrictMode>,
  );
}

void mount();
