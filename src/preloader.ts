declare global {
  interface Window {
    __otivoAppReady?: boolean;
    __otivoPreloaderReady?: () => void;
  }
}

export function initPreloader(): void {
  window.__otivoAppReady = true;
  if (typeof window.__otivoPreloaderReady === 'function') {
    window.__otivoPreloaderReady();
    return;
  }

  // Fallback cleanup if preloader script didn't attach
  const preloader = document.getElementById('preloader');
  if (preloader) {
    preloader.remove();
  }
  document.body.classList.remove('otivo-preloading');
  const root = document.getElementById('root');
  if (root) {
    root.style.opacity = '';
    root.style.transform = '';
  }
}
