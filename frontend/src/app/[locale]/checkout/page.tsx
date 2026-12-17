'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { ArrowRight, ArrowLeft, ShieldCheck, MapPin, Navigation, ExternalLink, AlertTriangle, Sparkles } from 'lucide-react';
import { Price } from '@/components/ui/Price';
import { useCartStore } from '@/store/cartStore';
import { CheckoutProgress } from '@/components/checkout/CheckoutProgress';
import { GovernorateSelect, EGYPT_GOVERNORATES, GovernorateOption } from '@/components/checkout/GovernorateSelect';
import {
  PaymentMethodSelector,
  PaymentMethodType,
  type TransferProofState,
} from '@/components/checkout/PaymentMethodSelector';
import { OrderSummary } from '@/components/checkout/OrderSummary';
import { BotanicalPattern } from '@/components/ui/BotanicalPattern';
import { saveNewOrderToStorage, MaisonOrder, playLuxuryChime } from '@/lib/orders';
import { getCurrentPatron, registerPatron } from '@/lib/patronAuth';
import { FREE_SHIPPING_THRESHOLD_EGP } from '@/lib/constants';
import { trackCommerceEvent } from '@/lib/analytics';
import {
  parseNominatimLocation,
  checkGovernorateMismatch,
  getDistrictPlaceholder,
  detectGovernorateFromText,
} from '@/lib/addressIntelligence';

