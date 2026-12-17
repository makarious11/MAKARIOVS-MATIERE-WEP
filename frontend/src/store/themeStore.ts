import { create } from 'zustand';

export type Theme = 'light' | 'dark';

interface ThemeState {
  theme: Theme;
  isMounted: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  initTheme: () => void;
}

function applyThemeToDom(theme: Theme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: 'light',
  isMounted: false,
  setTheme: (theme: Theme) => {
    set({ theme, isMounted: true });
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('lv_theme', theme);
        document.cookie = `lv_theme=${theme}; path=/; max-age=31536000; SameSite=Lax`;
      } catch (err) {
        console.error('Theme storage error:', err);
      }
      applyThemeToDom(theme);
    }
  },
  toggleTheme: () => {
    const domIsDark =
      typeof document !== 'undefined'
        ? document.documentElement.classList.contains('dark')
        : get().theme === 'dark';
    const nextTheme: Theme = domIsDark ? 'light' : 'dark';
    get().setTheme(nextTheme);
  },
  initTheme: () => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('lv_theme') as Theme | null;
        let selectedTheme: Theme = 'light';
        if (stored === 'dark' || stored === 'light') {
          selectedTheme = stored;
        } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
          selectedTheme = 'dark';
        }
        set({ theme: selectedTheme, isMounted: true });
        applyThemeToDom(selectedTheme);
      } catch {
        set({ theme: 'light', isMounted: true });
        applyThemeToDom('light');
      }
    }
  },
}));

