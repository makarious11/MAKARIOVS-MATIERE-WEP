'use client';

import { ReactNode, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Lenis from 'lenis';
import { WhatsAppConcierge } from '@/components/ui/WhatsAppConcierge';
import { SmartUxConcierge } from '@/components/ui/SmartUxConcierge';
import { SystemSentinelProvider } from '@/components/sentinel/SystemSentinelProvider';
import { isAdminRoute } from '@/lib/constants';

// Create a stable QueryClient for the app lifetime
function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000, // 1 min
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
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.2,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      orientation: 'vertical',
      smoothWheel: true,
    });

    lenisRef.current = lenis;

    function raf(time: number) {
      lenis.raf(time);
      requestAnimationFrame(raf);
    }

    const rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
      lenisRef.current = null;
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
      {children}
      {!onAdmin && <WhatsAppConcierge />}
      {!onAdmin && <SmartUxConcierge />}
    </QueryClientProvider>
  );
}
