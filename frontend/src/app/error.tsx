'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

export default function GlobalErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const pathname = usePathname() || '/';
  const isArabic = pathname.startsWith('/ar');

  useEffect(() => {
    try {
      const body = JSON.stringify({
        layer: 'frontend',
        severity: 'critical',
        errorType: error?.name || 'ReactErrorBoundary',
        route: pathname,
        message: (error?.message || 'UI crash caught by ErrorBoundary').slice(0, 320),
        context: {
          digest: error?.digest || 'none',
        },
      });
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/v1/sentinel/report', new Blob([body], { type: 'application/json' }));
      } else {
        void fetch('/api/v1/sentinel/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          keepalive: true,
        }).catch(() => {});
      }
    } catch {}
  }, [error, pathname]);

  return (
    <div className="min-h-[65vh] flex items-center justify-center px-6 py-16 bg-[#FDFBF7] dark:bg-[#0D0A08]">
      <div className="max-w-md w-full p-8 rounded-3xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/40 shadow-2xl text-center space-y-5">
        <div className="w-12 h-12 mx-auto rounded-full bg-[#6B0F26]/15 text-[#6B0F26] dark:text-[#DFCA9B] flex items-center justify-center">
          <AlertTriangle size={22} />
        </div>

        <div className="space-y-2">
          <h2 className="font-serif text-2xl text-[#14110F] dark:text-[#FBF6EE]">
            {isArabic ? 'حدث عارض مؤقت في العرض' : 'A Brief Display Interruption Occurred'}
          </h2>
          <p className="text-xs text-[#3A332D]/80 dark:text-[#DFCA9B]/80 leading-relaxed">
            {isArabic
              ? 'نعتذر عن هذا التوقف المفاجئ. تم إبلاغ فريق المراقبة تلقائياً، ويمكنك إعادة المحاولة الآن بأمان.'
              : 'We apologize for this brief interruption. Our monitoring system has been notified automatically, and you may safely retry now.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#6B0F26] hover:bg-[#500A1B] text-white text-xs font-medium cursor-pointer transition-colors"
          >
            <RotateCcw size={14} />
            <span>{isArabic ? 'إعادة المحاولة' : 'Try Again'}</span>
          </button>

          <Link
            href={isArabic ? '/ar' : '/'}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#B08D57]/45 text-xs text-[#14110F] dark:text-[#FBF6EE] hover:bg-[#B08D57]/10 transition-colors"
          >
            <Home size={14} />
            <span>{isArabic ? 'الرئيسية' : 'Return Home'}</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
