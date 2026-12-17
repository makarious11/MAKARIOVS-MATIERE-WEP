'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Banknote,
  CreditCard,
  ShieldCheck,
  Smartphone,
  QrCode,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Copy,
  Check,
  ScanLine,
  Lock,
  UserCheck,
  ArrowLeftRight,
} from 'lucide-react';
import {
  analyzeTransferScreenshot,
  buildReceiptWarnings,
  parseTransferReceiptText,
  type ReceiptAnalysisResult,
} from '@/lib/receiptOcr';

export type PaymentMethodType = 'cod' | 'card' | 'instapay' | 'vodafone_cash';

export interface TransferProofState {
  screenshotHash: string;
  referenceId: string;
  senderPhone: string;
  fileName: string;
  ocr?: ReceiptAnalysisResult;
}

interface PaymentMethodSelectorProps {
  method: PaymentMethodType;
  onChange: (method: PaymentMethodType) => void;
  expectedTotal: number;
  proof: TransferProofState | null;
  onProofChange: (proof: TransferProofState | null) => void;
  isArabic?: boolean;
  error?: string;
}

export const PaymentMethodSelector: React.FC<PaymentMethodSelectorProps> = ({
  method,
  onChange,
  expectedTotal,
  proof,
  onProofChange,
  isArabic = false,
  error,
}) => {
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const lastRawTextRef = useRef<string>('');

  const [receiverInfo, setReceiverInfo] = useState({
    instapayAddress: process.env.NEXT_PUBLIC_INSTAPAY_ADDRESS || 'lvenus@instapay',
    instapayAccountName: 'Makarious — L’VENUS Maison',
    walletNumber: process.env.NEXT_PUBLIC_WALLET_NUMBER || '01210593766',
    walletAccountName: 'Makarious — L’VENUS Maison',
    integrityVerified: true,
  });

  const [enabledMethods, setEnabledMethods] = useState({
    cod: true,
    instapay: true,
    vodafone_cash: true,
    card: true,
  });

  useEffect(() => {
    fetch('/api/v1/store-settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const pm = json?.data?.enabledPaymentMethods;
        if (pm) {
          const next = {
            cod: pm.cod !== false,
            instapay: pm.instapay !== false,
            vodafone_cash: pm.vodafone_cash !== false,
            card: pm.card !== false,
          };
          setEnabledMethods(next);
          if (!next[method]) {
            const firstEnabled = (['cod', 'instapay', 'vodafone_cash', 'card'] as const).find((k) => next[k]) || 'cod';
            onChange(firstEnabled);
            onProofChange(null);
          }
        }
      })
      .catch(() => {});

    fetch('/api/v1/payments/receiver-settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data) {
          setReceiverInfo({
            instapayAddress: json.data.instapayAddress || 'lvenus@instapay',
            instapayAccountName: json.data.instapayAccountName || 'Makarious — L’VENUS Maison',
            walletNumber: json.data.walletNumber || '01210593766',
            walletAccountName: json.data.walletAccountName || 'Makarious — L’VENUS Maison',
            integrityVerified: json.data.integrityVerified !== false,
          });
        }
      })
      .catch(() => {});
  }, []);

  const merchantInstapay = receiverInfo.instapayAddress;
  const merchantWallet = receiverInfo.walletNumber;
  const merchantOwnerName =
    method === 'instapay' ? receiverInfo.instapayAccountName : receiverInfo.walletAccountName;

  const handleCopy = (value: string, key: string) => {
    try {
      navigator.clipboard.writeText(value);
      setCopiedTarget(key);
      setTimeout(() => setCopiedTarget(null), 1800);
    } catch {}
  };

  const handleScreenshotSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');

    if (!file.type.startsWith('image/')) {
      setUploadError(isArabic ? 'يرجى رفع صورة إيصال صالحة (PNG / JPG / WEBP).' : 'Please upload a valid receipt image file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError(isArabic ? 'حجم الصورة يجب أن لا يتجاوز 10 ميجابايت.' : 'Image size must be under 10 MB.');
      return;
    }

    if (method !== 'instapay' && method !== 'vodafone_cash') return;

    setAnalyzing(true);
    setProgress(5);
    try {
      const result = await analyzeTransferScreenshot({
        file,
        expectedAmount: expectedTotal,
        selectedMethod: method,
        merchantInstapay,
        merchantWallet,
        merchantOwnerName,
        onProgress: setProgress,
        onRawTextExtracted: (txt) => {
          lastRawTextRef.current = txt;
        },
      });

      onProofChange({
        screenshotHash: result.screenshotHash,
        referenceId: result.referenceId || '',
        senderPhone: result.senderIdentifier || '',
        fileName: file.name,
        ocr: result,
      });
    } catch {
      setUploadError(
        isArabic
          ? 'تعذر قراءة الصورة تلقائياً. يرجى التأكد من وضوح الإيصال وإدخال رقم العملية يدوياً.'
          : 'Could not parse receipt image automatically. Please confirm the reference ID manually.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const detectedChannel = proof?.ocr?.channelDetected;
  const hasChannelMismatch = Boolean(
    (method === 'instapay' || method === 'vodafone_cash') &&
      detectedChannel &&
      detectedChannel !== 'unknown' &&
      detectedChannel !== method
  );

  const handleAutoSwitchToDetectedChannel = (targetMethod: 'instapay' | 'vodafone_cash') => {
    onChange(targetMethod);
    if (!proof) return;

    const targetOwnerName =
      targetMethod === 'instapay' ? receiverInfo.instapayAccountName : receiverInfo.walletAccountName;

    if (lastRawTextRef.current) {
      const reparsed = parseTransferReceiptText(
        lastRawTextRef.current,
        expectedTotal,
        merchantInstapay,
        merchantWallet,
        targetOwnerName
      );
      const nextWarnings = buildReceiptWarnings({
        detectedAmount: reparsed.detectedAmount,
        expectedAmount: expectedTotal,
        referenceId: reparsed.referenceId || proof.referenceId,
        channelDetected: reparsed.channelDetected,
        selectedMethod: targetMethod,
        ocrSucceeded: proof.ocr?.ocrSucceeded !== false,
      });
      onProofChange({
        ...proof,
        referenceId: proof.referenceId || reparsed.referenceId || '',
        senderPhone: proof.senderPhone || reparsed.senderIdentifier || '',
        ocr: {
          ...(proof.ocr as ReceiptAnalysisResult),
          ...reparsed,
          warnings: nextWarnings,
        },
      });
    } else if (proof.ocr) {
      const nextWarnings = buildReceiptWarnings({
        detectedAmount: proof.ocr.detectedAmount,
        expectedAmount: expectedTotal,
        referenceId: proof.referenceId || proof.ocr.referenceId,
        channelDetected: proof.ocr.channelDetected,
        selectedMethod: targetMethod,
        ocrSucceeded: proof.ocr.ocrSucceeded,
      });
      onProofChange({
        ...proof,
        ocr: {
          ...proof.ocr,
          warnings: nextWarnings,
        },
      });
    }
  };

  return (
    <div className="space-y-4">
      <span className="block font-display text-xs uppercase tracking-widest text-[#14110F] dark:text-[#FBF6EE]">
        {isArabic ? 'اختر طريقة السداد المعتمدة' : 'Select Payment Sanctuary'}
      </span>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Cash On Delivery */}
        {enabledMethods.cod && (
        <button
          type="button"
          onClick={() => {
            lastRawTextRef.current = '';
            onChange('cod');
            onProofChange(null);
          }}
          className={`p-5 rounded-2xl border text-start transition-all duration-300 flex flex-col justify-between space-y-3 cursor-pointer ${
            method === 'cod'
              ? 'bg-[#14110F] dark:bg-[#1C1613] text-[#FBF6EE] border-[#B08D57] shadow-xl'
              : 'bg-[#F2E6D5]/50 dark:bg-[#1A1512]/60 text-[#14110F] dark:text-[#FBF6EE] border-[#B08D57]/30 hover:border-[#6B0F26]'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <div className="p-2.5 rounded-full bg-[#B08D57]/20 text-[#B08D57]">
              <Banknote size={20} />
            </div>
            <span className="font-display text-[10px] tracking-widest uppercase border border-[#B08D57]/40 px-2 py-0.5 rounded text-[#B08D57]">
              {isArabic ? 'الدفع نقداً' : 'Cash'}
            </span>
          </div>

          <div>
            <h4 className="font-display text-sm font-semibold uppercase tracking-wider">
              {isArabic ? 'الدفع عند الاستلام (COD)' : 'Cash on Delivery (COD)'}
            </h4>
            <p className={`font-body text-xs mt-1 ${method === 'cod' ? 'text-[#FBF6EE]/75' : 'text-[#3A332D]/75 dark:text-[#FBF6EE]/60'}`}>
              {isArabic
                ? 'سداد القيمة نقداً لمندوب التوصيل عند استلام الطلب.'
                : 'Pay with cash in Egyptian Pounds upon physical delivery.'}
            </p>
          </div>
        </button>
        )}

        {/* InstaPay */}
        {enabledMethods.instapay && (
        <button
          type="button"
          onClick={() => {
            lastRawTextRef.current = '';
            onChange('instapay');
            onProofChange(null);
          }}
          className={`p-5 rounded-2xl border text-start transition-all duration-300 flex flex-col justify-between space-y-3 cursor-pointer ${
            method === 'instapay'
              ? 'bg-[#14110F] dark:bg-[#1C1613] text-[#FBF6EE] border-[#B08D57] shadow-xl'
              : 'bg-[#F2E6D5]/50 dark:bg-[#1A1512]/60 text-[#14110F] dark:text-[#FBF6EE] border-[#B08D57]/30 hover:border-[#6B0F26]'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <div className="p-2.5 rounded-full bg-[#6B0F26]/20 text-[#DFCA9B]">
              <QrCode size={20} />
            </div>
            <span className="font-display text-[10px] tracking-widest uppercase bg-[#6B0F26]/20 border border-[#B08D57]/50 px-2 py-0.5 rounded text-[#DFCA9B]">
              {isArabic ? 'تحقق ذكي فوري' : 'OCR Verified'}
            </span>
          </div>

          <div>
            <h4 className="font-display text-sm font-semibold uppercase tracking-wider">
              {isArabic ? 'تحويل انستاباي (InstaPay)' : 'InstaPay Instant Transfer'}
            </h4>
            <p className={`font-body text-xs mt-1 ${method === 'instapay' ? 'text-[#FBF6EE]/75' : 'text-[#3A332D]/75 dark:text-[#FBF6EE]/60'}`}>
              {isArabic
                ? 'تحويل فوري مع تحليل تلقائي لصورة الإيصال ومطابقة رسالة البنك.'
                : 'Instant bank transfer with real-time receipt analysis & SMS matching.'}
            </p>
          </div>
        </button>
        )}

        {/* Smart Wallets / Vodafone Cash */}
        {enabledMethods.vodafone_cash && (
        <button
          type="button"
          onClick={() => {
            lastRawTextRef.current = '';
            onChange('vodafone_cash');
            onProofChange(null);
          }}
          className={`p-5 rounded-2xl border text-start transition-all duration-300 flex flex-col justify-between space-y-3 cursor-pointer ${
            method === 'vodafone_cash'
              ? 'bg-[#14110F] dark:bg-[#1C1613] text-[#FBF6EE] border-[#B08D57] shadow-xl'
              : 'bg-[#F2E6D5]/50 dark:bg-[#1A1512]/60 text-[#14110F] dark:text-[#FBF6EE] border-[#B08D57]/30 hover:border-[#6B0F26]'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <div className="p-2.5 rounded-full bg-[#B08D57]/20 text-[#B08D57]">
              <Smartphone size={20} />
            </div>
            <span className="font-display text-[10px] tracking-widest uppercase border border-[#B08D57]/40 px-2 py-0.5 rounded text-[#B08D57]">
              {isArabic ? 'تحقق ذكي فوري' : 'OCR Verified'}
            </span>
          </div>

          <div>
            <h4 className="font-display text-sm font-semibold uppercase tracking-wider">
              {isArabic ? 'فودافون كاش والمحافظ' : 'Vodafone Cash & Mobile Wallets'}
            </h4>
            <p className={`font-body text-xs mt-1 ${method === 'vodafone_cash' ? 'text-[#FBF6EE]/75' : 'text-[#3A332D]/75 dark:text-[#FBF6EE]/60'}`}>
              {isArabic
                ? 'تحويل فوري مع قراءة بيانات الإيصال آلياً ومطابقته برسالة التأكيد.'
                : 'Vodafone, Orange, Etisalat or WE Cash with automatic SMS matching.'}
            </p>
          </div>
        </button>
        )}

        {/* Local Egyptian Cards — Paymob Egypt (Visa / Mastercard / Meeza) */}
        {enabledMethods.card && (
        <button
          type="button"
          onClick={() => {
            lastRawTextRef.current = '';
            onChange('card');
            onProofChange(null);
          }}
          className={`p-5 rounded-2xl border text-start transition-all duration-300 flex flex-col justify-between space-y-3 cursor-pointer ${
            method === 'card'
              ? 'bg-[#14110F] dark:bg-[#1C1613] text-[#FBF6EE] border-[#B08D57] shadow-xl'
              : 'bg-[#F2E6D5]/50 dark:bg-[#1A1512]/60 text-[#14110F] dark:text-[#FBF6EE] border-[#B08D57]/30 hover:border-[#6B0F26]'
          }`}
        >
          <div className="flex items-center justify-between w-full">
            <div className="p-2.5 rounded-full bg-[#6B0F26]/20 text-[#DFCA9B]">
              <CreditCard size={20} />
            </div>
            <span className="font-display text-[10px] tracking-widest uppercase border border-[#B08D57]/40 px-2 py-0.5 rounded text-[#B08D57]">
              3D Secure · Paymob
            </span>
          </div>

          <div>
            <h4 className="font-display text-sm font-semibold uppercase tracking-wider">
              {isArabic ? 'فيزا / ماستركارد / ميزة (Paymob مصر)' : 'Visa / Mastercard / Meeza (Paymob)'}
            </h4>
            <p className={`font-body text-xs mt-1 ${method === 'card' ? 'text-[#FBF6EE]/75' : 'text-[#3A332D]/75 dark:text-[#FBF6EE]/60'}`}>
              {isArabic
                ? 'بوابة دفع مصرية محلية مؤمّنة بتوثيق 3D-Secure وتوقيع HMAC-SHA512.'
                : 'Egyptian local card gateway secured with 3D-Secure & HMAC-SHA512.'}
            </p>
          </div>
        </button>
        )}
      </div>

      {/* Transfer Instructions + Mandatory Zero-Storage Screenshot OCR for InstaPay / Vodafone Cash */}
      {(method === 'instapay' || method === 'vodafone_cash') && (
        <div className="p-5 rounded-2xl border border-[#B08D57]/50 bg-[#B08D57]/10 dark:bg-[#1C1613] space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#B08D57]/25 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-xs font-display uppercase tracking-widest text-[#B08D57] font-semibold">
                  {method === 'instapay'
                    ? (isArabic ? '١. بيانات التحويل عبر انستاباي' : '1. InstaPay Transfer Account')
                    : (isArabic ? '١. بيانات المحفظة الإلكترونية المعتمدة' : '1. Official Wallet Number')}
                </p>
                {receiverInfo.integrityVerified && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-semibold">
                    <ShieldCheck size={11} />
                    <span>{isArabic ? 'حساب موثق رقمياً' : 'HMAC Verified'}</span>
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#3A332D]/80 dark:text-[#DFCA9B]/80 mt-0.5">
                {isArabic
                  ? `المبلغ المطلوب تحويله بالضبط: ${expectedTotal.toLocaleString()} ج.م`
                  : `Exact transfer amount required: ${expectedTotal.toLocaleString()} EGP`}
              </p>
            </div>
            <div className="flex items-center gap-2 bg-black/10 dark:bg-black/40 px-3 py-2 rounded-xl border border-[#B08D57]/30 text-xs font-mono">
              <strong dir="ltr" className="text-[#6B0F26] dark:text-[#DFCA9B]">
                {method === 'instapay' ? merchantInstapay : merchantWallet}
              </strong>
              <button
                type="button"
                onClick={() => handleCopy(method === 'instapay' ? merchantInstapay : merchantWallet, 'target')}
                className="p-1 rounded hover:bg-[#B08D57]/20 text-[#8C6E3D] dark:text-[#DFCA9B] cursor-pointer"
                title={isArabic ? 'نسخ' : 'Copy'}
              >
                {copiedTarget === 'target' ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
              </button>
            </div>
          </div>

          {/* Account Holder Name Verification + Step-by-Step Transfer Guide */}
          <div className="p-4 rounded-2xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/35 space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5">
              <UserCheck size={17} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <span className="font-semibold text-emerald-800 dark:text-emerald-300 block">
                  {isArabic ? 'تأكد من اسم صاحب الحساب / المحفظة قبل التحويل:' : 'Verify Official Account Holder Name Before Sending:'}
                </span>
                <span className="text-sm font-bold text-[#14110F] dark:text-[#FBF6EE] block">
                  {merchantOwnerName}
                </span>
                <span className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 block">
                  {isArabic
                    ? 'إذا ظهر لك أي اسم آخر مختلف في شاشة التأكيد قبل إدخال الرقم السري، أوقف التحويل فوراً.'
                    : 'If a different recipient name appears before confirming your PIN, cancel the transfer immediately.'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="font-display text-[11px] uppercase tracking-wider text-[#B08D57] font-semibold block">
                {isArabic ? 'خطوات التحويل خطوة بخطوة:' : 'Step-by-Step Transfer Instructions:'}
              </span>
              {method === 'instapay' ? (
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-[#3A332D]/90 dark:text-[#DFCA9B]/90 leading-relaxed">
                  <li>
                    {isArabic
                      ? 'افتح تطبيق InstaPay واختر «إرسال نقود (Send Money)» ثم «عنوان دفع (IPA)».'
                      : 'Open your InstaPay app, select "Send Money" → "Payment Address (IPA)".'}
                  </li>
                  <li>
                    {isArabic
                      ? <>اكتب العنوان الرسمي: <strong dir="ltr" className="font-mono text-[#6B0F26] dark:text-[#DFCA9B]">{merchantInstapay}</strong> ثم اضغط التالي.</>
                      : <>Enter official handle: <strong dir="ltr" className="font-mono text-[#6B0F26] dark:text-[#DFCA9B]">{merchantInstapay}</strong> and tap Next.</>}
                  </li>
                  <li>
                    {isArabic
                      ? <>تأكد من ظهور اسم المستلم <strong className="text-[#14110F] dark:text-[#FBF6EE]">«{merchantOwnerName}»</strong> وأدخل المبلغ <strong className="font-mono">{expectedTotal.toLocaleString()} EGP</strong>.</>
                      : <>Confirm recipient name shows <strong className="text-[#14110F] dark:text-[#FBF6EE]">"{merchantOwnerName}"</strong> and enter <strong className="font-mono">{expectedTotal.toLocaleString()} EGP</strong>.</>}
                  </li>
                  <li>
                    {isArabic
                      ? 'بعد إتمام التحويل، خُد صورة (سكرين شوت) لإيصال النجاح وأرفقها في الخطوة رقم ٢ بالأسفل.'
                      : 'Once sent, take a screenshot of the confirmation receipt and upload it in Step 2 below.'}
                  </li>
                </ol>
              ) : (
                <ol className="list-decimal list-inside space-y-1 text-[11px] text-[#3A332D]/90 dark:text-[#DFCA9B]/90 leading-relaxed">
                  <li>
                    {isArabic
                      ? <>اطلب كود التحويل <strong dir="ltr" className="font-mono">*9*7#</strong> أو افتح تطبيق محفظتك (أنا فودافون / أورنج / اتصالات / وي كاش).</>
                      : <>Dial <strong dir="ltr" className="font-mono">*9*7#</strong> or open your wallet app (Ana Vodafone / Orange / Etisalat / WE Pay).</>}
                  </li>
                  <li>
                    {isArabic
                      ? <>أدخل رقم المحفظة الرسمي: <strong dir="ltr" className="font-mono text-[#6B0F26] dark:text-[#DFCA9B]">{merchantWallet}</strong> والمبلغ <strong className="font-mono">{expectedTotal.toLocaleString()} EGP</strong>.</>
                      : <>Enter official wallet number: <strong dir="ltr" className="font-mono text-[#6B0F26] dark:text-[#DFCA9B]">{merchantWallet}</strong> and amount <strong className="font-mono">{expectedTotal.toLocaleString()} EGP</strong>.</>}
                  </li>
                  <li>
                    {isArabic
                      ? <>في شاشة التأكيد قبل كتابة الرقم السري، تأكد أن المحفظة مسجلة باسم <strong className="text-[#14110F] dark:text-[#FBF6EE]">«{merchantOwnerName}»</strong>.</>
                      : <>Before entering your PIN, verify the wallet holder name shows <strong className="text-[#14110F] dark:text-[#FBF6EE]">"{merchantOwnerName}"</strong>.</>}
                  </li>
                  <li>
                    {isArabic
                      ? 'التقط صورة (سكرين شوت) لرسالة أو شاشة تأكيد التحويل وأرفقها في الخطوة رقم ٢ بالأسفل.'
                      : 'Take a screenshot of the confirmation screen/SMS and upload it in Step 2 below.'}
                  </li>
                </ol>
              )}
            </div>
          </div>

          {/* Zero-Storage Screenshot Analyzer Upload */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#14110F] dark:text-[#FBF6EE] flex items-center gap-1.5">
                <ScanLine size={14} className="text-[#B08D57]" />
                <span>
                  {isArabic
                    ? '٢. إرفاق صورة (سكرين شوت) التحويل للتحليل الفوري *'
                    : '2. Upload Transfer Screenshot for Real-Time Analysis *'}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400">
                <Lock size={11} />
                <span>{isArabic ? 'لا يتم تخزين الصورة على السيرفر' : 'Zero image storage'}</span>
              </span>
            </div>

            <label
              className={`flex flex-col items-center justify-center p-5 rounded-2xl border-2 border-dashed transition-all cursor-pointer ${
                analyzing
                  ? 'border-[#B08D57] bg-[#B08D57]/10'
                  : hasChannelMismatch
                  ? 'border-red-500/75 bg-red-500/10'
                  : proof?.screenshotHash
                  ? 'border-emerald-500/60 bg-emerald-500/5'
                  : 'border-[#B08D57]/40 hover:border-[#6B0F26] bg-[#FBF6EE]/60 dark:bg-[#14100E]'
              }`}
            >
              <input
                type="file"
                accept="image/*"
                onChange={handleScreenshotSelected}
                className="hidden"
                disabled={analyzing}
              />

              {analyzing ? (
                <div className="flex flex-col items-center gap-2 text-xs text-[#8C6E3D] dark:text-[#DFCA9B]">
                  <Loader2 size={22} className="animate-spin text-[#B08D57]" />
                  <span>
                    {isArabic
                      ? `جاري تحليل الإيصال واستخراج البيانات (${progress}%)...`
                      : `Analyzing receipt in-browser (${progress}%)...`}
                  </span>
                  <div className="w-48 h-1.5 rounded-full bg-[#B08D57]/20 overflow-hidden">
                    <div className="h-full bg-[#B08D57] transition-all" style={{ width: `${progress}%` }} />
                  </div>
                </div>
              ) : hasChannelMismatch ? (
                <div className="flex items-center gap-2 text-xs text-red-600 dark:text-red-400 font-semibold text-center">
                  <AlertTriangle size={18} className="shrink-0" />
                  <span>
                    {isArabic
                      ? `تعارض في نوع التطبيق (${proof?.fileName}) — اضغط لرفع صورة أخرى أو بدّل طريقة الدفع بالأسفل`
                      : `App mismatch detected (${proof?.fileName}) — Click to upload matching screenshot or switch below`}
                  </span>
                </div>
              ) : proof?.screenshotHash ? (
                <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                  <CheckCircle2 size={18} />
                  <span>
                    {isArabic
                      ? `تم تحليل الإيصال (${proof.fileName}) — اضغط لتغيير الصورة`
                      : `Receipt analyzed (${proof.fileName}) — Click to replace`}
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5 text-center">
                  <Upload size={20} className="text-[#B08D57]" />
                  <span className="text-xs font-medium text-[#14110F] dark:text-[#FBF6EE]">
                    {isArabic ? 'اضغط هنا لاختيار صورة إيصال التحويل' : 'Click to select transfer screenshot'}
                  </span>
                  <span className="text-[10px] text-[#8C6E3D] dark:text-[#DFCA9B]/70">
                    {isArabic
                      ? 'تُقرأ البيانات لحظياً في متصفحك وتُحذف الصورة فوراً بدون أي تحميل على السيرفر'
                      : 'Analyzed instantaneously in your browser; image is never stored on server'}
                  </span>
                </div>
              )}
            </label>

            {uploadError && <p className="text-[11px] text-red-500">{uploadError}</p>}
            {error && <p className="text-[11px] text-red-500">{error}</p>}

            {/* Extracted OCR Fields + Editable Confirmation */}
            {proof?.screenshotHash && (
              <div className="p-4 rounded-xl bg-[#FBF6EE] dark:bg-[#14100E] border border-[#B08D57]/30 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#B08D57]/20">
                  <span className="font-semibold text-[#14110F] dark:text-[#FBF6EE]">
                    {isArabic ? 'البيانات المستخرجة من الإيصال:' : 'Extracted Receipt Data:'}
                  </span>
                  <span className="font-mono text-[10px] text-[#8C6E3D] dark:text-[#DFCA9B]">
                    SHA-256: {proof.screenshotHash.slice(0, 12)}…
                  </span>
                </div>

                {/* Detected Application Verification (InstaPay vs Mobile Wallet) */}
                {proof.ocr && (
                  <div
                    className={`p-3 rounded-xl border space-y-2.5 ${
                      hasChannelMismatch
                        ? 'bg-red-500/15 border-red-500/50 text-red-700 dark:text-red-300'
                        : detectedChannel === method
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/10 border-amber-500/35 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold flex items-center gap-1.5 text-[11px]">
                        {hasChannelMismatch ? (
                          <AlertTriangle size={15} className="shrink-0" />
                        ) : detectedChannel === method ? (
                          <CheckCircle2 size={15} className="shrink-0" />
                        ) : (
                          <ScanLine size={15} className="shrink-0" />
                        )}
                        <span>
                          {hasChannelMismatch
                            ? isArabic
                              ? `تعارض التطبيق: الإيصال يخص «${
                                  detectedChannel === 'instapay' ? 'انستاباي (InstaPay)' : 'فودافون كاش / محفظة'
                                }» وليس «${method === 'instapay' ? 'انستاباي' : 'فودافون كاش'}»!`
                              : `App Mismatch: Receipt belongs to ${
                                  detectedChannel === 'instapay' ? 'InstaPay' : 'Vodafone Cash / Wallet'
                                }, not ${method === 'instapay' ? 'InstaPay' : 'Vodafone Cash'}!`
                            : detectedChannel === method
                            ? isArabic
                              ? `التطبيق المكتشف: ${
                                  detectedChannel === 'instapay'
                                    ? 'تطبيق انستاباي (InstaPay)'
                                    : 'فودافون كاش / محفظة إلكترونية'
                                } — مطابق ✓`
                              : `Detected App: ${
                                  detectedChannel === 'instapay' ? 'InstaPay' : 'Vodafone Cash / Wallet'
                                } — Verified ✓`
                            : isArabic
                            ? 'لم يتمكن النظام من تحديد شعار التطبيق (انستاباي / محفظة) تلقائياً من هذه اللقطة'
                            : 'Could not automatically identify the app brand (InstaPay vs Wallet) from this crop'}
                        </span>
                      </span>

                      {proof.ocr.channelEvidence?.length > 0 && (
                        <span className="text-[10px] font-mono opacity-85">
                          [{proof.ocr.channelEvidence.join(' · ')}]
                        </span>
                      )}
                    </div>

                    {hasChannelMismatch && (detectedChannel === 'instapay' || detectedChannel === 'vodafone_cash') && (
                      <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-red-500/25">
                        <span className="text-[11px] leading-relaxed">
                          {isArabic
                            ? 'تم إيقاف المتابعة لمنع الخطأ بين انستاباي والمحفظة. إذا قمت بالتحويل فعلاً عبر التطبيق المكتشف، اضغط لتبديل الطريقة تلقائياً:'
                            : 'Order paused to prevent channel mismatch. If you actually transferred using the detected app, switch automatically:'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAutoSwitchToDetectedChannel(detectedChannel)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#6B0F26] hover:bg-[#500A1B] text-white text-[11px] font-semibold cursor-pointer transition-colors"
                        >
                          <ArrowLeftRight size={13} />
                          <span>
                            {detectedChannel === 'instapay'
                              ? isArabic
                                ? 'تبديل الدفع إلى انستاباي (InstaPay) تلقائياً'
                                : 'Auto-Switch Method to InstaPay'
                              : isArabic
                              ? 'تبديل الدفع إلى فودافون كاش تلقائياً'
                              : 'Auto-Switch Method to Vodafone Cash'}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {proof.ocr?.detectedAmount !== null && proof.ocr?.detectedAmount !== undefined && (
                  <div
                    className={`p-2.5 rounded-lg border flex items-center justify-between ${
                      Math.abs(proof.ocr.detectedAmount - expectedTotal) <= 5
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
                    }`}
                  >
                    <span>{isArabic ? 'المبلغ المقروء من الصورة:' : 'Detected Transfer Amount:'}</span>
                    <strong className="font-mono">{proof.ocr.detectedAmount.toLocaleString()} EGP</strong>
                  </div>
                )}

                {proof.ocr?.warnings?.includes('AMOUNT_MISMATCH') && (
                  <div className="flex items-start gap-2 text-[11px] text-red-600 dark:text-red-400">
                    <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                    <span>
                      {isArabic
                        ? `تنبيه: المبلغ الظاهر في الصورة (${proof.ocr.detectedAmount} ج.م) لا يطابق قيمة الطلب (${expectedTotal} ج.م).`
                        : `Warning: Detected amount (${proof.ocr.detectedAmount} EGP) does not match order total (${expectedTotal} EGP).`}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-[#8C6E3D] dark:text-[#DFCA9B] mb-1">
                      {isArabic ? 'رقم العملية / المرجع *' : 'Transaction Reference ID *'}
                    </label>
                    <input
                      type="text"
                      value={proof.referenceId}
                      onChange={(e) =>
                        onProofChange({
                          ...proof,
                          referenceId: e.target.value.toUpperCase(),
                        })
                      }
                      dir="ltr"
                      placeholder="e.g. 987654321"
                      className="w-full p-2.5 rounded-lg bg-[#F2E6D5]/40 dark:bg-[#1C1613] border border-[#B08D57]/35 font-mono text-xs text-[#14110F] dark:text-[#FBF6EE]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-[#8C6E3D] dark:text-[#DFCA9B] mb-1">
                      {method === 'instapay'
                        ? (isArabic ? 'حساب / رقم المرسل *' : 'Sender Mobile / IPA *')
                        : (isArabic ? 'رقم المحفظة المحول منها *' : 'Sender Wallet Number *')}
                    </label>
                    <input
                      type="text"
                      value={proof.senderPhone}
                      onChange={(e) =>
                        onProofChange({
                          ...proof,
                          senderPhone: e.target.value,
                        })
                      }
                      dir="ltr"
                      placeholder={method === 'instapay' ? '010... or user@instapay' : '01012345678'}
                      className="w-full p-2.5 rounded-lg bg-[#F2E6D5]/40 dark:bg-[#1C1613] border border-[#B08D57]/35 font-mono text-xs text-[#14110F] dark:text-[#FBF6EE]"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-[#8C6E3D] dark:text-[#DFCA9B]/80">
                  {isArabic
                    ? 'بعد إرسال الطلب، سيظل الطلب معلقاً لحظياً لحين مطابقة هذه البيانات مع رسالة التحويل البنكية الواردة لدينا.'
                    : 'After submitting, your order remains in pending verification until these details match our incoming bank/wallet SMS.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Details banner for Local Card (Paymob Egypt) */}
      {method === 'card' && (
        <div className="p-4 rounded-xl border border-[#B08D57]/40 bg-[#B08D57]/10 dark:bg-[#1C1613] space-y-1.5 text-xs">
          <p className="font-display uppercase tracking-widest text-[#B08D57] font-semibold">
            {isArabic ? 'بوابة باي موب مصر (Paymob Egypt)' : 'Paymob Egypt Local Card Gateway'}
          </p>
          <p className="text-[#3A332D]/80 dark:text-[#DFCA9B]/80 leading-relaxed">
            {isArabic
              ? 'تدعم جميع بطاقات البنوك المصرية (فيزا، ماستركارد، وبطاقة ميزة المحلية). يتم توجيهك إلى نافذة الدفع الآمنة (3D-Secure) ولا يتم حفظ أي بيانات لبطاقتك على خوادمنا.'
              : 'Supports all Egyptian local & international cards (Visa, Mastercard & Meeza). Redirects to encrypted 3D-Secure Paymob checkout; card details never touch our servers.'}
          </p>
        </div>
      )}

      <div className="flex items-center gap-2 p-3 rounded-xl bg-[#FBF6EE] dark:bg-[#260711] border border-[#B08D57]/20 text-xs text-[#3A332D]/80 dark:text-[#FBF6EE]/80">
        <ShieldCheck size={16} className="text-[#8C6E3D] flex-shrink-0" />
        <span>
          {isArabic
            ? 'جميع المعاملات المالية محمية ببصمة عدم التكرار، توثيق HMAC-SHA256، وسجل تدقيق مشفّر.'
            : 'All financial transactions are guarded by SHA-256 anti-replay protection and tamper-evident audit logging.'}
        </span>
      </div>
    </div>
  );
};
