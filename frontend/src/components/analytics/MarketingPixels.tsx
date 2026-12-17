'use client';

import React, { useEffect } from 'react';
import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { isAdminRoute } from '@/lib/constants';

const META_PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() || '';
const TIKTOK_PIXEL_ID = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID?.trim() || '';
const GA4_ID = process.env.NEXT_PUBLIC_GA4_ID?.trim() || '';
const CLARITY_ID = process.env.NEXT_PUBLIC_CLARITY_ID?.trim() || '';

export const MarketingPixels: React.FC = () => {
  const pathname = usePathname();
  const onAdmin = isAdminRoute(pathname);

  useEffect(() => {
    if (onAdmin || typeof window === 'undefined') return;
    try {
      if (META_PIXEL_ID && typeof window.fbq === 'function') {
        window.fbq('track', 'PageView');
      }
      if (TIKTOK_PIXEL_ID && window.ttq?.page) {
        window.ttq.page();
      }
      if (GA4_ID && typeof window.gtag === 'function') {
        window.gtag('config', GA4_ID, { page_path: pathname });
      }
    } catch {}
  }, [pathname, onAdmin]);

  if (onAdmin || (!META_PIXEL_ID && !TIKTOK_PIXEL_ID && !GA4_ID && !CLARITY_ID)) {
    return null;
  }

  return (
    <>
      {META_PIXEL_ID && (
        <Script id="lv-meta-pixel" strategy="afterInteractive">
          {`
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', '${META_PIXEL_ID.replace(/[^0-9]/g, '')}');
            fbq('track', 'PageView');
          `}
        </Script>
      )}

      {GA4_ID && (
        <>
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_ID)}`}
            strategy="afterInteractive"
          />
          <Script id="lv-ga4-init" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              window.gtag = gtag;
              gtag('js', new Date());
              gtag('config', '${GA4_ID.replace(/[^A-Za-z0-9\-]/g, '')}');
            `}
          </Script>
        </>
      )}

      {TIKTOK_PIXEL_ID && (
        <Script id="lv-tiktok-pixel" strategy="afterInteractive">
          {`
            !function (w, d, t) {
              w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];
              ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"],
              ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};
              for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);
              ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e},
              ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";
              ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};
              var o=document.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;
              var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};
              ttq.load('${TIKTOK_PIXEL_ID.replace(/[^A-Za-z0-9]/g, '')}');
              ttq.page();
            }(window, document, 'ttq');
          `}
        </Script>
      )}

      {CLARITY_ID && (
        <Script id="lv-clarity-init" strategy="afterInteractive">
          {`
            (function(c,l,a,r,i,t,y){
              c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
              t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
              y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
            })(window, document, "clarity", "script", "${CLARITY_ID.replace(/[^A-Za-z0-9]/g, '')}");
          `}
        </Script>
      )}
    </>
  );
};
