'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { isAdminRoute } from '@/lib/constants';

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  kind: 'snow' | 'star' | 'tree';
  rot: number;
  vRot: number;
}

export const ChristmasThemeOverlay: React.FC = () => {
  const pathname = usePathname();
  const onAdmin = isAdminRoute(pathname);
  const isArabic = pathname?.startsWith('/ar');
  const [enabled, setEnabled] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [userMuted, setUserMuted] = useState(false);
  const [scrollSway, setScrollSway] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scrollVelocityRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const syncTheme = async () => {
    try {
      if (process.env.NEXT_PUBLIC_CHRISTMAS_THEME === 'true') {
        setEnabled(true);
        document.documentElement.setAttribute('data-christmas', 'true');
        return;
      }
      const res = await fetch('/api/v1/site-theme', { cache: 'no-store' });
      if (!res.ok) return;
      const json = await res.json();
      let active = Boolean(json?.christmasTheme);
      // On Vercel ephemeral serverless containers, fall back to local toggle if server returned default
      if (json?.isVercelEphemeral && json?.source === 'default') {
        try {
          const localVal = localStorage.getItem('lv_christmas_theme');
          if (localVal === '1') active = true;
          else if (localVal === '0') active = false;
        } catch {}
      }
      setEnabled(active);
      if (typeof document !== 'undefined') {
        if (active) {
          document.documentElement.setAttribute('data-christmas', 'true');
        } else {
          document.documentElement.removeAttribute('data-christmas');
        }
      }
    } catch {}
  };

  useEffect(() => {
    // Instant client-side check before network fetch resolves
    try {
      const localVal = localStorage.getItem('lv_christmas_theme');
      const cookieMatch = document.cookie.match(/(?:^|;\s*)lv_christmas_theme=(1|true)/i);
      if (localVal === '1' || cookieMatch) {
        setEnabled(true);
        document.documentElement.setAttribute('data-christmas', 'true');
      }
    } catch {}

    void syncTheme();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncTheme();
      }
    };
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<{ enabled?: boolean }>)?.detail;
      if (typeof detail?.enabled === 'boolean') {
        setEnabled(detail.enabled);
        if (detail.enabled) {
          document.documentElement.setAttribute('data-christmas', 'true');
        } else {
          document.documentElement.removeAttribute('data-christmas');
          setMusicOn(false);
        }
      } else {
        void syncTheme();
      }
    };
    window.addEventListener('lv_site_theme_updated', onCustom);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('lv_site_theme_updated', onCustom);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, []);

  // Scroll-linked gentle left/right sway for snowbanks, trees, snowman & falling particles
  useEffect(() => {
    if (!enabled || onAdmin || typeof window === 'undefined') return;
    let lastY = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastY;
      lastY = y;
      scrollVelocityRef.current = Math.max(-3.5, Math.min(3.5, delta * 0.08));
      // Smooth sine sway between -14px and +14px as user scrolls
      setScrollSway(Math.sin(y * 0.01) * 14);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [enabled, onAdmin]);

  // Cleanly stop audio when theme is turned off
  useEffect(() => {
    if (!enabled || onAdmin) {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setMusicOn(false);
    }
  }, [enabled, onAdmin]);

  const toggleMusic = () => {
    const el = audioRef.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      setUserMuted(true);
      setMusicOn(false);
    } else {
      el.volume = 1;
      setUserMuted(false);
      el.play()
        .then(() => setMusicOn(true))
        .catch(() => setMusicOn(false));
    }
  };

  // Auto-start softly on first visitor interaction anywhere else on the page
  useEffect(() => {
    if (!enabled || onAdmin || musicOn || userMuted || typeof window === 'undefined') return;
    const onFirstInteract = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-christmas-music-btn]')) return;
      const el = audioRef.current;
      if (!el || !el.paused) return;
      el.volume = 1;
      el.play()
        .then(() => setMusicOn(true))
        .catch(() => {});
    };
    window.addEventListener('pointerdown', onFirstInteract, { once: true, passive: true });
    window.addEventListener('keydown', onFirstInteract, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstInteract);
      window.removeEventListener('keydown', onFirstInteract);
    };
  }, [enabled, onAdmin, musicOn, userMuted]);

  // Canvas: falling snowflakes, twinkling gold stars & miniature Christmas trees
  useEffect(() => {
    if (!enabled || onAdmin || typeof window === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize, { passive: true });

    const count = width < 640 ? 28 : 42;
    const particles: Particle[] = Array.from({ length: count }, (_, idx) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: 2 + Math.random() * 3,
      vy: 0.45 + Math.random() * 0.8,
      vx: (Math.random() - 0.5) * 0.35,
      alpha: 0.4 + Math.random() * 0.45,
      kind: idx % 7 === 0 ? 'tree' : idx % 3 === 0 ? 'star' : 'snow',
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.015,
    }));

    const drawStar = (x: number, y: number, r: number, rot: number, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.fillStyle = `rgba(212, 175, 55, ${alpha})`;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2;
        ctx.lineTo(Math.cos(angle) * r * 1.9, Math.sin(angle) * r * 1.9);
        ctx.lineTo(Math.cos(angle + Math.PI / 4) * r * 0.55, Math.sin(angle + Math.PI / 4) * r * 0.55);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawMiniTree = (x: number, y: number, r: number, rot: number, alpha: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot * 0.35);
      const s = r * 2.1;
      ctx.fillStyle = `rgba(23, 61, 45, ${Math.min(0.85, alpha + 0.15)})`;
      ctx.strokeStyle = `rgba(212, 175, 55, ${alpha})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.72, s * 0.7);
      ctx.lineTo(-s * 0.72, s * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };

    let rafId = 0;
    let tick = 0;
    const draw = () => {
      tick += 0.015;
      scrollVelocityRef.current *= 0.92;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.y += p.vy;
        p.x += p.vx + Math.sin(tick + p.y * 0.01) * 0.25 + scrollVelocityRef.current;
        p.rot += p.vRot;

        if (p.y > height + 16) {
          p.y = -16;
          p.x = Math.random() * width;
        }
        if (p.x > width + 16) p.x = -16;
        if (p.x < -16) p.x = width + 16;

        if (p.kind === 'star') {
          drawStar(p.x, p.y, p.r, p.rot, p.alpha);
        } else if (p.kind === 'tree') {
          drawMiniTree(p.x, p.y, p.r, p.rot, p.alpha);
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * 0.75, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(253, 251, 247, ${p.alpha})`;
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [enabled, onAdmin]);

  if (!enabled || onAdmin) return null;

  return (
    <>
      <audio
        ref={audioRef}
        src="/audio/christmas-theme.mp3"
        loop
        preload="auto"
        onPlay={() => setMusicOn(true)}
        onPause={() => setMusicOn(false)}
      />

      {/* 1. Falling Snowflakes, Stars & Mini Christmas Trees */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-[46]"
      />

      {/* 2. Top-Left Pine & Gold Filigree + Peeking Snowman (sways gently on scroll) */}
      <div
        aria-hidden="true"
        style={{ transform: `translate3d(${scrollSway * 0.65}px, 0, 0)` }}
        className="fixed top-14 left-2 sm:left-4 pointer-events-none z-[46] transition-transform duration-300 ease-out select-none"
      >
        <svg viewBox="0 0 96 108" className="w-16 h-20 sm:w-20 sm:h-24 drop-shadow-md">
          {/* Pine branch */}
          <path d="M4,6 Q36,12 72,4 Q44,28 4,48 Z" fill="rgba(23, 61, 45, 0.72)" />
          <circle cx="22" cy="18" r="3.5" fill="#D4AF37" />
          <circle cx="48" cy="11" r="3" fill="#8B1E2E" />
          {/* Luxury Snowman */}
          <circle cx="46" cy="82" r="18" fill="#FDFBF7" stroke="#D4AF37" strokeWidth="1.2" />
          <circle cx="46" cy="56" r="13" fill="#FDFBF7" stroke="#D4AF37" strokeWidth="1.2" />
          {/* Burgundy Velvet Scarf */}
          <rect x="35" y="66" width="22" height="5" rx="2.5" fill="#6B0F26" />
          <path d="M51,69 L57,80 L51,81 Z" fill="#6B0F26" />
          {/* Eyes & Carrot Nose */}
          <circle cx="42" cy="53" r="1.5" fill="#14110F" />
          <circle cx="50" cy="53" r="1.5" fill="#14110F" />
          <polygon points="46,56 54,58 46,60" fill="#D97706" />
          {/* Top Hat with Gold Band */}
          <rect x="34" y="42" width="24" height="3.5" rx="1.5" fill="#14110F" />
          <rect x="38" y="30" width="16" height="12" rx="2" fill="#14110F" />
          <rect x="38" y="39" width="16" height="2.5" fill="#D4AF37" />
        </svg>
      </div>

      {/* 3. Top-Right Twinkling Pine & Ornament Filigree (sways opposite) */}
      <div
        aria-hidden="true"
        style={{ transform: `translate3d(${-scrollSway * 0.65}px, 0, 0) scaleX(-1)` }}
        className="fixed top-14 right-2 sm:right-4 pointer-events-none z-40 transition-transform duration-300 ease-out opacity-85 select-none"
      >
        <svg viewBox="0 0 110 90" className="w-20 h-16 sm:w-24 sm:h-20">
          <path d="M0,0 Q46,10 86,2 Q52,32 0,62 Z" fill="rgba(23, 61, 45, 0.45)" />
          <path d="M0,16 Q38,20 68,6" stroke="#D4AF37" strokeWidth="1.2" fill="none" />
          <circle cx="28" cy="24" r="4" fill="#8B1E2E" />
          <circle cx="52" cy="14" r="3" fill="#D4AF37" />
          <circle cx="14" cy="40" r="3" fill="#D4AF37" />
        </svg>
      </div>

      {/* 4. Bottom Snowbank & Mini Christmas Trees (sways gently on scroll) */}
      <div
        aria-hidden="true"
        style={{ transform: `translate3d(${scrollSway}px, 0, 0)` }}
        className="fixed -bottom-1 -inset-x-6 pointer-events-none z-30 transition-transform duration-300 ease-out opacity-80 select-none"
      >
        <svg viewBox="0 0 1440 72" preserveAspectRatio="none" className="w-full h-10 sm:h-14">
          <path
            d="M0,44 Q180,18 360,42 T720,38 T1080,44 T1440,34 L1440,72 L0,72 Z"
            fill="rgba(253, 251, 247, 0.72)"
          />
          <path
            d="M0,54 Q220,30 480,50 T960,46 T1440,52 L1440,72 L0,72 Z"
            fill="rgba(241, 234, 218, 0.85)"
          />
          {/* Left & Right Miniature Pine Trees on Snowbank */}
          <g transform="translate(150, 12)">
            <polygon points="14,0 28,36 0,36" fill="#173D2D" />
            <circle cx="14" cy="2" r="2.5" fill="#D4AF37" />
          </g>
          <g transform="translate(185, 22)">
            <polygon points="10,0 20,26 0,26" fill="#1E4D39" />
            <circle cx="10" cy="12" r="1.8" fill="#8B1E2E" />
          </g>
          <g transform="translate(1240, 14)">
            <polygon points="14,0 28,34 0,34" fill="#173D2D" />
            <circle cx="14" cy="2" r="2.5" fill="#D4AF37" />
          </g>
          <g transform="translate(1205, 24)">
            <polygon points="10,0 20,24 0,24" fill="#1E4D39" />
            <circle cx="10" cy="11" r="1.8" fill="#D4AF37" />
          </g>
        </svg>
      </div>

      {/* 5. Slim Floating Festive Pill with Christmas Music Toggle */}
      {!bannerDismissed && (
        <div
          dir={isArabic ? 'rtl' : 'ltr'}
          className="fixed top-[66px] sm:top-[78px] left-1/2 -translate-x-1/2 z-[47] px-3 py-1.5 rounded-full bg-gradient-to-r from-[#5A1220]/95 via-[#173D2D]/95 to-[#5A1220]/95 border border-[#D4AF37]/60 shadow-lg backdrop-blur-md text-[#FDFBF7] flex items-center gap-2 text-[10px] sm:text-xs font-display tracking-wider whitespace-nowrap max-w-[92vw]"
        >
          <Sparkles size={13} className="text-[#D4AF37] shrink-0" />
          <span className="truncate">
            {isArabic
              ? '🎄 موسم أعياد الكريسماس — دار لافينوس'
              : '🎄 Joyeux Noël — L’VENUS Festive Atelier'}
          </span>
          <button
            type="button"
            data-christmas-music-btn="true"
            onClick={toggleMusic}
            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] border transition-colors cursor-pointer shrink-0 ${
              musicOn
                ? 'bg-[#D4AF37] text-[#14110F] border-[#D4AF37] font-semibold'
                : 'bg-white/10 text-[#DFCA9B] border-[#D4AF37]/40 hover:bg-white/20'
            }`}
            title={isArabic ? 'تشغيل/إيقاف موسيقى الكريسماس' : 'Toggle Christmas chimes'}
          >
            {musicOn ? <Volume2 size={11} /> : <VolumeX size={11} />}
            <span>
              {isArabic
                ? musicOn
                  ? 'الموسيقى: شغالة'
                  : 'تشغيل الموسيقى'
                : musicOn
                ? 'Music: ON'
                : 'Play Music'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label={isArabic ? 'إخفاء الشريط' : 'Dismiss festive banner'}
            className="p-0.5 rounded-full hover:bg-white/15 text-[#DFCA9B] cursor-pointer shrink-0"
          >
            <X size={12} />
          </button>
        </div>
      )}
    </>
  );
};