export default function CheckoutPage() {
  const router = useRouter();
  const pathname = usePathname();
  const isArabic = Boolean(pathname?.startsWith('/ar'));
  const { items, subtotal, discount, coupon, clearCart } = useCartStore();

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [selectedGov, setSelectedGov] = useState<GovernorateOption>(EGYPT_GOVERNORATES[0]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('cod');
  const [transferProof, setTransferProof] = useState<TransferProofState | null>(null);
  const [idempotencyKey] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Form Fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [hasWhatsAppOnPhone, setHasWhatsAppOnPhone] = useState(true);
  const [whatsappPhone, setWhatsappPhone] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [mapLocation, setMapLocation] = useState<{ lat: number; lng: number; address?: string } | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [locationSuccess, setLocationSuccess] = useState(false);

  // Field validation errors
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Auto-fill logged-in patron details
  useEffect(() => {
    const patron = getCurrentPatron();
    if (patron) {
      if (patron.name) setFullName(patron.name);
      if (patron.phone) setPhone(patron.phone);
      if (patron.email) setEmail(patron.email);
      if (patron.address) setStreetAddress(patron.address);
      if (patron.city) setCity(patron.city);
    }
  }, []);

  const [freeShippingThreshold, setFreeShippingThreshold] = useState<number>(FREE_SHIPPING_THRESHOLD_EGP);

  useEffect(() => {
    fetch('/api/v1/store-settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.data && typeof j.data.freeShippingThresholdEgp === 'number') {
          setFreeShippingThreshold(j.data.freeShippingThresholdEgp);
        }
      })
      .catch(() => {});
  }, []);

  const shippingFee =
    freeShippingThreshold > 0 && subtotal >= freeShippingThreshold ? 0 : selectedGov.fee;

  const couponAllowedPayments: string[] | null =
    (coupon as any)?.allowed_payment_methods?.length > 0
      ? (coupon as any).allowed_payment_methods
      : coupon?.code?.toUpperCase() === 'LVENUS10'
      ? ['instapay', 'vodafone_cash']
      : null;
  const isCouponEligibleForPayment =
    !coupon || !couponAllowedPayments || couponAllowedPayments.includes(paymentMethod);
  const effectiveDiscount = isCouponEligibleForPayment ? discount : 0;
  const orderTotal = subtotal + shippingFee - effectiveDiscount;

  useEffect(() => {
    if (items.length > 0 && subtotal > 0) {
      trackCommerceEvent('InitiateCheckout', {
        content_ids: items.map((i) => i.product.slug),
        value: orderTotal,
        currency: 'EGP',
        quantity: items.reduce((s, i) => s + i.quantity, 0),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Egyptian phone validator: (+20 or 010/011/012/015)
  const validatePhone = (num: string): boolean => {
    const cleaned = num.replace(/[\s-]/g, '');
    const egRegex = /^(\+20|0020|0)?1[0125][0-9]{8}$/;
    return egRegex.test(cleaned);
  };

  // Smart address/governorate mismatch detection
  const addressMismatch = useMemo(
    () => checkGovernorateMismatch(selectedGov.value, streetAddress, city),
    [selectedGov.value, streetAddress, city]
  );

  // Egyptian GPS Geolocation & Map Picker (auto-syncs governorate & city)
  const handleGetLocation = () => {
    if (!navigator.geolocation) {
      alert(isArabic ? 'خدمة تحديد الموقع الجغرافي غير مدعومة في متصفحك.' : 'Geolocation is not supported in your browser.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setMapLocation({ lat, lng });
        setLocationSuccess(true);
        setIsLocating(false);

        // Try reverse geocoding via OpenStreetMap Nominatim
        try {
          const res = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&accept-language=${isArabic ? 'ar' : 'en'}`
          );
          const data = await res.json();
          if (data) {
            const parsed = parseNominatimLocation(data);
            if (parsed.governorate) {
              setSelectedGov(parsed.governorate);
            }
            if (parsed.city) {
              setCity(parsed.city);
            }
            if (data.display_name) {
              setStreetAddress(data.display_name);
              setMapLocation({ lat, lng, address: data.display_name });
            }
            setErrors((prev) => {
              const next = { ...prev };
              delete next.governorate;
              delete next.streetAddress;
              return next;
            });
          }
        } catch {}
      },
      () => {
        setIsLocating(false);
        alert(
          isArabic
            ? 'تعذر تحديد موقعك بدقة، يمكنك كتابة العنوان يدوياً بالتفصيل أو السماح للمتصفح بالوصول للموقع.'
            : 'Unable to detect your exact location. Please enter your address manually or allow location access.'
        );
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const validateStep1 = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!fullName.trim() || fullName.trim().length < 3) {
      newErrors.fullName = isArabic
        ? 'يرجى إدخال الاسم بالكامل (٣ أحرف على الأقل)'
        : 'Please enter your full name (minimum 3 characters)';
    }

    const isFakePhone = (raw: string) => {
      const digits = raw.replace(/\D/g, '');
      const tail = digits.slice(-8);
      if (/^(\d)\1{7}$/.test(tail) || /(\d)\1{6,}/.test(digits)) return true;
      if (digits.endsWith('12345678') || digits.endsWith('87654321') || digits === '01234567890') return true;
      return false;
    };

    if (!phone.trim()) {
      newErrors.phone = isArabic
        ? 'رقم الموبايل مطلوب لتأكيد التوصيل مع المندوب'
        : 'Phone number is required for courier delivery';
    } else if (!validatePhone(phone) || isFakePhone(phone)) {
      newErrors.phone = isArabic
        ? 'يرجى إدخال رقم موبايل مصري حقيقي وصحيح (11 رقم يبدأ بـ 010/011/012/015)'
        : 'Please enter a real Egyptian mobile number (11 digits starting with 010/011/012/015)';
    }

    if (!hasWhatsAppOnPhone) {
      if (!whatsappPhone.trim() || !validatePhone(whatsappPhone) || isFakePhone(whatsappPhone)) {
        newErrors.whatsappPhone = isArabic
          ? 'يرجى إدخال رقم واتساب مصري صحيح لمتابعة وتأكيد الطلب'
          : 'Please enter a valid Egyptian WhatsApp number for order confirmation';
      }
    }

    if (!streetAddress.trim() || streetAddress.trim().length < 5) {
      newErrors.streetAddress = isArabic
        ? 'يرجى كتابة العنوان بالتفصيل (اسم الشارع ورقم العقار)'
        : 'Please enter your street address and building number';
    }

    if (addressMismatch.hasMismatch && addressMismatch.detectedGov) {
      const targetGov = addressMismatch.detectedGov;
      newErrors.governorate = isArabic
        ? `تعارض في العنوان: ${addressMismatch.source === 'city' ? 'المدينة/الحي' : 'العنوان التفصيلي'} يشير إلى محافظة "${targetGov.name_ar}" وليس "${selectedGov.name_ar}". يرجى تصحيح المحافظة أو العنوان.`
        : `Address mismatch: your ${addressMismatch.source === 'city' ? 'city/district' : 'street address'} points to ${targetGov.name_en}, not ${selectedGov.name_en}. Please align them before continuing.`;
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const validateStep2 = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (paymentMethod === 'instapay' || paymentMethod === 'vodafone_cash') {
      if (!transferProof?.screenshotHash) {
        newErrors.paymentProof = isArabic
          ? 'يرجى رفع صورة (سكرين شوت) التحويل لتحليلها قبل المتابعة.'
          : 'Please upload your transfer screenshot for real-time analysis before continuing.';
      } else if (
        transferProof.ocr?.channelDetected &&
        transferProof.ocr.channelDetected !== 'unknown' &&
        transferProof.ocr.channelDetected !== paymentMethod
      ) {
        const detectedLabel =
          transferProof.ocr.channelDetected === 'instapay'
            ? isArabic ? 'انستاباي (InstaPay)' : 'InstaPay'
            : isArabic ? 'فودافون كاش / محفظة إلكترونية' : 'Vodafone Cash / Wallet';
        const selectedLabel =
          paymentMethod === 'instapay'
            ? isArabic ? 'انستاباي (InstaPay)' : 'InstaPay'
            : isArabic ? 'فودافون كاش' : 'Vodafone Cash';
        newErrors.paymentProof = isArabic
          ? `تعارض طريقة الدفع: الإيصال المرفوع من تطبيق «${detectedLabel}» وليس «${selectedLabel}». اضغط على زر التبديل التلقائي أو ارفع الإيصال الصحيح.`
          : `Payment app mismatch: screenshot was detected from ${detectedLabel}, not ${selectedLabel}. Use Auto-Switch or upload the matching receipt.`;
      } else if (
        transferProof.ocr?.detectedAmount &&
        Math.abs(transferProof.ocr.detectedAmount - orderTotal) > 5
      ) {
        newErrors.paymentProof = isArabic
          ? `المبلغ المقروء في الإيصال (${transferProof.ocr.detectedAmount} ج.م) لا يطابق قيمة الطلب (${orderTotal} ج.م).`
          : `Detected receipt amount (${transferProof.ocr.detectedAmount} EGP) does not match total (${orderTotal} EGP).`;
      } else if (
        (!transferProof.referenceId || transferProof.referenceId.trim().length < 4) &&
        !validatePhone(transferProof.senderPhone || '')
      ) {
        newErrors.paymentProof = isArabic
          ? 'يرجى تأكيد رقم العملية أو رقم المرسل المستخرج من الإيصال.'
          : 'Please confirm the transaction reference ID or sender mobile number from your receipt.';
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNextStep = () => {
    if (currentStep === 1) {
      if (!validateStep1()) return;
      // Non-blocking abandoned checkout lead capture (auto-cleared on order completion)
      void fetch('/api/v1/checkout/abandoned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fullName,
          phone,
          governorate: selectedGov.name_ar || selectedGov.name_en,
          subtotal,
          itemsSummary: items.map((i) => `${i.product.name_ar} (${i.variant.size_ml}ml)×${i.quantity}`).join('، '),
        }),
      }).catch(() => {});
      setCurrentStep(2);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (currentStep === 2) {
      if (!validateStep2()) return;
      setCurrentStep(3);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrevStep = () => {
    if (currentStep === 2) setCurrentStep(1);
    else if (currentStep === 3) setCurrentStep(2);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePlaceOrder = async () => {
    if (isSubmitting) return;
    const validItems = items.filter((i) => i.quantity > 0 && (i.variant.stock ?? 0) > 0);
    if (validItems.length === 0 || subtotal <= 0) {
      setSubmitError(
        isArabic
          ? 'لا يمكن إتمام الطلب: الحقيبة فارغة أو تحتوي على منتجات غير متوفرة في المخزون.'
          : 'Cannot place order: your bag is empty or contains out-of-stock items.'
      );
      return;
    }

    if ((paymentMethod === 'instapay' || paymentMethod === 'vodafone_cash') && !validateStep2()) {
      setCurrentStep(2);
      return;
    }

    setIsSubmitting(true);
    setSubmitError('');

    try {
      // 1. Submit strictly to Server API with Idempotency-Key (never trust client calculations!)
      const res = await fetch('/api/v1/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          name: fullName,
          phone,
          email,
          governorate: selectedGov.value,
          city: city || selectedGov.name_en,
          address: streetAddress,
          whatsapp_phone: hasWhatsAppOnPhone ? phone : whatsappPhone.trim(),
          notes:
            !hasWhatsAppOnPhone && whatsappPhone.trim()
              ? `${orderNotes ? `${orderNotes} | ` : ''}WhatsApp: ${whatsappPhone.trim()}`
              : orderNotes,
          payment_method: paymentMethod,
          payment_proof:
            paymentMethod === 'instapay' || paymentMethod === 'vodafone_cash'
              ? {
                  screenshotHash: transferProof?.screenshotHash,
                  referenceId: transferProof?.referenceId,
                  senderPhone: transferProof?.senderPhone,
                  ocr: transferProof?.ocr
                    ? {
                        detectedAmount: transferProof.ocr.detectedAmount,
                        referenceId: transferProof.ocr.referenceId,
                        senderIdentifier: transferProof.ocr.senderIdentifier,
                        recipientMatched: transferProof.ocr.recipientMatched,
                        confidence: transferProof.ocr.confidence,
                        channelDetected: transferProof.ocr.channelDetected,
                        channelConfidence: transferProof.ocr.channelConfidence,
                        channelEvidence: transferProof.ocr.channelEvidence,
                        rawTextLength: transferProof.ocr.rawTextLength,
                      }
                    : undefined,
                }
              : undefined,
          map_coords: mapLocation ? { lat: mapLocation.lat, lng: mapLocation.lng } : undefined,
          map_url: mapLocation ? `https://www.google.com/maps?q=${mapLocation.lat},${mapLocation.lng}` : undefined,
          coupon_code: isCouponEligibleForPayment ? coupon?.code : undefined,
          items: validItems.map((i) => ({
            product_id: i.product.id,
            product_slug: i.product.slug,
            variant_id: i.variant.id,
            quantity: i.quantity,
          })),
        }),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data?.order_number) {
        setSubmitError(
          (isArabic ? json?.message_ar : json?.message) ||
            json?.message_ar ||
            json?.message ||
            (isArabic
              ? 'تعذر تأكيد الطلب من الخادم. يرجى مراجعة البيانات والمحاولة مرة أخرى.'
              : 'Server validation rejected this order. Please review your details and try again.')
        );
        return;
      }

      const serverData = json.data;
      const orderNumber: string = serverData.order_number;
      const verifiedTotal: number = serverData.pricing?.total || orderTotal;
      const serverStatus = serverData.status as MaisonOrder['status'];
      const serverPaymentStatus = serverData.payment?.status;
      const isInstantlyVerified = Boolean(serverData.payment?.verified);

      // Save guest checkout info temporarily in sessionStorage so /orders/success can offer 1-step account creation
      try {
        sessionStorage.setItem(
          'lv_last_order_guest',
          JSON.stringify({
            orderNumber,
            name: fullName,
            phone,
            email,
            governorate: selectedGov.name_en,
            city: city || selectedGov.name_en,
            address: streetAddress,
          })
        );
      } catch {}

      // 2. Ensure patron profile is saved locally
      registerPatron({
        name: fullName,
        phone,
        email,
        address: streetAddress,
        city: city || selectedGov.name_en,
        governorate: selectedGov.name_en,
        allowExisting: true,
      });

      // 3. Mirror authoritative server order into client storage
      const itemsSummary = validItems
        .map((i) => `${i.product.name_en} (${i.variant.size_ml}ml) × ${i.quantity}`)
        .join(', ');

      const newMaisonOrder: MaisonOrder = {
        id: orderNumber,
        customer: fullName,
        phone,
        gov: `${selectedGov.name_en} — ${city || selectedGov.name_en}`,
        items: itemsSummary || "L\u2019VENUS Collection",
        total: verifiedTotal,
        payment:
          paymentMethod === 'cod'
            ? 'COD'
            : paymentMethod === 'instapay'
            ? 'InstaPay'
            : paymentMethod === 'vodafone_cash'
            ? 'Vodafone Cash'
            : 'Paymob Card',
        paymentStatus: serverPaymentStatus,
        paymentRef: transferProof?.referenceId || undefined,
        status: serverStatus || (paymentMethod === 'cod' ? 'Processing' : 'Pending Payment'),
        date: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
        is_new: true,
        items_detail: validItems.map((i) => ({
          product_id: i.product.id,
          product_slug: i.product.slug,
          name_en: i.product.name_en,
          name_ar: i.product.name_ar,
          size_ml: i.variant.size_ml,
          price: i.variant.price,
          quantity: i.quantity,
          image:
            (i.product as any).images?.bottle ||
            (i.product as any).images?.hero ||
            (Array.isArray(i.product.images) ? i.product.images[0]?.url : undefined) ||
            '/images/products/la-fleur-du-nil-bottle.jpg',
        })),
        map_coords: mapLocation ? { lat: mapLocation.lat, lng: mapLocation.lng } : undefined,
        map_url: mapLocation ? `https://www.google.com/maps?q=${mapLocation.lat},${mapLocation.lng}` : undefined,
      };

      saveNewOrderToStorage(newMaisonOrder);

      trackCommerceEvent('Purchase', {
        order_id: orderNumber,
        value: verifiedTotal,
        currency: 'EGP',
        content_ids: validItems.map((i) => i.product.slug),
        quantity: validItems.reduce((s, i) => s + i.quantity, 0),
        items: validItems.map((i) => ({
          id: i.product.slug,
          name: isArabic ? i.product.name_ar : i.product.name_en,
          price: i.variant.price,
          quantity: i.quantity,
        })),
      });

      // 4. Handle Local Card Gateway (Paymob Egypt 3D-Secure)
      if (paymentMethod === 'card') {
        const payRes = await fetch('/api/v1/payments/paymob/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_number: orderNumber }),
        });
        const payJson = await payRes.json().catch(() => null);
        if (payRes.ok && payJson?.iframeUrl) {
          clearCart();
          window.location.assign(payJson.iframeUrl);
          return;
        }
        setSubmitError(
          isArabic
            ? 'بوابة الدفع الإلكتروني بالبطاقة غير مفعلة حالياً (مفاتيح Paymob غير مضبوطة في السيرفر). يمكنك الدفع عبر InstaPay أو فودافون كاش أو عند الاستلام.'
            : payJson?.message || 'Paymob card gateway is not configured on the server yet. Please choose InstaPay, Vodafone Cash, or COD.'
        );
        return;
      }

      // 5. Clear cart & chime
      playLuxuryChime();
      clearCart();

      // 6. InstaPay / Vodafone Cash stay in Live Verification Waiting Screen until SMS matches!
      if ((paymentMethod === 'instapay' || paymentMethod === 'vodafone_cash') && !isInstantlyVerified) {
        router.push(isArabic ? `/ar/orders/verify/${orderNumber}` : `/orders/verify/${orderNumber}`);
        return;
      }

      // 7. Verified or COD -> Success page
      router.push(isArabic ? `/ar/orders/success?number=${orderNumber}` : `/orders/success?number=${orderNumber}`);
    } catch {
      setSubmitError(
        isArabic
          ? 'حدث خطأ أثناء الاتصال بالخادم لتأكيد الطلب. يرجى المحاولة مجدداً.'
          : 'Network error while verifying your order. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="min-h-screen bg-[#FBF6EE] dark:bg-[#17040A] text-[#14110F] dark:text-[#FBF6EE] pt-36 pb-24 flex flex-col items-center justify-center px-4 text-center transition-colors duration-200">
        <h1 className="font-display text-2xl uppercase tracking-widest text-[#14110F] dark:text-[#FBF6EE]">
          {isArabic ? 'حقيبة التسوق فارغة' : 'Your bag is empty'}
        </h1>
        <button
          onClick={() => router.push(isArabic ? '/ar/shop' : '/shop')}
          className="mt-6 px-8 py-3 rounded-full bg-[#14110F] dark:bg-[#6B0F26] text-[#FBF6EE] font-display text-xs uppercase tracking-widest cursor-pointer hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] transition-colors"
        >
          {isArabic ? 'العودة إلى المتجر' : 'Return to Shop'}
        </button>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#FBF6EE] dark:bg-[#17040A] text-[#14110F] dark:text-[#FBF6EE] pt-32 pb-24 transition-colors duration-200">
      <BotanicalPattern opacity={0.04} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Title & Progress Header */}
        <div className="text-center max-w-xl mx-auto mb-8 space-y-2">
          <span className="font-display text-xs tracking-widest3 uppercase text-[#B08D57]">
            {isArabic ? 'دار الأناقة والفخامة — القاهرة · باريس' : 'Maison de Luxe — Le Caire · Paris'}
          </span>
          <h1 className="font-display text-3xl sm:text-4xl uppercase tracking-widest text-[#14110F] dark:text-[#FBF6EE]">
            {isArabic ? 'إتمام الطلب الآمن' : 'Secure Checkout'}
          </h1>
        </div>

        {/* 3-Step Animated Progress Bar */}
        <CheckoutProgress currentStep={currentStep} isArabic={isArabic} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start mt-8">
          {/* Main Form Steps Column */}
          <div className="lg:col-span-7 bg-[#F2E6D5]/50 dark:bg-[#260711] p-6 sm:p-10 rounded-3xl border border-[#B08D57]/30 shadow-sm space-y-8">
            {/* ======================================================== */}
            {/* STEP 1: Contact & Shipping                                */}
            {/* ======================================================== */}
            {currentStep === 1 && (
              <div className="space-y-6">
                <div className="border-b border-[#B08D57]/30 pb-4">
                  <h2 className="font-display text-lg uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                    {isArabic ? '١. بيانات التواصل وعنوان الاستلام' : '1. Patron Contact & Egyptian Delivery Address'}
                  </h2>
                  <p className="font-body text-xs text-[#3A332D]/70 dark:text-[#DFCA9B]/80 mt-1">
                    {isArabic
                      ? 'يرجى إدخال بياناتك بدقة لتأكيد الشحن ومتابعة مسار الطلب.'
                      : 'Please provide your contact details for delivery confirmation and tracking.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Full Name */}
                  <div className="sm:col-span-2 space-y-1.5">
                    <label className="block font-display text-xs uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                      {isArabic ? 'الاسم بالكامل *' : 'Full Name *'}
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={isArabic ? 'مثال: مكاريوس بطرس' : 'e.g. Makarious Boutros'}
                      className={`w-full p-3.5 rounded-xl bg-[#FBF6EE] dark:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] border font-body text-xs focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#B08D57] ${
                        errors.fullName ? 'border-red-500' : 'border-[#B08D57]/40'
                      }`}
                    />
                    {errors.fullName && <p className="text-[11px] text-red-500">{errors.fullName}</p>}
                  </div>

                  {/* Phone */}
                  <div className="space-y-1.5">
                    <label className="block font-display text-xs uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                      {isArabic ? 'رقم الموبايل المصري *' : 'Egyptian Mobile Number *'}
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01210593766"
                      dir="ltr"
                      className={`w-full p-3.5 rounded-xl bg-[#FBF6EE] dark:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] border font-body text-xs focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#B08D57] ${
                        errors.phone ? 'border-red-500' : 'border-[#B08D57]/40'
                      }`}
                    />
                    {errors.phone && <p className="text-[11px] text-red-500">{errors.phone}</p>}
                  </div>

                  {/* Email */}
                  <div className="space-y-1.5">
                    <label className="block font-display text-xs uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                      {isArabic ? 'البريد الإلكتروني (اختياري)' : 'Email Address (Optional)'}
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@lvenus.com"
                      dir="ltr"
                      className="w-full p-3.5 rounded-xl bg-[#FBF6EE] dark:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] border border-[#B08D57]/40 font-body text-xs focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#B08D57]"
                    />
                  </div>

                  {/* WhatsApp Confirmation Checkbox + Alternate WhatsApp Number */}
                  <div className="sm:col-span-2 p-3.5 rounded-2xl bg-emerald-600/8 dark:bg-emerald-950/30 border border-emerald-600/30 space-y-3">
                    <label className="flex items-center gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={hasWhatsAppOnPhone}
                        onChange={(e) => {
                          setHasWhatsAppOnPhone(e.target.checked);
                          if (e.target.checked) setWhatsappPhone('');
                        }}
                        className="w-4 h-4 accent-emerald-600 rounded cursor-pointer"
                      />
                      <span className="text-xs font-medium text-[#14110F] dark:text-[#FBF6EE]">
                        {isArabic
                          ? 'هذا الرقم عليه واتساب لتأكيد الطلب ومتابعة الشحن (مهم لسرعة التوصيل)'
                          : 'This number has WhatsApp for instant order confirmation & delivery tracking'}
                      </span>
                    </label>

                    {!hasWhatsAppOnPhone && (
                      <div className="space-y-1.5 pt-1">
                        <label className="block font-display text-xs uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                          {isArabic ? 'رقم الواتساب الخاص بك *' : 'Your WhatsApp Number *'}
                        </label>
                        <input
                          type="tel"
                          value={whatsappPhone}
                          onChange={(e) => setWhatsappPhone(e.target.value)}
                          placeholder="01012345678"
                          dir="ltr"
                          className={`w-full p-3 rounded-xl bg-[#FBF6EE] dark:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] border font-body text-xs focus:outline-none focus:border-emerald-600 ${
                            errors.whatsappPhone ? 'border-red-500' : 'border-emerald-600/40'
                          }`}
                        />
                        {errors.whatsappPhone && <p className="text-[11px] text-red-500">{errors.whatsappPhone}</p>}
                      </div>
                    )}
                  </div>

                  {/* Governorate */}
                  <div className="sm:col-span-2 space-y-2">
                    <GovernorateSelect
                      value={selectedGov.value}
                      onChange={(gov) => {
                        setSelectedGov(gov);
                        const cityGov = detectGovernorateFromText(city);
                        if (cityGov && cityGov.value !== gov.value) {
                          setCity('');
                        }
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.governorate;
                          return next;
                        });
                      }}
                      isArabic={isArabic}
                      error={errors.governorate}
                    />

                    {/* Smart Mismatch Auto-Fix Banner */}
                    {addressMismatch.hasMismatch && addressMismatch.detectedGov && (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                        <div className="flex items-start gap-2 text-amber-800 dark:text-amber-200">
                          <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                          <span>
                            {isArabic
                              ? `تنبيه ذكي: ${addressMismatch.source === 'city' ? 'الحي' : 'العنوان'} يشير إلى محافظة "${addressMismatch.detectedGov.name_ar}" وليس "${selectedGov.name_ar}".`
                              : `Smart Check: Your ${addressMismatch.source === 'city' ? 'district' : 'address'} belongs to ${addressMismatch.detectedGov.name_en}, not ${selectedGov.name_en}.`}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (addressMismatch.detectedGov) {
                              setSelectedGov(addressMismatch.detectedGov);
                              setErrors((prev) => {
                                const next = { ...prev };
                                delete next.governorate;
                                return next;
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-white text-[11px] font-medium shrink-0 cursor-pointer transition-colors"
                        >
                          <Sparkles size={12} />
                          <span>
                            {isArabic
                              ? `تصحيح تلقائي إلى ${addressMismatch.detectedGov.name_ar} (${addressMismatch.detectedGov.fee} ج.م)`
                              : `Switch to ${addressMismatch.detectedGov.name_en} (${addressMismatch.detectedGov.fee} EGP)`}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* City / District */}
                  <div className="space-y-1.5">
                    <label className="block font-display text-xs uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                      {isArabic ? 'المدينة / الحي' : 'City / District'}
                    </label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder={getDistrictPlaceholder(selectedGov.value, isArabic)}
                      className="w-full p-3.5 rounded-xl bg-[#FBF6EE] dark:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] border border-[#B08D57]/40 font-body text-xs focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#B08D57]"
                    />
                  </div>

                  {/* Street Address */}
                  <div className="sm:col-span-2 space-y-2">
                    {/* Map & GPS Auto-Locate Option */}
                    <div className="p-3.5 rounded-2xl bg-[#F2E6D5]/70 dark:bg-[#1C1613] border border-[#B08D57]/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-full bg-[#6B0F26] text-white flex items-center justify-center shrink-0 shadow-sm">
                          <MapPin size={15} />
                        </div>
                        <div>
                          <span className="text-xs font-semibold text-[#14110F] dark:text-[#FBF6EE] block">
                            تحديد موقع الاستلام على الخريطة (GPS)
                          </span>
                          <span className="text-[11px] text-[#8C6E3D] dark:text-[#DFCA9B]/80 block">
                            {locationSuccess
                              ? '✓ تم تحديد إحداثيات موقعك بدقة وسيتوجه المندوب إليك مباشرة'
                              : 'بنقرة واحدة يتم التقاط موقعك الجغرافي لتسهيل وصول المندوب'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={handleGetLocation}
                          disabled={isLocating}
                          className="w-full sm:w-auto px-4 py-2 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-white text-xs font-medium transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-50"
                        >
                          <Navigation size={13} className={isLocating ? 'animate-spin' : ''} />
                          <span>{isLocating ? 'جاري تحديد موقعك...' : locationSuccess ? 'تحديث موقعي' : 'حدد موقعي على الخريطة'}</span>
                        </button>

                        {mapLocation && (
                          <a
                            href={`https://www.google.com/maps?q=${mapLocation.lat},${mapLocation.lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-3 py-2 rounded-full border border-[#B08D57]/40 text-xs text-[#8C6E3D] dark:text-[#DFCA9B] hover:bg-[#B08D57]/20 flex items-center gap-1 shrink-0"
                            title="معاينة الموقع على Google Maps"
                          >
                            <span>عرض</span>
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <label className="block font-display text-xs uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                        {isArabic ? 'العنوان بالتفصيل ورقم العقار *' : 'Detailed Street Address & Building *'}
                      </label>
                      <span className="text-[10px] text-[#8C6E3D] dark:text-[#DFCA9B]/70">
                        {isArabic ? '(أو اكتب العنوان يدوياً بالتفصيل)' : '(or enter street address manually)'}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={streetAddress}
                      onChange={(e) => setStreetAddress(e.target.value)}
                      placeholder={isArabic ? 'اسم الشارع، رقم العمارة، الدور، الشقة...' : 'Building, Street, Floor, Apartment number...'}
                      className={`w-full p-3.5 rounded-xl bg-[#FBF6EE] dark:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] border font-body text-xs focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#B08D57] ${
                        errors.streetAddress ? 'border-red-500' : 'border-[#B08D57]/40'
                      }`}
                    />
                    {errors.streetAddress && (
                      <p className="text-[11px] text-red-500">{errors.streetAddress}</p>
                    )}
                  </div>

                  {/* Special Courier Notes */}
                  <div className="sm:col-span-2 space-y-1.5">
                    <label className="block font-display text-xs uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                      {isArabic ? 'ملاحظات إضافية لمندوب التوصيل (اختياري)' : 'Delivery Instructions for Courier (Optional)'}
                    </label>
                    <textarea
                      rows={2}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder={isArabic ? 'علامة مميزة، موعد مناسب للاتصال، أو أي تعليمات...' : 'Any landmark, preferred calling time, or instructions...'}
                      className="w-full p-3 rounded-xl bg-[#FBF6EE] dark:bg-[#1C1613] text-[#14110F] dark:text-[#FBF6EE] border border-[#B08D57]/40 font-body text-xs focus:outline-none focus:border-[#6B0F26] dark:focus:border-[#B08D57]"
                    />
                  </div>
                </div>

                <div className="pt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-8 py-4 rounded-full bg-[#14110F] dark:bg-[#6B0F26] hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] text-[#FBF6EE] font-display text-xs uppercase tracking-widest3 flex items-center gap-2 transition-colors shadow-md cursor-pointer"
                  >
                    <span>{isArabic ? 'المتابعة لاختيار الدفع' : 'Continue to Payment'}</span>
                    <ArrowRight size={14} className={isArabic ? 'rotate-180' : ''} />
                  </button>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* STEP 2: Payment Gateway Selection                         */}
            {/* ======================================================== */}
            {currentStep === 2 && (
              <div className="space-y-6">
                <div className="border-b border-[#B08D57]/30 pb-4">
                  <h2 className="font-display text-lg uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                    {isArabic ? '٢. اختيار وسيلة الدفع الآمنة' : '2. Select Payment Sanctuary'}
                  </h2>
                  <p className="font-body text-xs text-[#3A332D]/70 dark:text-[#DFCA9B]/80 mt-1">
                    {isArabic
                      ? 'اختر بين الدفع نقداً عند الاستلام، أو التحويل الفوري عبر InstaPay / فودافون كاش، أو البطاقة البنكية.'
                      : 'Choose between physical payment upon arrival or secure card processing via Paymob.'}
                  </p>
                </div>

                {coupon && !isCouponEligibleForPayment && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-500/45 text-xs text-[#14110F] dark:text-[#FDFBF7] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <span>
                      {isArabic
                        ? `💡 كود الخصم (${coupon.code}) متاح عند الدفع عبر إنستا باي أو فودافون كاش فقط — اختار أحدهما لتفعيل خصم ${discount.toLocaleString()} ج.م فوراً!`
                        : `💡 Promo code (${coupon.code}) applies to InstaPay or Vodafone Cash only — switch now to unlock ${discount.toLocaleString()} EGP off!`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('instapay');
                        setTransferProof(null);
                      }}
                      className="px-3.5 py-1.5 rounded-full bg-[#6B0F26] hover:bg-[#8B1835] text-white text-[11px] font-display uppercase tracking-wider shrink-0 cursor-pointer"
                    >
                      {isArabic ? 'تفعيل بإنستا باي' : 'Use InstaPay'}
                    </button>
                  </div>
                )}

                <PaymentMethodSelector
                  method={paymentMethod}
                  onChange={(m) => {
                    setPaymentMethod(m);
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next.paymentProof;
                      return next;
                    });
                  }}
                  expectedTotal={orderTotal}
                  proof={transferProof}
                  onProofChange={(p) => {
                    setTransferProof(p);
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next.paymentProof;
                      return next;
                    });
                  }}
                  isArabic={isArabic}
                  error={errors.paymentProof}
                />

                <div className="pt-4 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    className="px-6 py-3.5 rounded-full border border-[#14110F]/30 dark:border-[#B08D57]/40 text-[#14110F] dark:text-[#FBF6EE] hover:text-[#6B0F26] dark:hover:text-[#DFCA9B] font-display text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <ArrowLeft size={14} className={isArabic ? 'rotate-180' : ''} />
                    <span>{isArabic ? 'العودة لبيانات الشحن' : 'Back to Shipping'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="px-8 py-4 rounded-full bg-[#14110F] dark:bg-[#6B0F26] hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] text-[#FBF6EE] font-display text-xs uppercase tracking-widest3 flex items-center gap-2 transition-colors shadow-md cursor-pointer font-medium"
                  >
                    <span>{isArabic ? 'مراجعة الطلب' : 'Review Order'}</span>
                    <ArrowRight size={14} className={isArabic ? 'rotate-180' : ''} />
                  </button>
                </div>
              </div>
            )}

            {/* ======================================================== */}
            {/* STEP 3: Review & Place Order                             */}
            {/* ======================================================== */}
            {currentStep === 3 && (
              <div className="space-y-6">
                <div className="border-b border-[#B08D57]/30 pb-4">
                  <h2 className="font-display text-lg uppercase tracking-wider text-[#14110F] dark:text-[#FBF6EE]">
                    {isArabic ? '٣. المراجعة النهائية وتأكيد الطلب' : '3. Final Review & Confirmation'}
                  </h2>
                  <p className="font-body text-xs text-[#3A332D]/70 dark:text-[#DFCA9B]/80 mt-1">
                    {isArabic
                      ? 'يرجى مراجعة كافة تفاصيل طلبك قبل تجهيزه وختمه بالشمع الملكي.'
                      : 'Please verify your bespoke order details before we begin sealing your vessel.'}
                  </p>
                </div>

                {/* Review Summary Grid */}
                <div className="p-5 rounded-2xl bg-[#FBF6EE] dark:bg-[#1C1613] border border-[#B08D57]/30 space-y-3 text-xs">
                  <div className="flex justify-between border-b border-[#B08D57]/20 pb-2">
                    <span className="font-display uppercase tracking-wider text-[#8C6E3D] dark:text-[#DFCA9B]">
                      {isArabic ? 'اسم العميل' : 'Patron'}
                    </span>
                    <span className="font-bold text-[#14110F] dark:text-[#FBF6EE]">{fullName}</span>
                  </div>
                  <div className="flex justify-between border-b border-[#B08D57]/20 pb-2">
                    <span className="font-display uppercase tracking-wider text-[#8C6E3D] dark:text-[#DFCA9B]">
                      {isArabic ? 'رقم الموبايل' : 'Delivery Mobile'}
                    </span>
                    <span dir="ltr" className="ltr-isolate text-[#14110F] dark:text-[#FBF6EE]">{phone}</span>
                  </div>
                  <div className="flex justify-between border-b border-[#B08D57]/20 pb-2">
                    <span className="font-display uppercase tracking-wider text-[#8C6E3D] dark:text-[#DFCA9B]">
                      {isArabic ? 'المحافظة والمدينة' : 'Governorate & City'}
                    </span>
                    <span className="text-[#14110F] dark:text-[#FBF6EE]">
                      {isArabic
                        ? `${selectedGov.name_ar}${city ? ` (${city})` : ''}`
                        : `${selectedGov.name_en} (${city || selectedGov.name_en})`}
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-[#B08D57]/20 pb-2">
                    <span className="font-display uppercase tracking-wider text-[#8C6E3D] dark:text-[#DFCA9B]">
                      {isArabic ? 'العنوان بالتفصيل' : 'Address'}
                    </span>
                    <span className="text-[#14110F] dark:text-[#FBF6EE] max-w-xs text-end truncate">
                      {streetAddress}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-display uppercase tracking-wider text-[#8C6E3D] dark:text-[#DFCA9B]">
                      {isArabic ? 'وسيلة الدفع' : 'Payment Method'}
                    </span>
                    <span className="font-semibold uppercase tracking-wider text-[#6B0F26] dark:text-[#DFCA9B]">
                      {paymentMethod === 'cod'
                        ? isArabic ? 'الدفع عند الاستلام (مصر)' : 'Cash on Delivery (Egypt)'
                        : paymentMethod === 'instapay'
                        ? isArabic ? 'تحويل انستاباي الفوري' : 'InstaPay Instant Transfer'
                        : paymentMethod === 'vodafone_cash'
                        ? isArabic ? 'فودافون كاش / المحافظ الإلكترونية' : 'Vodafone Cash / Mobile Wallet'
                        : isArabic ? 'البطاقة الائتمانية (Paymob)' : 'Credit / Debit Card (Paymob)'}
                    </span>
                  </div>
                </div>

                {submitError && (
                  <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-400">
                    {submitError}
                  </div>
                )}

                <div className="pt-4 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    disabled={isSubmitting}
                    className="px-6 py-3.5 rounded-full border border-[#14110F]/30 dark:border-[#B08D57]/40 text-[#14110F] dark:text-[#FBF6EE] hover:text-[#6B0F26] dark:hover:text-[#DFCA9B] font-display text-xs uppercase tracking-wider flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <ArrowLeft size={14} className={isArabic ? 'rotate-180' : ''} />
                    <span>{isArabic ? 'رجوع' : 'Back'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePlaceOrder}
                    disabled={isSubmitting}
                    className="px-10 py-4.5 rounded-full bg-[#14110F] dark:bg-[#6B0F26] hover:bg-[#6B0F26] dark:hover:bg-[#8B1835] text-[#FBF6EE] font-display text-xs uppercase tracking-widest3 flex items-center gap-3 transition-all duration-400 shadow-xl disabled:opacity-50 border border-[#B08D57]/40 cursor-pointer font-medium"
                  >
                    {isSubmitting ? (
                      <span>{isArabic ? 'جاري تسجيل وختم الطلب...' : 'Sealing Order...'}</span>
                    ) : (
                      <>
                        <span>
                          {isArabic ? 'تأكيد الطلب — ' : 'Place Order — '}
                          <Price amount={orderTotal} />
                        </span>
                        <ShieldCheck size={16} />
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right Sticky Summary Column */}
          <div className="lg:col-span-5 lg:sticky lg:top-28">
            <OrderSummary
              items={items}
              subtotal={subtotal}
              shippingFee={shippingFee}
              discount={effectiveDiscount}
              total={orderTotal}
              coupon={isCouponEligibleForPayment ? coupon : null}
              isArabic={isArabic}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
