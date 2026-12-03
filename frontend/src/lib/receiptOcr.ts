'use client';

// ============================================================
// L'VENUS — Zero-Storage In-Browser Receipt OCR & SHA-256 Engine
// Analyzes InstaPay & Vodafone Cash screenshots directly inside
// the browser Web Worker without uploading or storing any image!
// ============================================================

export interface ReceiptAnalysisResult {
  screenshotHash: string; // 64-char SHA-256 hex digest
  detectedAmount: number | null;
  referenceId: string;
  senderIdentifier: string;
  recipientMatched: boolean;
  channelDetected: 'instapay' | 'vodafone_cash' | 'unknown';
  channelConfidence: 'high' | 'medium' | 'low';
  channelEvidence: string[];
  confidence: number;
  rawTextLength: number;
  ocrSucceeded: boolean;
  warnings: string[];
}

function toAsciiDigits(text: string): string {
  const arabicIndic = '٠١٢٣٤٥٦٧٨٩';
  const easternIndic = '۰۱۲۳۴۵۶۷۸۹';
  return (text || '')
    .split('')
    .map((ch) => {
      const i1 = arabicIndic.indexOf(ch);
      if (i1 !== -1) return String(i1);
      const i2 = easternIndic.indexOf(ch);
      if (i2 !== -1) return String(i2);
      return ch;
    })
    .join('');
}

export async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Enhances screenshot contrast & resolution in-memory on an offscreen canvas
 * before OCR, and extracts subtle brand-color hints (Vodafone Red / InstaPay Purple),
 * then discards the canvas so zero pixels persist.
 */
async function preprocessImageForOcr(file: File): Promise<{
  blob: Blob;
  visualHint: 'vodafone_red' | 'instapay_purple' | 'none';
}> {
  if (typeof document === 'undefined') return { blob: file, visualHint: 'none' };
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const scale = img.width < 900 ? 1.8 : 1;
        const w = Math.min(2200, Math.round(img.width * scale));
        const h = Math.min(3200, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve({ blob: file, visualHint: 'none' });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);

        let isDarkMode = false;
        let visualHint: 'vodafone_red' | 'instapay_purple' | 'none' = 'none';
        try {
          const sample = ctx.getImageData(0, 0, w, h).data;
          let sum = 0;
          let count = 0;
          let redPixels = 0;
          let purplePixels = 0;
          const step = 4 * 16;
          for (let i = 0; i < sample.length; i += step) {
            const r = sample[i];
            const g = sample[i + 1];
            const b = sample[i + 2];
            sum += 0.299 * r + 0.587 * g + 0.114 * b;
            count++;
            // Vodafone Cash signature red (#E60000 / share button / droplet logo)
            if (r >= 185 && g <= 65 && b <= 65) redPixels++;
            // InstaPay signature purple (#5E2A84 / #4A1D6E)
            if (r >= 65 && r <= 145 && g <= 75 && b >= 110 && b > r) purplePixels++;
          }
          if (count > 0) {
            if (sum / count < 110) isDarkMode = true;
            const redRatio = redPixels / count;
            const purpleRatio = purplePixels / count;
            if (redRatio >= 0.012 && redRatio > purpleRatio * 1.5) {
              visualHint = 'vodafone_red';
            } else if (purpleRatio >= 0.012 && purpleRatio > redRatio * 1.5) {
              visualHint = 'instapay_purple';
            }
          }
        } catch {}

        ctx.clearRect(0, 0, w, h);
        ctx.filter = isDarkMode
          ? 'grayscale(100%) invert(100%) contrast(145%) brightness(100%)'
          : 'grayscale(100%) contrast(145%) brightness(98%)';
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(objectUrl);
        canvas.toBlob(
          (blob) => {
            canvas.width = 0;
            canvas.height = 0;
            resolve({ blob: blob || file, visualHint });
          },
          'image/png',
          0.95
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve({ blob: file, visualHint: 'none' });
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, visualHint: 'none' });
    };
    img.src = objectUrl;
  });
}

