import { useEffect, useState } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';

/**
 * Convite para instalar o Lume como app (PWA), sem loja de aplicativos.
 * - Android/Chrome: usa o evento beforeinstallprompt (botão "Instalar").
 * - iPhone/iPad (Safari): mostra o passo a passo "Adicionar à Tela de Início".
 * - Some se já estiver instalado (standalone) ou se a pessoa dispensar
 *   (volta a aparecer depois de 14 dias).
 */
const DISMISS_KEY = 'lume-install-dismissed-at';
const DISMISS_DAYS = 14;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  const ua = window.navigator.userAgent;
  const ios = /iphone|ipad|ipod/i.test(ua);
  const safari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
  return ios && safari;
}

function wasDismissedRecently(): boolean {
  try {
    const at = Number(window.localStorage.getItem(DISMISS_KEY) || 0);
    return at > 0 && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000;
  } catch {
    return false;
  }
}

export function InstallAppPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [visible, setVisible] = useState(false);
  const ios = typeof window !== 'undefined' && isIosSafari();

  useEffect(() => {
    if (isStandalone() || wasDismissedRecently()) return;
    const timer = window.setTimeout(() => setVisible(true), 2500);
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setVisible(false);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!visible || (!deferred && !ios)) return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* sem localStorage: só fecha */
    }
    setVisible(false);
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    if (choice.outcome === 'accepted') setVisible(false);
    setDeferred(null);
  };

  return (
    <div className="fixed inset-x-3 bottom-3 z-[90] mx-auto max-w-md rounded-2xl border border-purple-200 bg-white/95 p-4 shadow-xl backdrop-blur sm:inset-x-auto sm:right-4 sm:mx-0">
      <button
        type="button"
        onClick={dismiss}
        aria-label="Fechar convite de instalação"
        className="absolute right-2 top-2 rounded-full p-1 text-gray-400 hover:bg-purple-50 hover:text-gray-600"
      >
        <X size={16} />
      </button>
      <div className="flex items-start gap-3 pr-5">
        <img src="/icons/icon-192.png" alt="" className="h-11 w-11 rounded-xl" />
        <div>
          <p className="text-sm font-bold text-gray-900">Instale o Lume no seu celular</p>
          <p className="mt-0.5 text-xs leading-relaxed text-gray-500">
            Vira um app na tela inicial: abre direto, sem procurar o link toda vez.
          </p>
        </div>
      </div>

      {deferred ? (
        <button
          type="button"
          onClick={install}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-purple-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-purple-700"
        >
          <Download size={16} /> Instalar o Lume
        </button>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setShowIosHelp((v) => !v)}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-purple-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-purple-700"
          >
            <SquarePlus size={16} /> Como instalar no iPhone
          </button>
          {showIosHelp && (
            <ol className="mt-3 space-y-1.5 text-xs leading-relaxed text-gray-600">
              <li className="flex items-center gap-1.5">
                1. Toque em <Share size={14} className="inline text-purple-600" />{' '}
                <strong>Compartilhar</strong>, na barra do Safari
              </li>
              <li>
                2. Toque em <strong>Adicionar à Tela de Início</strong>
              </li>
              <li>
                3. Toque em <strong>Adicionar</strong> — pronto, o Lume vira um app
              </li>
            </ol>
          )}
        </>
      )}
    </div>
  );
}
