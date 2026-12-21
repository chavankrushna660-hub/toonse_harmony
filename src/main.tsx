import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { StudioErrorBoundary } from './components/StudioErrorBoundary.tsx';
import './index.css';

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    console.error('[ToonSe Async Guard]', event.reason);
    event.preventDefault();
  });
}

createRoot(document.getElementById('root')!).render(
  <StudioErrorBoundary>
    <App />
  </StudioErrorBoundary>
);
