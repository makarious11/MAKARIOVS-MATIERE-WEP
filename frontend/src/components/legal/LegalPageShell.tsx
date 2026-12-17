import React from 'react';
import Link from 'next/link';

export interface LegalSection {
  title: string;
  body: string[];
}

interface LegalPageShellProps {
  isArabic: boolean;
  eyebrow: string;
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
}

export function LegalPageShell({ isArabic, eyebrow, title, updated, intro, sections }: LegalPageShellProps) {
  return (
    <div
      dir={isArabic ? 'rtl' : 'ltr'}
      className="relative min-h-screen bg-[#FBF8EE] dark:bg-[#0D0A08] pt-32 pb-24"
    >
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="text-center space-y-2">
          <span className="font-display text-xs tracking-[0.3em] uppercase text-[#B08D57]">{eyebrow}</span>
          <h1 className="font-display text-3xl sm:text-4xl tracking-widest text-[#14110F] dark:text-[#FBF6EE]">
            {title}
          </h1>
          <p className="text-[11px] text-[#3A332D]/60 dark:text-[#DFCA9B]/60">{updated}</p>
        </div>

        <p className="text-sm leading-relaxed text-[#3A332D] dark:text-[#FBF6EE]/80">{intro}</p>

        <div className="space-y-7">
          {sections.map((s) => (
            <section key={s.title} className="space-y-2">
              <h2 className="font-display text-sm uppercase tracking-wider text-[#14110F] dark:text-[#DFCA9B]">
                {s.title}
              </h2>
              {s.body.map((p, i) => (
                <p key={i} className="text-sm leading-relaxed text-[#3A332D] dark:text-[#FBF6EE]/75">
                  {p}
                </p>
              ))}
            </section>
          ))}
        </div>

        <div className="pt-6 text-center">
          <Link
            href={isArabic ? '/ar/shop' : '/shop'}
            className="inline-flex px-8 py-3 rounded-full bg-[#14110F] dark:bg-[#6B1D2F] text-[#FBF8EE] font-display text-xs uppercase tracking-widest hover:bg-[#6E1423] transition-colors"
          >
            {isArabic ? 'العودة للمتجر' : 'Back to Shop'}
          </Link>
        </div>
      </div>
    </div>
  );
}