export function classifyTransferChannel(
  rawText: string,
  merchantInstapay = '',
  visualHint: 'vodafone_red' | 'instapay_purple' | 'none' = 'none'
): {
  channelDetected: 'instapay' | 'vodafone_cash' | 'unknown';
  channelConfidence: 'high' | 'medium' | 'low';
  channelEvidence: string[];
} {
  const ascii = toAsciiDigits(rawText);
  const lower = ascii.toLowerCase();
  const cleanInstapay = merchantInstapay.toLowerCase().trim();

  let instapayScore = 0;
  let walletScore = 0;
  const instapayTags: string[] = [];
  const walletTags: string[] = [];

  const addInstapay = (pts: number, label: string) => {
    instapayScore += pts;
    if (!instapayTags.includes(label)) instapayTags.push(label);
  };
  const addWallet = (pts: number, label: string) => {
    walletScore += pts;
    if (!walletTags.includes(label)) walletTags.push(label);
  };

  // Strong InstaPay app / network markers
  if (/\b(?:insta\s*pay|lnstapay|1nstapay|instpay|in5tapay)\b|انستاباي|انستا\s*باي|إنستاباي|إنستا\s*باي|انستباي/i.test(lower)) {
    addInstapay(6, 'InstaPay / انستاباي');
  }
  if (/شبكة\s*المدفوعات\s*اللحظية|مدفوعات\s*لحظية|instant\s*payment\s*network|\bipn\b|عنوان\s*الدفع(?:\s*اللحظي)?/i.test(lower)) {
    addInstapay(5, 'IPN / عنوان الدفع');
  }
  if (/[a-z0-9._-]+@(?:instapay|banquemisr|nbe|cib|qnb|aaib|alexbank|faisal|adib|fabmisr|saib|scb|bdc|hsbc|nbk|ub|cbe|bm)\b/i.test(lower)) {
    addInstapay(6, '@instapay IPA');
  }
  if (cleanInstapay && cleanInstapay.includes('@') && lower.includes(cleanInstapay)) {
    addInstapay(4, cleanInstapay);
  }
  if (/\b(?:ipa|rrn)\b|retrieval\s*ref|sending\s*bank|receiving\s*bank|instant\s*transfer|تحويل\s*لحظي|البنك\s*(?:المرسل|المستفيد)|iban\b/i.test(lower)) {
    addInstapay(2.5, 'تحويل بنكي لحظي');
  }
  if (/\b(?:banque\s*misr|nbe|cib|qnb|aaib|alexbank|fabmisr|adib|hsbc)\b|بنك\s*مصر|البنك\s*الأهلي|البنك\s*الاهلي|التجاري\s*الدولي/i.test(lower)) {
    addInstapay(2, 'بنك مشارك');
  }

  // Strong Vodafone Cash / Egyptian mobile wallet markers
  if (/vodafone\s*cash|vf[\s\-]*cash|ana\s*vodafone|فودافون\s*كاش|أنا\s*فودافون|انا\s*فودافون|محفظة\s*فودافون/i.test(lower)) {
    addWallet(6, 'Vodafone Cash / فودافون كاش');
  } else if (/\bvodafone\b|فودافون/i.test(lower)) {
    addWallet(4.5, 'Vodafone / فودافون');
  }
  if (/etisalat\s*cash|e&\s*money|اتصالات\s*كاش|أورنج\s*كاش|اورنج\s*كاش|orange\s*cash|we\s*pay|وي\s*باي|smart\s*wallet|phone\s*cash|فون\s*كاش|سمارت\s*والت|محفظة\s*(?:أورنج|اتصالات|وي|بنك)/i.test(lower)) {
    addWallet(6, 'محفظة اتصالات/أورنج/وي');
  }
  if (/\*9\s*\*|\*9\s*#|#9\*/i.test(lower)) {
    addWallet(6, '*9* Wallet USSD');
  }
  if (/مصاريف\s*(?:الخدمة|التحويل)|رسوم\s*(?:الخدمة|التحويل)|مقابل\s*رسوم|رصيدك\s*(?:الحالي|المتاح)|الرصيد\s*(?:الحالي|المتاح)|رصيد\s*المحفظة|transfer\s*fees?|service\s*fee|new\s*balance|total\s*amount\s*deducted|\bfees\b/i.test(lower)) {
    addWallet(4.5, 'رسوم/رصيد المحفظة');
  }
  if (/money\s*transferred\s*successfully|transfer\s*amount/i.test(lower) && /\bfrom\b/i.test(lower) && /\bto\b/i.test(lower)) {
    addWallet(5, 'Ana Vodafone Receipt');
  }
  if (visualHint === 'vodafone_red') {
    addWallet(3.5, 'Vodafone Red Brand');
  } else if (visualHint === 'instapay_purple') {
    addInstapay(3.5, 'InstaPay Purple Brand');
  }
  if (/من\s*محفظة|إلى\s*محفظة|الى\s*محفظة|محفظتك|رقم\s*المحفظة|wallet\s*transfer|mobile\s*wallet/i.test(lower)) {
    addWallet(2.5, 'تحويل محفظة');
  }
  if (/محفظ|كاش|\bwallet\b/i.test(lower)) {
    // Low weight so InstaPay-to-Wallet receipts mentioning "Wallet" still stay InstaPay
    addWallet(1.5, 'محفظة / كاش');
  }
  if (
    instapayScore === 0 &&
    /تم\s*(?:تحويل|ارسال|إرسال)\s*(?:مبلغ)?\s*.*(?:جنيه|ج\.م|جم).*(?:إلى|الى|لرقم|على\s*رقم)/i.test(lower)
  ) {
    addWallet(3, 'رسالة تأكيد محفظة');
  }

  const diff = Math.abs(instapayScore - walletScore);
  if (instapayScore === 0 && walletScore === 0) {
    return { channelDetected: 'unknown', channelConfidence: 'low', channelEvidence: [] };
  }
  if (diff < 1.5) {
    return {
      channelDetected: 'unknown',
      channelConfidence: 'low',
      channelEvidence: [...instapayTags, ...walletTags].slice(0, 4),
    };
  }
  if (instapayScore > walletScore) {
    return {
      channelDetected: 'instapay',
      channelConfidence: diff >= 5 && instapayScore >= 5 ? 'high' : 'medium',
      channelEvidence: instapayTags.slice(0, 4),
    };
  }
  return {
    channelDetected: 'vodafone_cash',
    channelConfidence: diff >= 5 && walletScore >= 5 ? 'high' : 'medium',
    channelEvidence: walletTags.slice(0, 4),
  };
}

