'use client';

import { ReactNode, useEffect, useRef } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SystemSentinelProvider } from '@/components/sentinel/SystemSentinelProvider';
import { isAdminRoute } from '@/lib/constants';
import { useThemeStore } from '@/store/themeStore';

const WhatsAppConcierge = dynamic(
  () => import('@/components/ui/WhatsAppConcierge').then((m) => m.WhatsAppConcierge),
  { ssr: false }
);
const SmartUxConcierge = dynamic(
  () => import('@/components/ui/SmartUxConcierge').then((m) => m.SmartUxConcierge),
  { ssr: false }
);
const CustomCursor = dynamic(
  () => import('@/components/ui/CustomCursor').then((m) => m.CustomCursor),
  { ssr: false }
);
const GrainOverlay = dynamic(
  () => import('@/components/ui/GrainOverlay').then((m) => m.GrainOverlay),
  { ssr: false }
);
const ChristmasThemeOverlay = dynamic(
  () => import('@/components/ui/ChristmasThemeOverlay').then((m) => m.ChristmasThemeOverlay),
  { ssr: false }
);
const MarketingPixels = dynamic(
  () => import('@/components/analytics/MarketingPixels').then((m) => m.MarketingPixels),
  { ssr: false }
);

// Create a stable QueryClient for the app lifetime
function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000, // 1 min
        gcTime: 5 * 60 * 1000, // 5 min
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

function getQueryClient() {
  if (typeof window === 'undefined') {
    // Server: always make a new client
    return makeQueryClient();
  }
  if (!browserQueryClient) browserQueryClient = makeQueryClient();
  return browserQueryClient;
}

export default function Providers({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const onAdmin = isAdminRoute(pathname);
  const queryClient = getQueryClient();
  const lenisRef = useRef<{ scrollTo: (t: number, o?: { immediate?: boolean }) => void; destroy: () => void } | null>(null);
  const initTheme = useThemeStore((s) => s.initTheme);

  // Keep html.dark class strictly synchronized on mount & across Next.js App Router navigations
  useEffect(() => {
    initTheme();
  }, [initTheme, pathname]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isTouch || prefersReducedMotion) return;

    let cancelled = false;
    let rafId = 0;

    import('lenis').then(({ default: Lenis }) => {
      if (cancelled) return;
      const lenis = new Lenis({
        duration: 1.0,
        easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        orientation: 'vertical',
        smoothWheel: true,
      });

      lenisRef.current = lenis;

      function raf(time: number) {
        if (cancelled) return;
        lenis.raf(time);
        rafId = requestAnimationFrame(raf);
      }

      rafId = requestAnimationFrame(raf);
    });

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (lenisRef.current) {
        lenisRef.current.destroy();
        lenisRef.current = null;
      }
    };
  }, []);

  // Reset scroll position to the top on route navigation (prevents product/detail pages opening mid-scroll under Lenis)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true });
    }
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <QueryClientProvider client={queryClient}>
      <SystemSentinelProvider />
      <GrainOverlay />
      <CustomCursor />
      {children}
      {!onAdmin && <WhatsAppConcierge />}
      {!onAdmin && <SmartUxConcierge />}
      {!onAdmin && <ChristmasThemeOverlay />}
      {!onAdmin && <MarketingPixels />}
    </QueryClientProvider>
  );
}
