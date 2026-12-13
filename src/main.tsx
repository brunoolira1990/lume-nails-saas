// Captura link de convite/recuperação ANTES do App (e do cliente Supabase,
// que consome/limpa o hash ao criar a sessão). Não remover nem reordenar.
import './lib/passwordSetup';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { InstallAppPrompt } from './components/InstallAppPrompt';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <InstallAppPrompt />
  </StrictMode>,
);

// PWA: service worker so em producao (casca offline; dados sempre da rede).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