export function buildReceiptWarnings(params: {
  detectedAmount: number | null;
  expectedAmount: number;
  referenceId: string;
  channelDetected: 'instapay' | 'vodafone_cash' | 'unknown';
  selectedMethod: 'instapay' | 'vodafone_cash';
  ocrSucceeded: boolean;
}): string[] {
  const warnings: string[] = [];
  if (!params.ocrSucceeded) {
    warnings.push('OCR_UNAVAILABLE');
  }
  if (params.detectedAmount && Math.abs(params.detectedAmount - params.expectedAmount) > 5) {
    warnings.push('AMOUNT_MISMATCH');
  }
  if (!params.referenceId) {
    warnings.push('REF_MISSING');
  }
  if (params.channelDetected !== 'unknown' && params.channelDetected !== params.selectedMethod) {
    warnings.push('CHANNEL_MISMATCH');
  }
  return warnings;
}

export function parseTransferReceiptText(
  rawText: string,
  expectedAmount: number,
  merchantInstapay: string,
  merchantWallet: string,
  merchantOwnerName?: string,
  visualHint: 'vodafone_red' | 'instapay_purple' | 'none' = 'none'
): Omit<ReceiptAnalysisResult, 'screenshotHash' | 'confidence' | 'ocrSucceeded' | 'warnings'> {
  const ascii = toAsciiDigits(rawText);
  const lower = ascii.toLowerCase();

  const { channelDetected, channelConfidence, channelEvidence } = classifyTransferChannel(
    rawText,
    merchantInstapay,
    visualHint
  );

  // Extract explicit "Transfer Amount" first if present (e.g. Ana Vodafone Cash: EGP 50 above "Transfer Amount", vs Fees EGP 1 & Total Amount deducted EGP 51)
  const explicitTransferMatch =
    ascii.match(/(?:egp|le|جنيه|ج\.م)\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*[\r\n]+\s*transfer\s*amount/i) ||
    ascii.match(/(?:transfer\s*amount|المبلغ\s*المحول|قيمة\s*التحويل)\s*[:\-]?\s*(?:egp|le|جنيه|ج\.م)?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/i);

  // Extract all candidate currency amounts
  const amountCandidates: number[] = [];
  const rxList = [
    /(?:egp|le|جنيه|ج\.م|جم|مبلغ|المبلغ|قيمة|amount|total|transfer)\s*[:\-]?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi,
    /(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:egp|le|جنيه|ج\.م|جم)/gi,
  ];
  for (const rx of rxList) {
    let m: RegExpExecArray | null;
    while ((m = rx.exec(ascii)) !== null) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val >= 10 && val < 500000) {
        amountCandidates.push(Math.round(val * 100) / 100);
      }
    }
  }

  let detectedAmount: number | null = null;
  const exactExpectedMatch = amountCandidates.find((v) => Math.abs(v - expectedAmount) <= 2);
  if (exactExpectedMatch !== undefined) {
    detectedAmount = exactExpectedMatch;
  } else if (explicitTransferMatch?.[1]) {
    const val = parseFloat(explicitTransferMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 10) detectedAmount = Math.round(val * 100) / 100;
  } else if (amountCandidates.length > 0) {
    detectedAmount = amountCandidates.reduce((best, cur) =>
      Math.abs(cur - expectedAmount) < Math.abs(best - expectedAmount) ? cur : best
    );
  }

  // Extract reference / operation ID
  let referenceId = '';
  const refPatterns = [
    /(?:reference(?:\s*no\.?|\s*number|\s*id)?|ref(?:\s*no\.?|\s*id)?|rrn|transaction\s*(?:id|no)|trx(?:\s*id)?|رقم\s*(?:العملية|العمليه|المرجع|المرجعي)|المرجع|كود\s*العملية)\s*[:\-#]?\s*([A-Za-z0-9\-]{4,32})/i,
  ];
  for (const rx of refPatterns) {
    const m = ascii.match(rx);
    if (m && m[1]) {
      referenceId = m[1].replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 32);
      break;
    }
  }

  const cleanWallet = toAsciiDigits(merchantWallet).replace(/\D/g, '');
  const cleanInstapay = merchantInstapay.toLowerCase().trim();

  // Extract sender mobile or IPA
  let senderIdentifier = '';
  const ipaMatches = ascii.match(/[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+/g) || [];
  for (const ipa of ipaMatches) {
    if (ipa.toLowerCase() !== cleanInstapay) {
      senderIdentifier = ipa.toLowerCase();
      break;
    }
  }

  if (!senderIdentifier) {
    const normalizePhoneToken = (rawPh: string): string => {
      const fixed = rawPh
        .replace(/[oO]/g, '0')
        .replace(/[lI|]/g, '1')
        .replace(/\D/g, '');
      if (fixed.length >= 10 && /^0?1[0125]\d{8}$/.test(fixed.slice(-11))) {
        return `0${fixed.slice(-10)}`;
      }
      return '';
    };

    // 1) Prefer phone directly following "From" / "من" (supports newlines/spaces in Vodafone Cash cards)
    const fromMatch = ascii.match(/(?:\bfrom\b|من\s*(?:رقم|محفظة)?)\s*[:\-]?\s*([+0oO1lI\d\s\-]{10,18})/i);
    if (fromMatch?.[1]) {
      const cand = normalizePhoneToken(fromMatch[1]);
      if (cand && cand !== cleanWallet) {
        senderIdentifier = cand;
      }
    }

    // 2) Fallback: any Egyptian mobile number (including spaced/O-substituted OCR tokens)
    if (!senderIdentifier) {
      const phoneMatches = ascii.match(/(?:\+?20|0|[oO])?\s*1\s*[0125](?:[\s\-]*[0-9oOlI]){8}/g) || [];
      for (const ph of phoneMatches) {
        const normalized = normalizePhoneToken(ph);
        if (normalized && normalized !== cleanWallet) {
          senderIdentifier = normalized;
          break;
        }
      }
    }
  }

  // Fallback reference ID: long digit token not equal to phones
  if (!referenceId) {
    const longNums = ascii.match(/\b\d{6,16}\b/g) || [];
    for (const tok of longNums) {
      if (!tok.includes(cleanWallet.slice(-8)) && (!senderIdentifier || !senderIdentifier.includes(tok))) {
        referenceId = tok;
        break;
      }
    }
  }

  // Check if merchant recipient handle/number/name appears in receipt text
  const digitsOnly = ascii.replace(/\D/g, '');
  const ownerTokens = (merchantOwnerName || '')
    .toLowerCase()
    .split(/[\s—\-·/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
  const ownerMatched = ownerTokens.some((tok) => lower.includes(tok));

  const recipientMatched = Boolean(
    (cleanInstapay && lower.includes(cleanInstapay)) ||
      (cleanWallet && digitsOnly.includes(cleanWallet.slice(-10))) ||
      ownerMatched ||
      lower.includes('lvenus') ||
      lower.includes('makarious') ||
      lower.includes('لوفينوس') ||
      lower.includes('مكاريوس')
  );

  return {
    detectedAmount,
    referenceId,
    senderIdentifier,
    recipientMatched,
    channelDetected,
    channelConfidence,
    channelEvidence,
    rawTextLength: ascii.trim().length,
  };
}

/**
 * Analyzes a payment screenshot strictly in-memory inside the browser.
 * Computes SHA-256 fingerprint + extracts transfer metadata via Tesseract OCR.
 */
export async function analyzeTransferScreenshot(params: {
  file: File;
  expectedAmount: number;
  selectedMethod: 'instapay' | 'vodafone_cash';
  merchantInstapay: string;
  merchantWallet: string;
  merchantOwnerName?: string;
  onProgress?: (progressPct: number) => void;
  onRawTextExtracted?: (rawText: string) => void;
}): Promise<ReceiptAnalysisResult> {
  const screenshotHash = await computeFileSha256(params.file);
  params.onProgress?.(15);

  let rawText = '';
  let confidence = 0;
  let ocrSucceeded = false;

  let visualHint: 'vodafone_red' | 'instapay_purple' | 'none' = 'none';

  try {
    const prep = await preprocessImageForOcr(params.file);
    visualHint = prep.visualHint;
    params.onProgress?.(30);

    const Tesseract = await import('tesseract.js');
    let worker: any;
    try {
      worker = await Tesseract.createWorker(['eng', 'ara'], 1, {
        workerPath: '/tesseract/worker.min.js',
        corePath: '/tesseract/',
        logger: (m: any) => {
          if (m?.status === 'recognizing text' && typeof m.progress === 'number') {
            params.onProgress?.(35 + Math.round(m.progress * 60));
          }
        },
      });
    } catch {
      // Fallback to English-only worker if Arabic traineddata is blocked
      worker = await Tesseract.createWorker('eng', 1, {
        workerPath: '/tesseract/worker.min.js',
        corePath: '/tesseract/',
      });
    }

    const res = await worker.recognize(prep.blob);
    rawText = res?.data?.text || '';
    confidence = Math.round(res?.data?.confidence || 0);
    await worker.terminate();
    ocrSucceeded = rawText.trim().length > 5;
  } catch {
    ocrSucceeded = false;
  }

  params.onRawTextExtracted?.(rawText);
  params.onProgress?.(100);

  const parsed = parseTransferReceiptText(
    rawText,
    params.expectedAmount,
    params.merchantInstapay,
    params.merchantWallet,
    params.merchantOwnerName,
    visualHint
  );

  const warnings = buildReceiptWarnings({
    detectedAmount: parsed.detectedAmount,
    expectedAmount: params.expectedAmount,
    referenceId: parsed.referenceId,
    channelDetected: parsed.channelDetected,
    selectedMethod: params.selectedMethod,
    ocrSucceeded,
  });

  return {
    screenshotHash,
    ...parsed,
    confidence,
    ocrSucceeded,
    warnings,
  };
}
