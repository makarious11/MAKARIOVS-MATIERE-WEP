import { EGYPT_GOVERNORATES, type GovernorateOption } from '@/lib/governorates';

export interface GovernorateKnowledge {
  value: string;
  govKeywords: string[];
  districts: string[];
  sampleDistrictsAr: string;
  sampleDistrictsEn: string;
}

/**
 * Normalize Arabic and Latin text for reliable matching
 * (unifies alef variants, taa marbuta, alef maksura, removes diacritics).
 */
export function normalizeGeoText(input: string): string {
  return (input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[.,،\-_/()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const EGYPT_GOVERNORATE_KNOWLEDGE: GovernorateKnowledge[] = [
  {
    value: 'cairo',
    govKeywords: ['القاهره', 'cairo', 'le caire', 'محافظه القاهره'],
    districts: [
      'الزمالك', 'zamalek', 'التجمع', 'التجمع الخامس', 'التجمع الاول', 'القاهره الجديده', 'new cairo',
      'المعادي', 'maadi', 'زهراء المعادي', 'مدينه نصر', 'nasr city', 'مصر الجديده', 'heliopolis',
      'المقطم', 'mokattam', 'شبرا', 'shoubra', 'حلوان', 'helwan', 'الرحاب', 'rehab',
      'مدينتي', 'madinaty', 'الشروق', 'shorouk', 'بدر', 'badr', 'العباسيه', 'وسط البلد',
      'جاردن سيتي', 'garden city', 'المنيل', 'manial', 'عين شمس', 'المرج', 'المطريه',
      'السيده زينب', 'مصر القديمه', 'الزيتون', 'حدائق القبه', 'النزهه', 'شيراتون', 'sheraton',
      'العاصمه الاداريه', 'new capital', 'الفسطاط', 'الوايلي', 'باب الشعريه', 'بولاق',
    ],
    sampleDistrictsAr: 'مثال: الزمالك / التجمع الخامس / المعادي',
    sampleDistrictsEn: 'e.g. Zamalek / New Cairo / Maadi',
  },
  {
    value: 'giza',
    govKeywords: ['الجيزه', 'جيزه', 'giza', 'محافظه الجيزه'],
    districts: [
      'المهندسين', 'mohandessin', 'الدقي', 'dokki', 'العجوزه', 'agouza', 'الهرم', 'haram',
      'فيصل', 'faisal', '6 اكتوبر', 'السادس من اكتوبر', 'اكتوبر', 'october', '6th of october',
      'الشيخ زايد', 'زايد', 'sheikh zayed', 'zayed', 'حدائق الاهرام', 'hadayek al ahram',
      'حدائق اكتوبر', 'منشاه البكاري', 'منشأه البكاري', 'امبابه', 'imbaba', 'الوراق', 'بولاق الدكرور',
      'العمرانيه', 'الطالبيه', 'البدرشين', 'الحوامديه', 'العياط', 'كرداسه', 'اوسيم',
      'ابو النمرس', 'القرية الذكيه', 'smart village', 'بيفرلي هيلز', 'بالم هيلز',
    ],
    sampleDistrictsAr: 'مثال: المهندسين / الشيخ زايد / 6 أكتوبر',
    sampleDistrictsEn: 'e.g. Mohandessin / Sheikh Zayed / 6th of October',
  },
  {
    value: 'alexandria',
    govKeywords: ['الاسكندريه', 'اسكندريه', 'alexandria', 'alex'],
    districts: [
      'سموحه', 'smouha', 'سيدي جابر', 'sidi gaber', 'ستانلي', 'stanley', 'ميامي', 'miami',
      'المنتزه', 'montaza', 'المعموره', 'العجمي', 'agami', 'برج العرب', 'borg el arab',
      'محطه الرمل', 'رشدي', 'كفر عبده', 'kafr abdo', 'جليم', 'gleem', 'لوران', 'laurent',
      'سان ستيفانو', 'san stefano', 'سيدي بشر', 'العصافره', 'المندره', 'محرم بك', 'سبورتنج',
      'الشاطبي', 'الابراهيميه', 'فلمنج', 'باكوس', 'السيوف', 'العامريه',
    ],
    sampleDistrictsAr: 'مثال: سموحة / كفر عبده / سيدي جابر',
    sampleDistrictsEn: 'e.g. Smouha / Kafr Abdo / Sidi Gaber',
  },
  {
    value: 'qalyubia',
    govKeywords: ['القليوبيه', 'قليوبيه', 'qalyubia', 'qalyubiya', 'kaliobeya'],
    districts: ['بنها', 'banha', 'شبرا الخيمه', 'shubra el kheima', 'العبور', 'obour', 'قليوب', 'الخانكه', 'طوخ', 'قها', 'شبين القناطر'],
    sampleDistrictsAr: 'مثال: بنها / العبور / شبرا الخيمة',
    sampleDistrictsEn: 'e.g. Banha / Obour City / Shubra El Kheima',
  },
  {
    value: 'dakahlia',
    govKeywords: ['الدقهليه', 'دقهليه', 'dakahlia', 'المنصوره', 'mansoura'],
    districts: ['المنصوره', 'mansoura', 'طلخا', 'talkha', 'ميت غمر', 'السنبلاوين', 'بلقاس', 'دكرنس', 'شربين', 'جمصه', 'المنزله'],
    sampleDistrictsAr: 'مثال: المنصورة / طلخا / ميت غمر',
    sampleDistrictsEn: 'e.g. Mansoura / Talkha / Mit Ghamr',
  },
  {
    value: 'gharbia',
    govKeywords: ['الغربيه', 'غربيه', 'gharbia', 'طنطا', 'tanta'],
    districts: ['طنطا', 'tanta', 'المحله الكبري', 'المحله', 'mahalla', 'كفر الزيات', 'زفتي', 'السنطه', 'بسيون', 'قطور', 'سمنود'],
    sampleDistrictsAr: 'مثال: طنطا / المحلة الكبرى / زفتى',
    sampleDistrictsEn: 'e.g. Tanta / El Mahalla / Zefta',
  },
  {
    value: 'sharqia',
    govKeywords: ['الشرقيه', 'شرقيه', 'sharqia', 'sharkia', 'الزقازيق', 'zagazig'],
    districts: ['الزقازيق', 'zagazig', 'العاشر من رمضان', '10th of ramadan', 'بلبيس', 'منيا القمح', 'فاقوس', 'ابو كبير', 'ههيا', 'ديرب نجم'],
    sampleDistrictsAr: 'مثال: الزقازيق / العاشر من رمضان',
    sampleDistrictsEn: 'e.g. Zagazig / 10th of Ramadan',
  },
  {
    value: 'monufia',
    govKeywords: ['المنوفيه', 'منوفيه', 'monufia', 'menoufia'],
    districts: ['شبين الكوم', 'shibin el kom', 'السادات', 'مدينه السادات', 'sadat city', 'منوف', 'اشمون', 'الباجور', 'قويسنا', 'تلا'],
    sampleDistrictsAr: 'مثال: شبين الكوم / مدينة السادات',
    sampleDistrictsEn: 'e.g. Shibin El Kom / Sadat City',
  },
  {
    value: 'beheira',
    govKeywords: ['البحيره', 'بحيره', 'beheira'],
    districts: ['دمنهور', 'damanhur', 'كفر الدوار', 'kafr el dawwar', 'رشيد', 'ايتاي البارود', 'كوم حماده', 'ابو المطامير', 'الدلنجات', 'ادكو'],
    sampleDistrictsAr: 'مثال: دمنهور / كفر الدوار',
    sampleDistrictsEn: 'e.g. Damanhur / Kafr El Dawwar',
  },
  {
    value: 'kafr_el_sheikh',
    govKeywords: ['كفر الشيخ', 'kafr el sheikh', 'kafr el-sheikh'],
    districts: ['كفر الشيخ', 'دسوق', 'desouk', 'بلطيم', 'baltim', 'فوه', 'سيدي سالم', 'الحامول', 'بيلا', 'قلين'],
    sampleDistrictsAr: 'مثال: كفر الشيخ / دسوق / بلطيم',
    sampleDistrictsEn: 'e.g. Kafr El Sheikh / Desouk / Baltim',
  },
  {
    value: 'damietta',
    govKeywords: ['دمياط', 'damietta'],
    districts: ['دمياط', 'دمياط الجديده', 'new damietta', 'راس البر', 'ras el bar', 'فارسكور', 'الزرقا', 'كفر سعد'],
    sampleDistrictsAr: 'مثال: دمياط الجديدة / رأس البر',
    sampleDistrictsEn: 'e.g. New Damietta / Ras El Bar',
  },
  {
    value: 'port_said',
    govKeywords: ['بورسعيد', 'port said', 'portsaid'],
    districts: ['بورسعيد', 'بورفؤاد', 'port fouad', 'الشرق', 'العرب', 'المناخ', 'الزهور', 'الضواحي'],
    sampleDistrictsAr: 'مثال: بورسعيد / بورفؤاد / حي الشرق',
    sampleDistrictsEn: 'e.g. Port Said / Port Fouad',
  },
  {
    value: 'ismailia',
    govKeywords: ['الاسماعيليه', 'اسماعيليه', 'ismailia'],
    districts: ['الاسماعيليه', 'ismailia', 'فايد', 'fayed', 'القنطره', 'التل الكبير', 'ابو صوير', 'الشيخ زايد الاسماعيليه'],
    sampleDistrictsAr: 'مثال: الإسماعيلية / فايد',
    sampleDistrictsEn: 'e.g. Ismailia / Fayed',
  },
  {
    value: 'suez',
    govKeywords: ['السويس', 'suez'],
    districts: ['السويس', 'suez', 'العين السخنه', 'السخنه', 'ain sokhna', 'فيصل السويس', 'الاربعين', 'عتاقه', 'بور توفيق'],
    sampleDistrictsAr: 'مثال: السويس / العين السخنة',
    sampleDistrictsEn: 'e.g. Suez / Ain Sokhna',
  },
  {
    value: 'fayoum',
    govKeywords: ['الفيوم', 'فيوم', 'fayoum', 'faiyum'],
    districts: ['الفيوم', 'fayoum', 'الفيوم الجديده', 'تونس', 'قريه تونس', 'سنورس', 'اطسا', 'طاميه', 'ابشواي'],
    sampleDistrictsAr: 'مثال: الفيوم / الفيوم الجديدة',
    sampleDistrictsEn: 'e.g. Fayoum / New Fayoum',
  },
  {
    value: 'beni_suef',
    govKeywords: ['بني سويف', 'beni suef'],
    districts: ['بني سويف', 'بني سويف الجديده', 'الواسطي', 'ناصر', 'اهناسيا', 'ببا', 'الفشن', 'سمسطا'],
    sampleDistrictsAr: 'مثال: بني سويف / بني سويف الجديدة',
    sampleDistrictsEn: 'e.g. Beni Suef / New Beni Suef',
  },
  {
    value: 'minya',
    govKeywords: ['المنيا', 'منيا', 'minya'],
    districts: ['المنيا', 'minya', 'المنيا الجديده', 'ملوي', 'mallawi', 'سمالوط', 'بني مزار', 'مغاغه', 'ابو قرقاص', 'دير مواس'],
    sampleDistrictsAr: 'مثال: المنيا / المنيا الجديدة / ملوي',
    sampleDistrictsEn: 'e.g. Minya / New Minya / Mallawi',
  },
  {
    value: 'asyut',
    govKeywords: ['اسيوط', 'asyut', 'assiut'],
    districts: ['اسيوط', 'asyut', 'اسيوط الجديده', 'ديروط', 'منفلوط', 'القوصيه', 'ابوتيج', 'ابنوب', 'البداري'],
    sampleDistrictsAr: 'مثال: أسيوط / أسيوط الجديدة',
    sampleDistrictsEn: 'e.g. Asyut / New Asyut',
  },
  {
    value: 'sohag',
    govKeywords: ['سوهاج', 'sohag'],
    districts: ['سوهاج', 'sohag', 'سوهاج الجديده', 'اخميم', 'جرجا', 'طهطا', 'طما', 'المراغه', 'البلينا', 'دار السلام'],
    sampleDistrictsAr: 'مثال: سوهاج / أخميم / جرجا',
    sampleDistrictsEn: 'e.g. Sohag / Akhmim / Girga',
  },
  {
    value: 'qena',
    govKeywords: ['قنا', 'qena'],
    districts: ['قنا', 'qena', 'نجع حمادي', 'nag hammadi', 'دشنا', 'قوص', 'فرشوط', 'ابوتشت', 'نقاده'],
    sampleDistrictsAr: 'مثال: قنا / نجع حمادي / قوص',
    sampleDistrictsEn: 'e.g. Qena / Nag Hammadi / Qus',
  },
  {
    value: 'luxor',
    govKeywords: ['الاقصر', 'اقصر', 'luxor'],
    districts: ['الاقصر', 'luxor', 'الكرنك', 'karnak', 'طيبه', 'اسنا', 'esna', 'ارمنت', 'القرنه', 'البياضيه'],
    sampleDistrictsAr: 'مثال: الأقصر / الكرنك / طيبة',
    sampleDistrictsEn: 'e.g. Luxor / Karnak / New Thebes',
  },
  {
    value: 'aswan',
    govKeywords: ['اسوان', 'aswan'],
    districts: ['اسوان', 'aswan', 'اسوان الجديده', 'كوم امبو', 'ادفو', 'edfu', 'دراو', 'ابو سمبل', 'abu simbel', 'نصر النوبه'],
    sampleDistrictsAr: 'مثال: أسوان / كوم أمبو / إدفو',
    sampleDistrictsEn: 'e.g. Aswan / Kom Ombo / Edfu',
  },
  {
    value: 'red_sea',
    govKeywords: ['البحر الاحمر', 'بحر احمر', 'red sea', 'الغردقه', 'hurghada', 'الجونه', 'gouna', 'el gouna'],
    districts: [
      'الغردقه', 'hurghada', 'الجونه', 'el gouna', 'gouna', 'سهل حشيش', 'sahl hasheesh',
      'مكادي', 'makadi', 'سفاجا', 'safaga', 'مرسي علم', 'marsa alam', 'القصير', 'el quseir',
      'راس غارب', 'ras gharib', 'شلاتين', 'الدهار', 'الممشي السياحي',
    ],
    sampleDistrictsAr: 'مثال: الغردقة / الجونة / سهل حشيش',
    sampleDistrictsEn: 'e.g. Hurghada / El Gouna / Sahl Hasheesh',
  },
  {
    value: 'south_sinai',
    govKeywords: ['جنوب سيناء', 'south sinai'],
    districts: [
      'شرم الشيخ', 'sharm el sheikh', 'sharm', 'دهب', 'dahab', 'نويبع', 'nuweiba',
      'طابا', 'taba', 'الطور', 'سانت كاترين', 'راس سدر', 'ras sedr', 'خليج نعمه', 'naama bay',
    ],
    sampleDistrictsAr: 'مثال: شرم الشيخ / دهب / رأس سدر',
    sampleDistrictsEn: 'e.g. Sharm El Sheikh / Dahab / Ras Sedr',
  },
  {
    value: 'north_sinai',
    govKeywords: ['شمال سيناء', 'north sinai'],
    districts: ['العريش', 'arish', 'el arish', 'الشيخ زويد', 'رفح', 'بئر العبد', 'الحسنه', 'نخل'],
    sampleDistrictsAr: 'مثال: العريش / بئر العبد',
    sampleDistrictsEn: 'e.g. El Arish / Bir El Abd',
  },
  {
    value: 'matrouh',
    govKeywords: ['مطروح', 'مرسي مطروح', 'matrouh', 'marsa matrouh', 'الساحل الشمالي', 'الساحل', 'north coast'],
    districts: [
      'مرسي مطروح', 'marsa matrouh', 'العلمين', 'العلمين الجديده', 'el alamein', 'new alamein',
      'مراسي', 'marassi', 'هاسيندا', 'سيدي عبد الرحمن', 'الضبعه', 'الحمام', 'سيوه', 'siwa', 'النجيله',
    ],
    sampleDistrictsAr: 'مثال: الساحل الشمالي / العلمين / مرسى مطروح',
    sampleDistrictsEn: 'e.g. North Coast / New Alamein / Marsa Matrouh',
  },
  {
    value: 'new_valley',
    govKeywords: ['الوادي الجديد', 'new valley'],
    districts: ['الخارجه', 'kharga', 'الداخله', 'dakhla', 'الفرافره', 'farafra', 'باريس', 'بلاط'],
    sampleDistrictsAr: 'مثال: الخارجة / الداخلة / الفرافرة',
    sampleDistrictsEn: 'e.g. Kharga / Dakhla / Farafra',
  },
];

function containsToken(normalizedHaystack: string, normalizedNeedle: string): boolean {
  if (!normalizedHaystack || !normalizedNeedle) return false;
  // Pad with spaces so short tokens don't match accidentally inside unrelated words
  const paddedHaystack = ` ${normalizedHaystack} `;
  const paddedNeedle = ` ${normalizedNeedle} `;
  return paddedHaystack.includes(paddedNeedle);
}

/**
 * Detect the Egyptian governorate from a free-form address/city/GPS string.
 * Prioritizes explicit governorate names first, then falls back to district/city matching.
 */
export function detectGovernorateFromText(text: string): GovernorateOption | null {
  const norm = normalizeGeoText(text);
  if (!norm) return null;

  // Pass 1: Explicit governorate keywords (strongest signal, e.g. "الجيزة", "البحر الأحمر", "Cairo")
  for (const item of EGYPT_GOVERNORATE_KNOWLEDGE) {
    for (const kw of item.govKeywords) {
      if (containsToken(norm, normalizeGeoText(kw))) {
        const match = EGYPT_GOVERNORATES.find((g) => g.value === item.value);
        if (match) return match;
      }
    }
  }

  // Pass 2: Known city/district names (e.g. "الغردقة", "الزمالك", "منشأة البكاري", "سموحة")
  for (const item of EGYPT_GOVERNORATE_KNOWLEDGE) {
    for (const dist of item.districts) {
      if (containsToken(norm, normalizeGeoText(dist))) {
        const match = EGYPT_GOVERNORATES.find((g) => g.value === item.value);
        if (match) return match;
      }
    }
  }

  return null;
}

/**
 * Extract governorate and city/district from an OpenStreetMap Nominatim reverse-geocode payload.
 */
export function parseNominatimLocation(data: {
  display_name?: string;
  address?: Record<string, string | undefined>;
}): {
  governorate: GovernorateOption | null;
  city: string;
} {
  const addr = data?.address || {};
  const candidates = [
    addr.state,
    addr.governorate,
    addr.province,
    addr.county,
    addr.city,
    addr.town,
    addr.suburb,
    addr.neighbourhood,
    addr.village,
    data?.display_name,
  ].filter(Boolean) as string[];

  let detectedGov: GovernorateOption | null = null;
  for (const c of candidates) {
    detectedGov = detectGovernorateFromText(c);
    if (detectedGov) break;
  }

  const cityCandidate =
    addr.suburb ||
    addr.neighbourhood ||
    addr.city_district ||
    addr.town ||
    addr.city ||
    addr.village ||
    '';

  return {
    governorate: detectedGov,
    city: cityCandidate,
  };
}

/**
 * Returns governorate-specific placeholder examples for the City/District input.
 */
export function getDistrictPlaceholder(govValue: string, isArabic: boolean): string {
  const found = EGYPT_GOVERNORATE_KNOWLEDGE.find((g) => g.value === govValue);
  if (!found) {
    return isArabic ? 'اكتب اسم المدينة أو الحي' : 'Enter city or district';
  }
  return isArabic ? found.sampleDistrictsAr : found.sampleDistrictsEn;
}

export interface AddressMismatchResult {
  hasMismatch: boolean;
  detectedGov: GovernorateOption | null;
  source: 'address' | 'city' | null;
}

/**
 * Checks whether the typed detailed street address or city clearly belongs
 * to a DIFFERENT governorate than the currently selected one.
 */
export function checkGovernorateMismatch(
  selectedGovValue: string,
  streetAddress: string,
  city: string
): AddressMismatchResult {
  const fromAddress = detectGovernorateFromText(streetAddress);
  if (fromAddress && fromAddress.value !== selectedGovValue) {
    return { hasMismatch: true, detectedGov: fromAddress, source: 'address' };
  }

  const fromCity = detectGovernorateFromText(city);
  if (fromCity && fromCity.value !== selectedGovValue) {
    return { hasMismatch: true, detectedGov: fromCity, source: 'city' };
  }

  return { hasMismatch: false, detectedGov: null, source: null };
}
