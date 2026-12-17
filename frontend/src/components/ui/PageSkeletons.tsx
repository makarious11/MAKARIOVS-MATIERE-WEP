import React from 'react';

export function ProductGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      className="min-h-screen bg-[#FDFBF7] dark:bg-[#0D0A08] pt-32 pb-20 px-4 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="max-w-7xl mx-auto space-y-8">
        <div className="space-y-3 text-center">
          <div className="h-3 w-32 mx-auto rounded-full bg-[#B08D57]/20 animate-pulse" />
          <div className="h-8 w-64 mx-auto rounded-full bg-[#B08D57]/15 animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {Array.from({ length: count }).map((_, i) => (
            <div key={i} className="space-y-3">
              <div className="aspect-[4/5] rounded-2xl bg-[#B08D57]/10 animate-pulse" />
              <div className="h-3 w-3/4 rounded-full bg-[#B08D57]/15 animate-pulse" />
              <div className="h-3 w-1/3 rounded-full bg-[#B08D57]/10 animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProductDetailSkeleton() {
  return (
    <div
      className="min-h-screen bg-[#FDFBF7] dark:bg-[#0D0A08] pt-32 pb-20 px-4 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-live="polite"
    >
      <div className="max-w-6xl mx-auto grid md:grid-cols-2 gap-10">
        <div className="aspect-[4/5] rounded-3xl bg-[#B08D57]/10 animate-pulse" />
        <div className="space-y-5 pt-4">
          <div className="h-3 w-24 rounded-full bg-[#B08D57]/20 animate-pulse" />
          <div className="h-9 w-3/4 rounded-full bg-[#B08D57]/15 animate-pulse" />
          <div className="h-4 w-full rounded-full bg-[#B08D57]/10 animate-pulse" />
          <div className="h-4 w-5/6 rounded-full bg-[#B08D57]/10 animate-pulse" />
          <div className="h-12 w-full rounded-full bg-[#6B1D2F]/25 animate-pulse mt-8" />
        </div>
      </div>
    </div>
  );
}
