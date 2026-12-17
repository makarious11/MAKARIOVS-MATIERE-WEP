'use client';

import React, { useEffect, useState } from 'react';
import { TrendingUp, ShoppingCart, Award, CheckCircle2 } from 'lucide-react';

interface OrderLike {
  id: string;
  total: number;
  status: string;
  paymentStatus?: string;
  items?: string;
}

export function AdminKpiStrip({ orders, isArabic }: { orders: OrderLike[]; isArabic: boolean }) {
  const [abandonedCount, setAbandonedCount] = useState<number>(0);

  useEffect(() => {
    fetch('/api/v1/checkout/abandoned', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (typeof j?.count === 'number') setAbandonedCount(j.count);
      })
      .catch(() => {});
  }, []);

  const activeOrders = orders.filter((o) => o.status !== 'Cancelled');
  const totalRev = activeOrders.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const aov = activeOrders.length > 0 ? Math.round(totalRev / activeOrders.length) : 0;

  const verifiedCount = activeOrders.filter(
    (o) => o.paymentStatus === 'verified' || o.status === 'Delivered' || o.status === 'Shipped'
  ).length;
  const verifiedRate = activeOrders.length > 0 ? Math.round((verifiedCount / activeOrders.length) * 100) : 0;

  // Top item name frequency
  const freq = new Map<string, number>();
  for (const o of activeOrders) {
    const parts = String(o.items || '').split(',');
    for (const raw of parts) {
      const clean = raw.replace(/\(.*?\)|×\s*\d+/g, '').trim();
      if (!clean) continue;
      freq.set(clean, (freq.get(clean) || 0) + 1);
    }
  }
  let topProduct = isArabic ? 'لا يوجد بعد' : 'None yet';
  let maxCount = 0;
  for (const [name, c] of freq.entries()) {
    if (c > maxCount) {
      maxCount = c;
      topProduct = name;
    }
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <div className="p-4 rounded-2xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/25 space-y-1">
        <div className="flex items-center justify-between text-[#B08D57]">
          <span className="text-[10px] uppercase tracking-wider font-display">
            {isArabic ? 'متوسط قيمة الطلب (AOV)' : 'Avg Order Value (AOV)'}
          </span>
          <TrendingUp size={15} />
        </div>
        <p className="font-display text-xl sm:text-2xl font-bold text-[#14110F] dark:text-[#FBF6EE]">
          {aov.toLocaleString()} <span className="text-xs font-normal text-[#B08D57]">{isArabic ? 'ج.م' : 'EGP'}</span>
        </p>
      </div>

      <div className="p-4 rounded-2xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/25 space-y-1">
        <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400">
          <span className="text-[10px] uppercase tracking-wider font-display">
            {isArabic ? 'نسبة التأكيد/الشحن' : 'Confirmed / Fulfilled'}
          </span>
          <CheckCircle2 size={15} />
        </div>
        <p className="font-display text-xl sm:text-2xl font-bold text-[#14110F] dark:text-[#FBF6EE]">
          {verifiedRate}%
        </p>
      </div>

      <div className="p-4 rounded-2xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/25 space-y-1">
        <div className="flex items-center justify-between text-[#6B0F26] dark:text-[#F5B0C2]">
          <span className="text-[10px] uppercase tracking-wider font-display">
            {isArabic ? 'سلات متروكة نشطة' : 'Active Abandoned Carts'}
          </span>
          <ShoppingCart size={15} />
        </div>
        <p className="font-display text-xl sm:text-2xl font-bold text-[#14110F] dark:text-[#FBF6EE]">
          {abandonedCount}
        </p>
      </div>

      <div className="p-4 rounded-2xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/25 space-y-1">
        <div className="flex items-center justify-between text-[#B08D57]">
          <span className="text-[10px] uppercase tracking-wider font-display">
            {isArabic ? 'الأكثر طلباً' : 'Top Seller'}
          </span>
          <Award size={15} />
        </div>
        <p className="text-xs sm:text-sm font-semibold text-[#14110F] dark:text-[#FBF6EE] truncate" title={topProduct}>
          {topProduct}
        </p>
      </div>
    </div>
  );
}
