import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import { setFormatLanguage } from "./format";

export type Language = "so" | "en" | "ar";

export const LANGUAGES: { code: Language; label: string; native: string }[] = [
  { code: "so", label: "Somali", native: "Soomaali" },
  { code: "en", label: "English", native: "English" },
  { code: "ar", label: "Arabic", native: "العربية" },
];

/** The default language is Somali. */
export const DEFAULT_LANGUAGE: Language = "so";

const STORAGE_KEY = "saafi-language";

/**
 * English string → Somali + Arabic. Any string missing from this table falls
 * back to English, so screens that are not translated yet still work.
 * Placeholders use {name} and are replaced from the `vars` argument.
 */
export const TRANSLATIONS: Record<string, { so: string; ar: string }> = {
  // ---- shared chrome ----
  Dashboard: { so: "Bogga Hore", ar: "لوحة التحكم" },
  // ---- Phase 33 madrasa ----
  "Qur'aanka": { so: "Qur'aanka", ar: "القرآن" },
  Subcis: { so: "Subcis", ar: "السبع" },
  "Who knew today's Qur'aan lesson?": {
    so: "Yaa gartay casharka Qur'aanka ee maanta?",
    ar: "من عرف درس القرآن اليوم؟",
  },
  "Class / level": { so: "Fasalka & Heerarka", ar: "الفصل والمستوى" },
  "Lesson / surah (optional)": {
    so: "Casharka / suuradda (ikhtiyaari)",
    ar: "الدرس / السورة (اختياري)",
  },
  "Current surah": { so: "Suuradda hadda", ar: "السورة الحالية" },
  "Select surah": { so: "Dooro suuradda", ar: "اختر السورة" },
  "e.g. Al-Mulk": { so: "tusaale Al-Mulk", ar: "مثال: الملك" },
  "Knew it": { so: "Wuu gartay", ar: "عرفه" },
  "Did not know": { so: "Ma uusan garan", ar: "لم يعرفه" },
  "Parent message queued": {
    so: "Fariintii waalidka waa la safay",
    ar: "تمت إضافة رسالة ولي الأمر إلى القائمة",
  },
  "No WhatsApp template for this message yet — it sends only with Automatic SMS (textbee) turned on.":
    {
      so: "Fariintan WhatsApp template weli ma leh — kaliya Automatic SMS (textbee) marka la shido ayay baxdaa.",
      ar: "لا يوجد قالب واتساب لهذه الرسالة بعد — تُرسل فقط عند تشغيل الرسائل التلقائية (textbee).",
    },
  "No students in this class yet.": {
    so: "Fasalkan arday weli ma leh.",
    ar: "لا يوجد طلاب في هذا الفصل بعد.",
  },
  "Class subcis: who knew it, who did not.": {
    so: "Subciska fasalka: yaa gartay, yaa garan waayay.",
    ar: "سبع الفصل: من عرفه ومن لم يعرفه.",
  },
  "Subcis portion": { so: "Qaybta subciska", ar: "جزء السبع" },
  "e.g. Al-Mulk 1–10": { so: "tusaale Al-Mulk 1–10", ar: "مثال: الملك ١–١٠" },
  "Save subcis": { so: "Kaydi subciska", ar: "حفظ السبع" },
  "Subcis saved": { so: "Subciskii waa kaydsamay", ar: "تم حفظ السبع" },
  "Choose a class and write the subcis portion.": {
    so: "Fasal dooro oo qor qaybta subciska.",
    ar: "اختر فصلاً واكتب جزء السبع.",
  },
  // ---- Phase 36 subcis from–to ----
  "From surah": { so: "Suuradda laga bilaabayo", ar: "سورة البداية" },
  "From ayah": { so: "Aayadda laga bilaabayo", ar: "آية البداية" },
  "To surah": { so: "Suuradda lagu joojinayo", ar: "سورة النهاية" },
  "To ayah": { so: "Aayadda lagu joojinayo", ar: "آية النهاية" },
  "Choose a class and the subcis start and end surahs.": {
    so: "Fasal dooro, iyo suuradda laga bilaabayo iyo tan lagu joojinayo.",
    ar: "اختر فصلاً وسورة بداية السبع وسورة نهايته.",
  },
  "{surah} has {count} ayahs — enter an ayah from 1 to {count}.": {
    so: "{surah} waxay leedahay {count} aayadood — geli aayad 1 ilaa {count}.",
    ar: "سورة {surah} فيها {count} آية — أدخل آية من 1 إلى {count}.",
  },
  "The subcis end must be at or after its start.": {
    so: "Meesha lagu joojinayo waa inay la mid noqotaa ama ka dambaysaa meesha laga bilaabayo.",
    ar: "نهاية السبع يجب أن تكون عند البداية أو بعدها.",
  },
  "No subcis for this class yet — add one above.": {
    so: "Fasalkan subcis weli ma leh — kor ku dar.",
    ar: "لا يوجد سبع لهذا الفصل بعد — أضفه أعلاه.",
  },
  "Weekly attendance": { so: "Xaadiriska todobaadka", ar: "حضور الأسبوع" },
  "Total days attended": { so: "Wadarta maalmaha la xaadiray", ar: "مجموع أيام الحضور" },
  "Total days absent": { so: "Wadarta maalmaha la maqnaa", ar: "مجموع أيام الغياب" },
  "Previous week": { so: "Toddobaadkii Hore", ar: "الأسبوع السابق" },
  "Next week": { so: "Toddobaadka Xiga", ar: "الأسبوع التالي" },
  "Present (month)": { so: "Joogay (Bishan)", ar: "حاضر (الشهر)" },
  "Absent (month)": { so: "Maqnaa (Bishan)", ar: "غائب (الشهر)" },
  days: { so: "casho", ar: "أيام" },
  "Qur'aan lesson messages (SMS only)": {
    so: "Fariimaha casharka Qur'aanka (SMS kaliya)",
    ar: "رسائل درس القرآن (SMS فقط)",
  },
  "Months advanced": { so: "Bilaha la hormariyay", ar: "الأشهر المقدّمة" },
  "Advance balance": { so: "Haraaga hormarinta", ar: "رصيد التقديم" },
  "Teacher salary (advance deduction)": {
    so: "Mushaharka macallinka (jarid hormarin)",
    ar: "راتب المعلم (خصم التقديم)",
  },
  "Advance deduction": { so: "Jaridda hormarinta", ar: "خصم التقديم" },
  month: { so: "bil", ar: "شهر" },
  "Salary already recorded for this month.": {
    so: "Mushaharka bishan horay ayaa loo diiwaan geliyay.",
    ar: "تم تسجيل راتب هذا الشهر من قبل.",
  },
  "Student advance (hormarin)": { so: "Hormarinta ardayga", ar: "تقديم الطالب" },
  "Apply to open invoice": { so: "Ku dabaq qaansheegta furan", ar: "تطبيقه على الفاتورة المفتوحة" },
  "No open invoice — the advance stays for the next invoice.": {
    so: "Qaansheeg furan ma jiro — hormarintu waxay u hadhaysaa qaansheegta xigta.",
    ar: "لا توجد فاتورة مفتوحة — يبقى التقديم للفاتورة التالية.",
  },
  "Advance applied to invoice": {
    so: "Hormarintii qaansheegta waa lagu dabaqay",
    ar: "تم تطبيق التقديم على الفاتورة",
  },
  "Record the advance above as Customer Advance; apply it here when an invoice is due.": {
    so: "Hormarinta kor ku diiwaan geli Customer Advance; halkan ku dabaq marka qaansheegtu timaado.",
    ar: "سجّل التقديم أعلاه كتقديم عميل؛ وطبّقه هنا عند استحقاق الفاتورة.",
  },
  "Qur'aanka & Subcis": { so: "Qur'aanka & Subcis", ar: "القرآن والسبع" },
  "Qur'aan lesson": { so: "Casharka Qur'aanka", ar: "درس القرآن" },
  "Add teacher": { so: "Ku dar macallin", ar: "إضافة معلم" },
  "Monthly salary": { so: "Mushaharka bisha", ar: "الراتب الشهري" },

  // ---- Phase 35: madrasa xifdi (Qur'aan memorisation by juz) ----
  "Xifdiga Qur'aanka": { so: "Xifdiga Qur'aanka", ar: "حفظ القرآن" },
  "Students grouped by the juz they have memorised: 5, 10, 15, 20, 25, 30.": {
    so: "Ardayda oo loo kala saaray juz-ka ay xifdiyeen: 5, 10, 15, 20, 25, 30.",
    ar: "الطلاب مصنّفون حسب الأجزاء التي حفظوها: 5، 10، 15، 20، 25، 30.",
  },
  "Juz memorised (xifdi)": { so: "Juz-ka xifdiga", ar: "أجزاء الحفظ" },
  "Juz memorised, 0 to 30": {
    so: "Juz-ka la xifdiyay, 0 ilaa 30",
    ar: "الأجزاء المحفوظة، من 0 إلى 30",
  },
  "Enter a whole number from 0 to 30 for the memorised juz.": {
    so: "Juz-ka xifdiga geli tiro buuxda oo 0 ilaa 30 ah.",
    ar: "أدخل عدداً صحيحاً من 0 إلى 30 لأجزاء الحفظ.",
  },
  "{juz} of 30 juz": { so: "{juz} ka mid ah 30 juz", ar: "{juz} من 30 جزءاً" },
  "All brackets": { so: "Dhammaan qaybaha", ar: "كل الفئات" },
  "Search student name": { so: "Raadi magaca ardayga", ar: "ابحث عن اسم الطالب" },
  "No students in this bracket yet.": {
    so: "Qaybtan arday weli ma leh.",
    ar: "لا يوجد طلاب في هذه الفئة بعد.",
  },
  "No students match.": { so: "Arday la mid ah ma jiraan.", ar: "لا يوجد طلاب مطابقون." },
  "+1 juz": { so: "+1 juz", ar: "+1 جزء" },
  "Xifdi updated": { so: "Xifdigii waa cusboonaaday", ar: "تم تحديث الحفظ" },
  "Last updated": { so: "Markii ugu dambaysay", ar: "آخر تحديث" },
  "Memorised the whole Qur'aan (30 juz)": {
    so: "Qur'aanka oo dhan wuu xifdiyay (30 juz)",
    ar: "حفظ القرآن كاملاً (30 جزءاً)",
  },
  "Optional madrasa column: juz (or xifdiJuz), the memorised juz count 0–30.": {
    so: "Tiir ikhtiyaari ah oo madrasada ah: juz (ama xifdiJuz), tirada juz-ka la xifdiyay 0–30.",
    ar: "عمود اختياري للمدرسة: juz (أو xifdiJuz)، عدد الأجزاء المحفوظة 0–30.",
  },

  // ---- Phase 35: Liiska Cas (red list) ----
  "Liiska Cas": { so: "Liiska Cas", ar: "القائمة الحمراء" },
  "Students who did not know the lesson, or were absent, 2 or more days this week (Sabti–Khamiis).":
    {
      so: "Ardayda casharka garan waayay, ama maqnaa, 2 maalmood ama ka badan todobaadkan (Sabti–Khamiis).",
      ar: "الطلاب الذين لم يعرفوا الدرس، أو غابوا، يومين أو أكثر هذا الأسبوع (السبت–الخميس).",
    },
  "Casharka garan waayay (2+ maalmood)": {
    so: "Casharka garan waayay (2+ maalmood)",
    ar: "لم يعرف الدرس (يومان أو أكثر)",
  },
  "Maqnaa (2+ maalmood)": { so: "Maqnaa (2+ maalmood)", ar: "غائب (يومان أو أكثر)" },
  "{count} maalmood": { so: "{count} maalmood", ar: "{count} أيام" },
  "Liiska cas cidna kuma jirto todobaadkan.": {
    so: "Liiska cas cidna kuma jirto todobaadkan.",
    ar: "لا أحد في القائمة الحمراء هذا الأسبوع.",
  },
  Guardian: { so: "Waalid", ar: "ولي الأمر" },

  // ---- Phase 34: madrasa services, batch invoices, grade levels ----
  Excellent: { so: "Aad u fiican", ar: "ممتاز" },
  "Very good": { so: "Aad u wanaagsan", ar: "جيد جدا" },
  Good: { so: "Wanaagsan", ar: "جيد" },
  Acceptable: { so: "La aqbalay", ar: "مقبول" },
  Fail: { so: "Dhacay", ar: "راسب" },
  Categories: { so: "Qaybaha", ar: "الفئات" },
  "New category": { so: "Qayb cusub", ar: "فئة جديدة" },
  "No categories yet.": { so: "Wali qaybo ma jiraan.", ar: "لا توجد فئات بعد." },
  "New service": { so: "Adeeg cusub", ar: "خدمة جديدة" },
  "Add a category first.": { so: "Marka hore qayb ku dar.", ar: "أضف فئة أولاً." },
  Unit: { so: "Cutubka", ar: "الوحدة" },
  "Price (USD)": { so: "Qiimaha (USD)", ar: "السعر (دولار)" },
  Services: { so: "Adeegyo", ar: "الخدمات" },
  "Search service or category": {
    so: "Raadi adeeg ama qayb",
    ar: "ابحث عن خدمة أو فئة",
  },
  "No services yet.": { so: "Wali adeegyo ma jiraan.", ar: "لا توجد خدمات بعد." },
  "No services match your search.": {
    so: "Adeegyo raadinataada la mid ah ma jiraan.",
    ar: "لا توجد خدمات تطابق بحثك.",
  },
  Service: { so: "Adeeg", ar: "الخدمة" },
  Price: { so: "Qiimaha", ar: "السعر" },
  "Add service": { so: "Ku dar adeeg", ar: "إضافة خدمة" },
  "Fee items (monthly fee, registration…) and their default prices.": {
    so: "Lacagaha (lacagta bisha, diiwaangelin…) iyo qiimahooda caadiga ah.",
    ar: "بنود الرسوم (الرسوم الشهرية، التسجيل…) وأسعارها الافتراضية.",
  },
  "Fee items (tuition, registration, uniform…) and their default prices.": {
    so: "Lacagaha (lacagta waxbarashada, diiwaangelin, darees…) iyo qiimahooda caadiga ah.",
    ar: "بنود الرسوم (الرسوم الدراسية، التسجيل، الزي…) وأسعارها الافتراضية.",
  },
  "Change a price and tap outside the box to save it. Old invoices are not changed.": {
    so: "Qiimaha beddel oo meel ka baxsan sanduuqa taabo si uu u kaydsamo. Qaansheegyada hore isma beddelaan.",
    ar: "غيّر السعر واضغط خارج المربع لحفظه. لا تتغير الفواتير القديمة.",
  },
  "Service added": { so: "Adeeggii waa lagu daray", ar: "تمت إضافة الخدمة" },
  "Enter a name and choose a category.": {
    so: "Magac geli oo qayb dooro.",
    ar: "أدخل اسماً واختر فئة.",
  },
  "Enter a price of 0 or more.": {
    so: "Qiime 0 ama ka badan geli.",
    ar: "أدخل سعراً قدره 0 أو أكثر.",
  },
  "Create the same invoice for every student in a class at once.": {
    so: "Hal mar u samee qaansheeg isku mid ah arday kasta oo fasalka ku jira.",
    ar: "أنشئ نفس الفاتورة لكل طالب في الفصل دفعة واحدة.",
  },
  "New batch": { so: "Qaansheegyo badan oo cusub", ar: "دفعة جديدة" },
  "Add classes in Settings first.": {
    so: "Marka hore fasallo ku dar Dejinta.",
    ar: "أضف الفصول في الإعدادات أولاً.",
  },
  "Add classes in Settings (or buses in Buses) first.": {
    so: "Marka hore fasallo ku dar Dejinta (ama basas ku dar Basaska).",
    ar: "أضف الفصول في الإعدادات (أو الحافلات في الحافلات) أولاً.",
  },
  "Fee type": { so: "Nooca lacagta", ar: "نوع الرسوم" },
  "Service (per class)": { so: "Adeeg (fasal kasta)", ar: "خدمة (لكل فصل)" },
  "Bus Fee (per bus)": { so: "Lacagta Basaska (bas kasta)", ar: "رسوم الحافلة (لكل حافلة)" },
  "Employee sponsored Fee": {
    so: "Lacagta shaqaalaha ay bixiyaan",
    ar: "رسوم مكفولة من الموظفين",
  },
  Quantity: { so: "Tirada", ar: "الكمية" },
  "Unit price (USD)": { so: "Qiimaha cutubka (USD)", ar: "سعر الوحدة (دولار)" },
  "Invoice date": { so: "Taariikhda qaansheegta", ar: "تاريخ الفاتورة" },
  "Required date": { so: "Taariikhda loo baahan yahay", ar: "التاريخ المطلوب" },
  "Skip students with a Full or Free scholarship": {
    so: "Ka bood ardayda deeqda waxbarasho ee buuxda ama bilaashka ah leh",
    ar: "تخطَّ الطلاب ذوي المنحة الكاملة أو المجانية",
  },
  "Give Half-scholarship students a 50% discount": {
    so: "Ardayda deeqda badhka leh sii dhimis 50%",
    ar: "امنح طلاب نصف المنحة خصماً 50٪",
  },
  "No fee set yet — add one in Services (Adeegyo) first, e.g. the monthly fee with its price, then come back here.":
    {
      so: "Wali lacag lama dejin — marka hore mid ku dar Adeegyo, tusaale lacagta bisha iyo qiimaheeda, ka dib halkan ku soo noqo.",
      ar: "لم تُحدد رسوم بعد — أضف واحدة في الخدمات أولاً، مثل الرسوم الشهرية وسعرها، ثم عد إلى هنا.",
    },
  "Create invoices": { so: "Samee qaansheegyo", ar: "إنشاء الفواتير" },
  "Past batches": { so: "Qaansheegyadii hore", ar: "الدفعات السابقة" },
  "Search class, item or date": {
    so: "Raadi fasal, shay ama taariikh",
    ar: "ابحث عن فصل أو بند أو تاريخ",
  },
  "No batch invoices yet.": {
    so: "Wali qaansheegyo badan ma jiraan.",
    ar: "لا توجد فواتير جماعية بعد.",
  },
  "No batches match your search.": {
    so: "Qaansheegyo raadinataada la mid ah ma jiraan.",
    ar: "لا توجد دفعات تطابق بحثك.",
  },
  Item: { so: "Shayga", ar: "البند" },
  "Save marks": { so: "Kaydi dhibcaha", ar: "حفظ الدرجات" },
  "Choose a service.": { so: "Adeeg dooro.", ar: "اختر خدمة." },
  "Quantity must be more than 0.": {
    so: "Tiradu waa inay ka badnaataa 0.",
    ar: "يجب أن تكون الكمية أكبر من 0.",
  },
  "Price must be more than 0.": {
    so: "Qiimuhu waa inuu ka badnaadaa 0.",
    ar: "يجب أن يكون السعر أكبر من 0.",
  },
  "Invoice date is required.": {
    so: "Taariikhda qaansheegta waa loo baahan yahay.",
    ar: "تاريخ الفاتورة مطلوب.",
  },
  "Required date cannot be before the invoice date.": {
    so: "Taariikhda loo baahan yahay kama horrayn karto taariikhda qaansheegta.",
    ar: "لا يمكن أن يكون التاريخ المطلوب قبل تاريخ الفاتورة.",
  },
  "Every student already has this invoice for the month.": {
    so: "Arday kasta horay ayuu u leeyahay qaansheegtan bisha.",
    ar: "كل طالب لديه هذه الفاتورة لهذا الشهر بالفعل.",
  },
  "No students to invoice.": {
    so: "Arday qaansheeg loo sameeyo ma jiraan.",
    ar: "لا يوجد طلاب لإصدار فواتير لهم.",
  },
  "Batch deleted": { so: "Qaansheegyadii waa la tirtiray", ar: "تم حذف الدفعة" },
  "Add a bus first.": { so: "Marka hore bas ku dar.", ar: "أضف حافلة أولاً." },

  // ---- Phase 20: mobile-money SMS reconciliation ----
  "Mobile Money": { so: "Lacagta Moobilka", ar: "الأموال عبر الهاتف" },
  "Paste payment SMS": { so: "Ku dheji SMS-ka lacagta", ar: "الصق رسائل الدفع" },
  "Copy the Zaad, eDahab or EVC Plus SMS from the school phone and paste them here. An exact match marks the invoice paid by itself; anything unclear waits for you below.":
    {
      so: "SMS-ka Zaad, eDahab ama EVC Plus ka soo guuri taleefanka dugsiga oo halkan ku dheji. Midka saxda ah qaansheegta iskiis ayuu u calaamadinayaa; midka aan caddayn hoos ayuu ku sugayaa.",
      ar: "انسخ رسائل Zaad أو eDahab أو EVC Plus من هاتف المدرسة والصقها هنا. التطابق التام يعلّم الفاتورة مدفوعة تلقائياً؛ وغير الواضح ينتظرك بالأسفل.",
    },
  "Import and match": { so: "Soo geli oo iswaafaji", ar: "استيراد ومطابقة" },
  "{imported} SMS imported: {matched} matched, {pending} to confirm, {dup} duplicates.": {
    so: "{imported} SMS waa soo galeen: {matched} waa iswaafaqeen, {pending} waa in aad xaqiijisaa, {dup} waa kuwo hore u jiray.",
    ar: "تم استيراد {imported} رسالة: {matched} تطابقت، {pending} بانتظار تأكيدك، {dup} مكررة.",
  },
  "Received (USD)": { so: "Soo gashay (USD)", ar: "المستلم (USD)" },
  "Sent (USD)": { so: "Baxday (USD)", ar: "المرسل (USD)" },
  "Still owed on invoices": { so: "Qaansheegyada weli maqan", ar: "المتبقي على الفواتير" },
  "Waiting for your confirmation": {
    so: "Xaqiijintaada ayay sugayaan",
    ar: "بانتظار تأكيدك",
  },
  "Confirm payment": { so: "Xaqiiji lacagta", ar: "تأكيد الدفع" },
  "Not a fee": { so: "Lacag dugsi ma aha", ar: "ليست رسوماً" },
  "Amount in USD": { so: "Qaddarka USD ahaan", ar: "المبلغ بالدولار" },
  "Choose the invoice this payment belongs to.": {
    so: "Dooro qaansheegta lacagtani leedahay.",
    ar: "اختر الفاتورة التي يخصها هذا الدفع.",
  },
  "Payment recorded on the invoice.": {
    so: "Lacagtii qaansheegta waa ku qoran tahay.",
    ar: "تم تسجيل الدفع على الفاتورة.",
  },
  "Mobile-money history": { so: "Taariikhda lacagta moobilka", ar: "سجل الأموال عبر الهاتف" },
  "No mobile-money SMS imported yet.": {
    so: "SMS lacag moobil weli lama soo gelin.",
    ar: "لم يتم استيراد رسائل أموال عبر الهاتف بعد.",
  },
  Provider: { so: "Shirkadda", ar: "الشركة" },
  "From / to": { so: "Ka yimid / u baxday", ar: "من / إلى" },
  Matched: { so: "Waa iswaafaqday", ar: "تطابقت" },
  Unmatched: { so: "Lama helin", ar: "غير متطابقة" },
  Ignored: { so: "Waa la dhaafay", ar: "تم تجاهلها" },
  "Only the school administrator or cashier can reconcile mobile-money payments.": {
    so: "Maamulaha dugsiga ama xisaabiyaha oo keliya ayaa iswaafajin kara lacagta moobilka.",
    ar: "يمكن لمسؤول المدرسة أو أمين الصندوق فقط مطابقة مدفوعات الهاتف.",
  },
  // ---- Phase 21: outgoing categories, salary tick, reports, alerts ----
  Rent: { so: "Kiro", ar: "الإيجار" },
  Electricity: { so: "Koronto", ar: "الكهرباء" },
  Transport: { so: "Gaadiid", ar: "النقل" },
  "Other expense": { so: "Kharash kale", ar: "مصروفات أخرى" },
  Uncategorized: { so: "Aan la kala soocin", ar: "غير مصنفة" },
  "Expense report (this month)": {
    so: "Warbixinta kharashka (bishan)",
    ar: "تقرير المصروفات (هذا الشهر)",
  },
  "Today: received {received}, sent {sent}": {
    so: "Maanta: soo gashay {received}, baxday {sent}",
    ar: "اليوم: المستلم {received}، المرسل {sent}",
  },
  "Low balance: {provider} is {balance} (alert below {threshold})": {
    so: "Hadhaagu waa hooseeyaa: {provider} waa {balance} (digniintu waa {threshold} ka hooseeya)",
    ar: "الرصيد منخفض: {provider} هو {balance} (التنبيه دون {threshold})",
  },
  "Warn me when the balance falls below (USD)": {
    so: "Iiga dig marka hadhaagu ka hooseeyo (USD)",
    ar: "نبهني عندما ينخفض الرصيد دون (USD)",
  },
  "{count} incoming payment(s) still unmatched after 2 days — check them below.": {
    so: "{count} lacag oo soo gashay weli lama helin 2 maalmood ka dib — hoos ka eeg.",
    ar: "{count} دفعة واردة ما زالت غير متطابقة بعد يومين — تحقق منها بالأسفل.",
  },
  "Salary ticked in payroll.": {
    so: "Mushaharkii payroll-ka waa ku tick-garaysan yahay.",
    ar: "تم تعليم الراتب في كشف الرواتب.",
  },
  "Category saved.": { so: "Noocii kharashka waa kaydsan yahay.", ar: "تم حفظ نوع المصروف." },
  // ---- Phase 22: guardian + recipient learning ----
  // ---- Phase 23: Android app SMS auto-forwarding ----
  "Phone app (automatic SMS)": {
    so: "App-ka taleefanka (SMS automatic ah)",
    ar: "تطبيق الهاتف (رسائل تلقائية)",
  },
  "Install the MaamulTech app on the school phone, choose the SIM to watch, and paste this code into the app. Zaad/eDahab/EVC SMS then arrive here by themselves — no copying.":
    {
      so: "App-ka MaamulTech ku rakib taleefanka dugsiga, dooro SIM-ka la soconayo, code-kan app-ka geli. SMS-ka Zaad/eDahab/EVC markaas iskood ayay halkan u soo gelayaan — copy ma jiro.",
      ar: "ثبّت تطبيق MaamulTech على هاتف المدرسة، اختر الشريحة المراد مراقبتها، والصق هذا الرمز في التطبيق. ستصل رسائل Zaad/eDahab/EVC إلى هنا تلقائياً — دون نسخ.",
    },
  "Create phone code": { so: "Samee code taleefan", ar: "إنشاء رمز الهاتف" },
  "Phone name": { so: "Magaca taleefanka", ar: "اسم الهاتف" },
  "Copy this code now — it is shown only once.": {
    so: "Code-kan hadda copy-garee — hal mar oo keliya ayuu muuqdaa.",
    ar: "انسخ هذا الرمز الآن — يظهر مرة واحدة فقط.",
  },
  "Last seen": { so: "Markii ugu dambaysay", ar: "آخر ظهور" },
  "Never connected yet": { so: "Weli ma soo xidhmin", ar: "لم يتصل بعد" },
  "Learned numbers": { so: "Number-rada la bartay", ar: "الأرقام المتعلمة" },
  "A guardian number matched or confirmed once is remembered: their next payment marks the student paid by itself. An outgoing number categorized once keeps its category (rent, electricity, salary…).":
    {
      so: "Number waalid oo hal mar la iswaafajiyay ama la xaqiijiyay waa la xasuusanayaa: lacagta xigta ardayga iskiis ayay u calaamadinaysaa. Number baxay oo hal mar la kala soocay noociisu waa sii jirayaa (kiro, koronto, mushahar…).",
      ar: "رقم ولي الأمر الذي طُوبق أو أُكّد مرة يُحفظ: دفعته التالية تعلّم الطالب مدفوعاً تلقائياً. والرقم الصادر المصنّف مرة يحتفظ بتصنيفه (إيجار، كهرباء، راتب…).",
    },
  "Guardian of {student}": { so: "Waalidka {student}", ar: "ولي أمر {student}" },
  "No numbers learned yet — confirm a payment or categorize an outgoing SMS and it will be remembered here.":
    {
      so: "Number weli lama baran — lacag xaqiiji ama SMS baxay kala sooc, halkan ayuu ku xasuusnaanayaa.",
      ar: "لم تُتعلم أرقام بعد — أكّد دفعة أو صنّف رسالة صادرة وستُحفظ هنا.",
    },
  // ---- Phase 30: notifications, payees, school-only history/reports ----
  Notifications: { so: "Ogeysiisyada lacagta", ar: "إشعارات الأموال" },
  "Money notifications": { so: "Ogeysiisyada lacagta", ar: "إشعارات الأموال" },
  "Is this money yours (personal) or the school's?": {
    so: "Lacagtani ma mid ku khusaysa (shaqsi) mise waa mid dugsi?",
    ar: "هل هذا المال شخصي أم يخص المدرسة؟",
  },
  "School money": { so: "Mid dugsi", ar: "مال المدرسة" },
  "Personal money": { so: "Mid shaqsi", ar: "مال شخصي" },
  "Remember this number": { so: "Xusuuso numberkan", ar: "تذكّر هذا الرقم" },
  "Registered in the system": { so: "System-ka ayuu diiwaan gashan yahay", ar: "مسجل في النظام" },
  "No new money notifications.": {
    so: "Ogeysiis lacag oo cusub ma jiro.",
    ar: "لا إشعارات أموال جديدة.",
  },
  "{count} transaction(s) from this number": {
    so: "{count} dhaqdhaqaaq oo numberkan ka yimid",
    ar: "{count} معاملة من هذا الرقم",
  },
  "Classify all from this number": {
    so: "Dhammaan numberkan kala sooc",
    ar: "صنّف كل معاملات هذا الرقم",
  },
  Dismiss: { so: "Iska dhaaf", ar: "تجاهل" },
  "Registered payees": { so: "Dadka diiwaan gashan", ar: "المستفيدون المسجلون" },
  "Register rent, electricity, water and other regular payments. Money sent to them is school money automatically, in their category — no notification.":
    {
      so: "Diiwaan geli kirada, korontada, biyaha iyo lacagaha kale ee joogtada ah. Lacagta loo diro waa mid dugsi si automatic ah, noocooda — ogeysiis ma jiro.",
      ar: "سجّل الإيجار والكهرباء والماء والمدفوعات المنتظمة الأخرى. المال المرسل إليهم مال مدرسة تلقائياً وبتصنيفه — دون إشعار.",
    },
  "Add payee": { so: "Ku dar qof diiwaan gashan", ar: "إضافة مستفيد" },
  Water: { so: "Biyo", ar: "الماء" },
  Internet: { so: "Internet", ar: "الإنترنت" },
  "Expected amount (USD)": { so: "Qaddarka la filayo (USD)", ar: "المبلغ المتوقع (دولار)" },
  "Day of month": { so: "Maalinta bisha", ar: "يوم الشهر" },
  "Last payment": { so: "Lacagtii ugu dambaysay", ar: "آخر دفعة" },
  "This month": { so: "Bishan", ar: "هذا الشهر" },
  "No payees registered yet.": {
    so: "Qof diiwaan gashan weli ma jiro.",
    ar: "لا مستفيدون مسجلون بعد.",
  },
  "Payee saved.": { so: "Qofkii diiwaan gashnaa waa kaydsan yahay.", ar: "تم حفظ المستفيد." },
  "Payee removed. Past transactions are kept.": {
    so: "Qofkii waa la saaray. Dhaqdhaqaaqyadii hore waa sii jiraan.",
    ar: "تمت إزالة المستفيد. المعاملات السابقة محفوظة.",
  },
  "Money reports": { so: "Warbixinnada lacagta", ar: "تقارير الأموال" },
  Daily: { so: "Maalinle", ar: "يومي" },
  Weekly: { so: "Isbuucle", ar: "أسبوعي" },
  Monthly: { so: "Bille", ar: "شهري" },
  "School money only": { so: "Lacagta dugsiga oo keliya", ar: "أموال المدرسة فقط" },
  Net: { so: "Hadhaaga", ar: "الصافي" },
  "Fees received": { so: "Lacagta ardayda soo gashay", ar: "الرسوم المستلمة" },
  Transactions: { so: "Dhaqdhaqaaqyo", ar: "المعاملات" },
  "Download CSV": { so: "Soo dejiso CSV", ar: "تنزيل CSV" },
  "Personal (hidden)": { so: "Shaqsi (qarsoon)", ar: "شخصي (مخفي)" },
  "Show personal transactions": {
    so: "Muuji dhaqdhaqaaqa shaqsiga ah",
    ar: "إظهار المعاملات الشخصية",
  },
  "Personal money is not in history, totals or reports.": {
    so: "Lacagta shaqsiga ahi kuma jirto taariikhda, wadarta ama warbixinnada.",
    ar: "المال الشخصي ليس في السجل أو المجاميع أو التقارير.",
  },
  "Move to school money": { so: "U wareeji mid dugsi", ar: "نقل إلى مال المدرسة" },
  "Remembered numbers": { so: "Number-rada la xusuustay", ar: "الأرقام المتذكرة" },
  Forget: { so: "Illow", ar: "نسيان" },
  "Classified.": { so: "Waa la kala soocay.", ar: "تم التصنيف." },
  // ---- Phase 19: announcements, activity log ----
  Announcements: { so: "Ogeysiisyada", ar: "الإعلانات" },
  "New announcement": { so: "Ogeysiis cusub", ar: "إعلان جديد" },
  "Who receives it": { so: "Cidda gaadhaysa", ar: "من يستلمه" },
  Everyone: { so: "Qof walba", ar: "الجميع" },
  "Teachers only": { so: "Macalimiinta oo keliya", ar: "المعلمون فقط" },
  "One class only": { so: "Fasal gaar ah oo keliya", ar: "فصل واحد فقط" },
  Priority: { so: "Muhiimad", ar: "الأولوية" },
  Normal: { so: "Caadi ah", ar: "عادية" },
  High: { so: "Degdeg ah", ar: "عالية" },
  "Pin to top": { so: "Kor ku dheji", ar: "تثبيت في الأعلى" },
  "Expires on (optional)": { so: "Wuu dhacayaa (ikhtiyaari)", ar: "ينتهي في (اختياري)" },
  Publish: { so: "Daabac", ar: "نشر" },
  "No announcements yet.": { so: "Ogeysiis weli ma jiro.", ar: "لا توجد إعلانات بعد." },
  "Announcement published": { so: "Ogeysiisku waa baxay", ar: "تم نشر الإعلان" },
  "Delete this announcement?": { so: "Ma tirtirtaa ogeysiiskan?", ar: "هل تحذف هذا الإعلان؟" },
  Revoke: { so: "Ka noqo (revoke)", ar: "إلغاء" },
  Revoked: { so: "La joojiyay", ar: "ملغاة" },
  "Activity Log": { so: "Diiwaanka Dhaqdhaqaaqa", ar: "سجل النشاط" },
  "Who did what, and when.": { so: "Cidda wax samaysay iyo goorta.", ar: "من فعل ماذا ومتى." },
  "Only the school administrator can view the activity log.": {
    so: "Maamulaha dugsiga oo keliya ayaa arki kara diiwaanka.",
    ar: "يمكن لمسؤول المدرسة فقط عرض سجل النشاط.",
  },
  "Search activity…": { so: "Raadi dhaqdhaqaaq…", ar: "ابحث في النشاط…" },
  "No activity recorded yet.": {
    so: "Dhaqdhaqaaq weli lama diiwaangelin.",
    ar: "لم يتم تسجيل أي نشاط بعد.",
  },
  "All invoices": { so: "Dhammaan qaansheegta", ar: "كل الفواتير" },
  "All payments": { so: "Dhammaan lacag-bixinnada", ar: "كل المدفوعات" },
  "Loading…": { so: "Sug…", ar: "جارٍ التحميل…" },
  Save: { so: "Kaydi", ar: "حفظ" },
  Cancel: { so: "Ka noqo", ar: "إلغاء" },
  Delete: { so: "Tirtir", ar: "حذف" },
  Edit: { so: "Beddel", ar: "تعديل" },
  Add: { so: "Ku dar", ar: "إضافة" },
  Search: { so: "Raadi", ar: "بحث" },
  "Please wait…": { so: "Fadlan sug…", ar: "يرجى الانتظار…" },
  "Sign in": { so: "Gal", ar: "تسجيل الدخول" },
  "Sign out": { so: "Ka bax", ar: "تسجيل الخروج" },
  "Create account": { so: "Samee account", ar: "إنشاء حساب" },
  "New school accounts are created by the MaamulTech administrator.": {
    so: "Akoonnada cusub ee dugsiyada waxaa sameeya maamulaha MaamulTech.",
    ar: "يتم إنشاء حسابات المدارس الجديدة من قبل مسؤول MaamulTech.",
  },
  "Your account was created. Sign in with your username.": {
    so: "Akoonkaaga waa la sameeyay. Ku gal username-kaaga.",
    ar: "تم إنشاء حسابك. سجّل الدخول باستخدام اسم المستخدم الخاص بك.",
  },
  "Invite staff": { so: "Ku casuum shaqaalaha", ar: "دعوة الموظفين" },
  "Invite a teacher or cashier. They create their account from the link — it works once and expires in 7 days.":
    {
      so: "Ku casuum macallin ama kaashier. Akoonkooda waxay ka sameeyaan linkiga — hal mar ayuu shaqeeyaa wuxuuna dhacayaa 7 maalmood gudahood.",
      ar: "ادعُ معلماً أو أمين صندوق. ينشئون حسابهم من الرابط — يعمل مرة واحدة وينتهي خلال 7 أيام.",
    },
  "Create invitation link": { so: "Samee linkiga casuumaadda", ar: "إنشاء رابط الدعوة" },
  "Invitation created. Copy the link now — it is shown only once.": {
    so: "Casuumaadda waa la sameeyay. Koobbi linkiga hadda — hal mar kaliya ayaa la tusayaa.",
    ar: "تم إنشاء الدعوة. انسخ الرابط الآن — يظهر مرة واحدة فقط.",
  },
  "Pending invitations": { so: "Casuumaado sugaya", ar: "الدعوات المعلقة" },
  "Enter an email address.": { so: "Geli ciwaanka emailka.", ar: "أدخل عنوان بريد إلكتروني." },
  "Could not create the invitation.": {
    so: "Casuumaadda lama sameyn karin.",
    ar: "تعذّر إنشاء الدعوة.",
  },
  "Could not cancel the invitation.": {
    so: "Casuumaadda lama joojin karin.",
    ar: "تعذّر إلغاء الدعوة.",
  },
  "Invitation cancelled": { so: "Casuumaadda waa la joojiyay", ar: "تم إلغاء الدعوة" },
  "Cancel the invitation for {{email}}?": {
    so: "Ma joojinaysaa casuumaadda {{email}}?",
    ar: "هل تريد إلغاء الدعوة لـ {{email}}؟",
  },
  Expires: { so: "Wuu dhacayaa", ar: "تنتهي" },
  "Back to sign in": { so: "Ku noqo galitaanka", ar: "العودة إلى تسجيل الدخول" },
  "Welcome, {name}": { so: "Ku soo dhawoow, {name}", ar: "مرحباً، {name}" },
  "MaamulTech School Management · Secure school workspace": {
    so: "MaamulTech Maareynta Dugsiga · Goob sugan oo dugsiga",
    ar: "MaamulTech لإدارة المدارس · مساحة مدرسية آمنة",
  },
  Saved: { so: "Waa la kaydiyay", ar: "تم الحفظ" },
  "Saving…": { so: "Wuu kaydinayaa…", ar: "جارٍ الحفظ…" },
  Unsaved: { so: "Lama kaydin", ar: "غير محفوظ" },
  "Not saved": { so: "Lama kaydin", ar: "لم يتم الحفظ" },
  "Sync now": { so: "Isku xidh hadda", ar: "مزامنة الآن" },
  "Discard my changes": { so: "Tirtir isbeddelladayda", ar: "تجاهل تغييراتي" },
  "Overdue invoices": { so: "Qaansheegyo dhaaftay", ar: "فواتير متأخرة" },
  "No overdue invoices.": { so: "Qaansheeg dhaaftay ma jiro.", ar: "لا توجد فواتير متأخرة." },
  "All changes are saved to the database": {
    so: "Dhammaan isbeddellada waa la kaydiyay",
    ar: "تم حفظ جميع التغييرات في قاعدة البيانات",
  },
  "last checked {time}": { so: "markii ugu dambeysay la hubiyay {time}", ar: "آخر تحقق {time}" },
  "due since {date}": { so: "waxaa la sugayay ilaa {date}", ar: "مستحق منذ {date}" },
  "Your latest changes will be saved in a moment.": {
    so: "Isbeddelladaadii ugu dambeeyay daqiiqado kadib waa la kaydinayaa.",
    ar: "سيتم حفظ أحدث تغييراتك بعد لحظات.",
  },
  "Saving to the database…": { so: "Wuu kaydinayaa…", ar: "جارٍ الحفظ في قاعدة البيانات…" },
  "Your changes are kept on this device. Do not clear the browser data until this says Saved.": {
    so: "Isbeddelladaadu waxay ku kaydsan yihiin qalabkan. Ha tirtirin xogta browser-ka ilaa ay ka dhahdo waa la kaydiyay.",
    ar: "تغييراتك محفوظة على هذا الجهاز. لا تمسح بيانات المتصفح حتى تظهر رسالة تم الحفظ.",
  },
  Home: { so: "Bogga Hore", ar: "الرئيسية" },
  "Platform administration": { so: "Maamulka platform-ka", ar: "إدارة المنصة" },
  "Notifications ({count})": { so: "Ogeysiisyo ({count})", ar: "إشعارات ({count})" },
  "Database status: {label}": {
    so: "Xaaladda database-ka: {label}",
    ar: "حالة قاعدة البيانات: {label}",
  },
  "Some changes could not be saved to the database yet. If you sign out now they will be lost. Sign out anyway?":
    {
      so: "Isbeddello qaar weli lama kaydin. Haddii aad hadda ka baxdo waa lumi doonaan. Ma ka baxaysaa?",
      ar: "تعذّر حفظ بعض التغييرات في قاعدة البيانات بعد. إذا سجّلت الخروج الآن ستفقدها. هل تريد تسجيل الخروج على أي حال؟",
    },
  "Unknown student": { so: "Arday aan la aqoon", ar: "طالب غير معروف" },
  "Records only.": { so: "Diiwaangelin kaliya.", ar: "سجلات فقط." },
  "Recording a payment here does not move any money. No E-Dahab, Zaad, bank or other payment gateway is connected in this build.":
    {
      so: "Lacag-bixin halkan lagu diiwaangeliyay lacag ma dhaqaajiso. E-Dahab, Zaad, bangiyo ama hab lacag-bixineed oo kale kuma xiran dhismahan.",
      ar: "تسجيل دفعة هنا لا يحرّك أي أموال. لا توجد بوابة دفع E-Dahab أو Zaad أو بنك أو غيرها متصلة في هذا الإصدار.",
    },
  "Coming soon — not yet built": { so: "Wali lama dhisin", ar: "قريباً — لم يُبنَ بعد" },

  // ---- sign in / sign up ----
  "Create your school account": { so: "Samee account-ka dugsigaaga", ar: "أنشئ حساب مدرستك" },
  "Reset your password": { so: "Dib u deji password-kaaga", ar: "إعادة تعيين كلمة المرور" },
  "Forgot your password?": { so: "Password-kaagii ma illowday?", ar: "هل نسيت كلمة المرور؟" },
  "Resend verification email": {
    so: "Dib u dir email-ka xaqiijinta",
    ar: "إعادة إرسال بريد التحقق",
  },
  "Send reset link": { so: "Dir link-ga dib-u-dejinta", ar: "إرسال رابط إعادة التعيين" },
  "First time using MaamulTech? ": {
    so: "Markii ugu horreysay ee aad MaamulTech isticmaasho? ",
    ar: "أول مرة تستخدم MaamulTech؟ ",
  },
  "Already have an account? ": { so: "Account hore ma leedahay? ", ar: "لديك حساب بالفعل؟ " },
  "Remembered your password? ": {
    so: "Password-kaagii ma xasuusatay? ",
    ar: "هل تذكرت كلمة المرور؟ ",
  },
  "School name": { so: "Magaca dugsiga", ar: "اسم المدرسة" },
  "Your school name": { so: "Magaca dugsigaaga", ar: "اسم مدرستك" },
  "Full name": { so: "Magaca oo buuxa", ar: "الاسم الكامل" },
  "Your full name": { so: "Magacaaga oo buuxa", ar: "اسمك الكامل" },
  "Email address": { so: "Cinwaanka email-ka", ar: "عنوان البريد الإلكتروني" },
  Password: { so: "Password", ar: "كلمة المرور" },
  "Your password": { so: "Password-kaaga", ar: "كلمة المرور الخاصة بك" },
  "At least 4 characters": { so: "Ugu yaraan 4 xaraf", ar: "4 أحرف على الأقل" },
  "Confirm password": { so: "Xaqiiji password-ka", ar: "تأكيد كلمة المرور" },
  "Re-enter your password": { so: "Dib u qor password-kaaga", ar: "أعد إدخال كلمة المرور" },
  "Enter your email and password.": {
    so: "Geli email-kaaga iyo password-kaaga.",
    ar: "أدخل بريدك الإلكتروني وكلمة المرور.",
  },
  "Enter your email address.": {
    so: "Geli cinwaanka email-kaaga.",
    ar: "أدخل عنوان بريدك الإلكتروني.",
  },
  "Enter your full name.": { so: "Geli magacaaga oo buuxa.", ar: "أدخل اسمك الكامل." },
  "Enter your school name.": { so: "Geli magaca dugsigaaga.", ar: "أدخل اسم مدرستك." },
  "Password must contain at least 4 characters.": {
    so: "Password-ku waa inuu leeyahay ugu yaraan 4 xaraf.",
    ar: "يجب أن تتكون كلمة المرور من 4 أحرف على الأقل.",
  },
  "Passwords do not match.": { so: "Password-yadu isma lahan.", ar: "كلمتا المرور غير متطابقتين." },
  "Could not request a password reset.": {
    so: "Dib-u-dejin password lama codsan karo.",
    ar: "تعذّر طلب إعادة تعيين كلمة المرور.",
  },
  "Something went wrong. Please try again.": {
    so: "Waxbaa qaldamay. Fadlan isku day mar kale.",
    ar: "حدث خطأ ما. يرجى المحاولة مرة أخرى.",
  },
  "Could not resend verification email.": {
    so: "Email-ka xaqiijinta lama dib u diri karo.",
    ar: "تعذّرت إعادة إرسال بريد التحقق.",
  },
  "Database setup required.": {
    so: "Dejinta database-ka ayaa loo baahan yahay.",
    ar: "يلزم إعداد قاعدة البيانات.",
  },
  "School application submitted. Your school must be approved by MaamulTech before you can enter the dashboard. ":
    {
      so: "Codsiga dugsiga waa la gudbiyay. Dugsigaaga waa in MaamulTech ay ansixiso ka hor inta aadan gelin dashboard-ka. ",
      ar: "تم تقديم طلب المدرسة. يجب أن توافق MaamulTech على مدرستك قبل أن تتمكن من دخول لوحة التحكم. ",
    },
  "Account created. ": { so: "Account waa la sameeyay. ", ar: "تم إنشاء الحساب. " },
  "Check your inbox and verify your email address.": {
    so: "Hubi inbox-kaaga oo xaqiiji cinwaanka email-kaaga.",
    ar: "تحقق من بريدك الوارد وأكّد عنوان بريدك الإلكتروني.",
  },
  "Email verification is required, but the verification email could not be delivered. Check the Resend sender settings in .env, then use “Resend verification email” on this screen.":
    {
      so: "Xaqiijinta email-ka ayaa loo baahan yahay, laakiin email-kii xaqiijinta lama gaarsiin. Hubi dejinta Resend sender ee .env, kadibna isticmaal “Dib u dir email-ka xaqiijinta” boggan.",
      ar: "يلزم التحقق من البريد الإلكتروني، لكن تعذّر إرسال بريد التحقق. تحقق من إعدادات مرسل Resend في .env، ثم استخدم «إعادة إرسال بريد التحقق» في هذه الشاشة.",
    },
  "You can now sign in.": { so: "Hadda waad gali kartaa.", ar: "يمكنك الآن تسجيل الدخول." },
  "Your account and school records are stored securely in the connected database. Sign up once, then use Sign in whenever you return. No real payments are processed.":
    {
      so: "Account-kaaga iyo xogta dugsiga waxay si ammaan ah ugu kaydsan yihiin database-ka ku xiran. Isdiiwaangeli hal mar, kadibna isticmaal Gal mar kasta oo aad soo noqoto. Lacag dhab ah lama bixinayo.",
      ar: "يتم تخزين حسابك وسجلات المدرسة بأمان في قاعدة البيانات المتصلة. سجّل مرة واحدة، ثم استخدم تسجيل الدخول كلما عدت. لا تتم معالجة أي مدفوعات حقيقية.",
    },

  // ---- dashboard ----
  "Total Students": { so: "Ardayda oo dhan", ar: "إجمالي الطلاب" },
  Classes: { so: "Fasallada", ar: "الفصول" },
  Male: { so: "Wiilal", ar: "ذكور" },
  Female: { so: "Gabdho", ar: "إناث" },
  Sponsored: { so: "Sponsor leh", ar: "مكفولون" },
  "with a sponsor": { so: "sponsor leh", ar: "لديهم كفيل" },
  "Outstanding Balances": { so: "Lacagta la sugayo", ar: "الأرصدة المستحقة" },
  "{count} invoices": { so: "{count} qaansheeg", ar: "{count} فواتير" },
  due: { so: "la sugayo", ar: "مستحق" },
  "Payments Collected": { so: "Lacag la ururiyay", ar: "المدفوعات المحصلة" },
  recorded: { so: "la diiwaangeliyay", ar: "مسجلة" },
  Invoices: { so: "Qaansheegyo", ar: "الفواتير" },
  "Present Today": { so: "Xaadirka maanta", ar: "الحاضرون اليوم" },
  "of {marked} marked · {late} late": {
    so: "{marked} la calaameeyay · {late} daahay",
    ar: "من {marked} تم تسجيلهم · {late} متأخرون",
  },
  "not marked yet": { so: "wali lama calaamaynin", ar: "لم يتم التسجيل بعد" },
  Modules: { so: "Qaybaha", ar: "الوحدات" },
  "Recent Payments": { so: "Lacag-bixinnadii dambeeyay", ar: "المدفوعات الأخيرة" },
  "No payments recorded yet.": {
    so: "Lacag-bixin wali lama diiwaangelin.",
    ar: "لم يتم تسجيل أي مدفوعات بعد.",
  },
  "Student portal": { so: "Bogga ardayga", ar: "بوابة الطالب" },
  "Student name": { so: "Magaca ardayga", ar: "اسم الطالب" },
  "Admission number": { so: "Lambarka diiwaangelinta", ar: "رقم القبول" },
  Class: { so: "Fasalka", ar: "الفصل" },
  "Academic year": { so: "Sanad-dugsiyeedka", ar: "السنة الدراسية" },
  "No student record is linked to this account. Contact your school administrator.": {
    so: "Account-kan arday lama xiriirin. La xiriir maamulaha dugsiga.",
    ar: "لا يوجد سجل طالب مرتبط بهذا الحساب. اتصل بإدارة المدرسة.",
  },
  "Attendance records": { so: "Diiwaannada xaadiriska", ar: "سجلات الحضور" },
  "Exam results": { so: "Natiijooyinka imtixaanka", ar: "نتائج الامتحانات" },
  "Outstanding balance": { so: "Lacagta la sugayo", ar: "الرصيد المستحق" },
  "Recent attendance": { so: "Xaadiriskii dambeeyay", ar: "الحضور الأخير" },
  "No attendance records yet.": {
    so: "Diiwaan xaadiris wali ma jiro.",
    ar: "لا توجد سجلات حضور بعد.",
  },
  "No exam results yet.": {
    so: "Natiijo imtixaan wali ma jirto.",
    ar: "لا توجد نتائج امتحانات بعد.",
  },
  "Fee invoices": { so: "Qaansheegta lacagta", ar: "فواتير الرسوم" },
  "No invoices recorded.": {
    so: "Qaansheeg wali lama diiwaangelin.",
    ar: "لم يتم تسجيل أي فواتير.",
  },
  "This is a read-only student account. Contact your school for changes to your records.": {
    so: "Account-kan ardaygu waa akhris kaliya. La xiriir dugsiga haddii aad rabto in xogtaada la beddelo.",
    ar: "هذا حساب طالب للقراءة فقط. اتصل بالمدرسة لتغيير سجلاتك.",
  },

  // ---- settings ----
  "Only the school administrator can access school settings and staff invitations.": {
    so: "Kaliya maamulaha dugsiga ayaa geli kara dejinta dugsiga iyo casuumaadda shaqaalaha.",
    ar: "يمكن لمدير المدرسة فقط الوصول إلى إعدادات المدرسة ودعوات الموظفين.",
  },
  "School details, classes and subjects.": {
    so: "Faahfaahinta dugsiga, fasallada iyo maadooyinka.",
    ar: "تفاصيل المدرسة والفصول والمواد.",
  },
  "Staff & student account invitations": {
    so: "Casuumaadaha account-yada shaqaalaha iyo ardayda",
    ar: "دعوات حسابات الموظفين والطلاب",
  },
  "Invite a teacher, cashier, parent, student or school admin by email. Student accounts are linked to exactly one student record and receive read-only access. Each invitation is school-specific and expires after 7 days.":
    {
      so: "Ku casuum macallin, cashier, waalid, arday ama maamule email ahaan. Account-yada ardayda waxay ku xiran yihiin hal arday oo keliya waxayna helayaan akhris kaliya. Casuumaad kasta waa mid dugsiga u gaar ah waxayna dhacaysaa 7 maalmood kadib.",
      ar: "ادعُ معلماً أو أمين صندوق أو ولي أمر أو طالباً أو مدير مدرسة عبر البريد الإلكتروني. ترتبط حسابات الطلاب بسجل طالب واحد فقط وتحصل على وصول للقراءة فقط. كل دعوة خاصة بالمدرسة وتنتهي صلاحيتها بعد 7 أيام.",
    },
  "Invitee's email": { so: "Email-ka qofka la casuumayo", ar: "البريد الإلكتروني للمدعو" },
  Teacher: { so: "Macallin", ar: "معلم" },
  Cashier: { so: "Cashier", ar: "أمين الصندوق" },
  Parent: { so: "Waalid", ar: "ولي أمر" },
  Student: { so: "Arday", ar: "طالب" },
  "School Admin": { so: "Maamule", ar: "مدير المدرسة" },
  "Sending…": { so: "Wuu dirayaa…", ar: "جارٍ الإرسال…" },
  "Send invitation": { so: "Dir casuumaadda", ar: "إرسال الدعوة" },
  "Link this account to one student": {
    so: "Ku xiriiri account-kan hal arday",
    ar: "اربط هذا الحساب بطالب واحد",
  },
  "Link this parent to student(s)": {
    so: "Ku xiriiri waalidkan arday",
    ar: "اربط ولي الأمر هذا بالطلاب",
  },
  "Select exactly one student record for this login.": {
    so: "Dooro hal diiwaan arday ah oo keliya login-kan.",
    ar: "اختر سجل طالب واحد فقط لهذا الحساب.",
  },
  "Hold Ctrl (Windows) or Command (Mac) to select more than one child.": {
    so: "Riix Ctrl (Windows) ama Command (Mac) si aad u doorato in ka badan hal carruur.",
    ar: "اضغط Ctrl (Windows) أو Command (Mac) لاختيار أكثر من طفل واحد.",
  },
  "Assign class(es) to this teacher": {
    so: "U xilsaar fasal(lo) macallinkan",
    ar: "عيّن فصلاً (فصولاً) لهذا المعلم",
  },
  "The teacher will only see students, attendance and exams from these classes.": {
    so: "Macallinku wuxuu arki doonaa oo kaliya ardayda, xaadiriska iyo imtixaannada fasalladan.",
    ar: "سيرى المعلم فقط الطلاب والحضور والامتحانات من هذه الفصول.",
  },
  "Copy invite link": { so: "Koobi link-ga casuumaadda", ar: "نسخ رابط الدعوة" },
  "Recent invitations": { so: "Casuumaadihii dambeeyay", ar: "الدعوات الأخيرة" },
  "Loading invitations…": { so: "Casuumaadaha waa la soo shubayaa…", ar: "جارٍ تحميل الدعوات…" },
  "No invitations yet.": { so: "Casuumaad wali ma jirto.", ar: "لا توجد دعوات بعد." },
  Accepted: { so: "Waa la aqbalay", ar: "تم القبول" },
  Expired: { so: "Wuu dhacay", ar: "منتهية" },
  Pending: { so: "Waa la sugayaa", ar: "قيد الانتظار" },
  Resend: { so: "Dib u dir", ar: "إعادة الإرسال" },
  "Parents and students receive read-only access to linked records. Student accounts see only their own profile, attendance, exam results and fee records. Teachers see only assigned classes; cashiers receive permitted finance and student data. School admins manage only this school's data.":
    {
      so: "Waalidiinta iyo ardaydu waxay helayaan akhris kaliya xogta la xiriiray. Account-yada ardaydu waxay arkaan oo kaliya profile-kooda, xaadiriskooda, natiijooyinkooda imtixaanka iyo qaansheegtooda. Macallimiintu waxay arkaan oo kaliya fasallada loo xilsaaray; cashier-yadu waxay helayaan xogta maaliyadeed iyo ardayda ee loo oggol yahay. Maamulayaashu waxay maamulaan oo kaliya xogta dugsigooda.",
      ar: "يحصل أولياء الأمور والطلاب على وصول للقراءة فقط للسجلات المرتبطة. ترى حسابات الطلاب ملفها الشخصي وحضورها ونتائج امتحاناتها وسجلات رسومها فقط. يرى المعلمون الفصول المعينة لهم فقط؛ ويتلقى أمناء الصندوق البيانات المالية وبيانات الطلاب المسموح بها. يدير مديرو المدارس بيانات مدرستهم فقط.",
    },
  "Could not load invitations.": {
    so: "Casuumaadaha lama soo shubi karo.",
    ar: "تعذّر تحميل الدعوات.",
  },
  "Enter the person's email address.": {
    so: "Geli cinwaanka email-ka qofka.",
    ar: "أدخل عنوان البريد الإلكتروني للشخص.",
  },
  "Select at least one child for this parent.": {
    so: "Dooro ugu yaraan hal carruur waalidkan.",
    ar: "اختر طفلاً واحداً على الأقل لولي الأمر هذا.",
  },
  "Select exactly one student for this student account.": {
    so: "Dooro hal arday oo keliya account-kan ardayga.",
    ar: "اختر طالباً واحداً بالضبط لحساب الطالب هذا.",
  },
  "Select at least one class for this teacher.": {
    so: "Dooro ugu yaraan hal fasal macallinkan.",
    ar: "اختر فصلاً واحداً على الأقل لهذا المعلم.",
  },
  "Invitation email sent. It expires in 7 days.": {
    so: "Email-ka casuumaadda waa la diray. Wuxuu dhacayaa 7 maalmood kadib.",
    ar: "تم إرسال بريد الدعوة. تنتهي صلاحيته خلال 7 أيام.",
  },
  "Invitation created, but email delivery failed.": {
    so: "Casuumaadda waa la sameeyay, laakiin email-ka lama gaarsiin.",
    ar: "تم إنشاء الدعوة، لكن تعذّر إرسال البريد الإلكتروني.",
  },
  "Could not create invitation.": { so: "Casuumaad lama sameyn karo.", ar: "تعذّر إنشاء الدعوة." },
  "Invitation re-sent. It expires in 7 days.": {
    so: "Casuumaadda waa dib loo diray. Waxay dhacaysaa 7 maalmood kadib.",
    ar: "تمت إعادة إرسال الدعوة. تنتهي صلاحيتها خلال 7 أيام.",
  },
  "Invitation renewed, but email delivery failed.": {
    so: "Casuumaadda waa la cusboonaysiiyay, laakiin email-ka lama gaarsiin.",
    ar: "تم تجديد الدعوة، لكن تعذّر إرسال البريد الإلكتروني.",
  },
  "Could not re-send invitation.": {
    so: "Casuumaadda lama dib u diri karo.",
    ar: "تعذّرت إعادة إرسال الدعوة.",
  },
  "Cancel the invitation for {email}?": {
    so: "Ma joojinaysaa casuumaadda {email}?",
    ar: "هل تريد إلغاء الدعوة لـ {email}؟",
  },
  "Invitation cancelled.": { so: "Casuumaadda waa la joojiyay.", ar: "تم إلغاء الدعوة." },
  "Could not cancel invitation.": {
    so: "Casuumaadda lama joojin karo.",
    ar: "تعذّر إلغاء الدعوة.",
  },
  "School details": { so: "Faahfaahinta dugsiga", ar: "تفاصيل المدرسة" },
  "School name is required.": {
    so: "Magaca dugsiga ayaa loo baahan yahay.",
    ar: "اسم المدرسة مطلوب.",
  },
  "School details saved": {
    so: "Faahfaahinta dugsiga waa la kaydiyay",
    ar: "تم حفظ تفاصيل المدرسة",
  },
  Address: { so: "Cinwaanka", ar: "العنوان" },
  Phone: { so: "Telefoon", ar: "الهاتف" },
  Email: { so: "Email", ar: "البريد الإلكتروني" },
  "Save details": { so: "Kaydi faahfaahinta", ar: "حفظ التفاصيل" },
  Subjects: { so: "Maadooyinka", ar: "المواد" },
  "{name} already exists.": { so: "{name} horay ayuu u jiray.", ar: "{name} موجود بالفعل." },
  "{name} is still used by students, exams or attendance records, so it can't be deleted.": {
    so: "{name} waxaa wali isticmaala ardayda, imtixaannada ama diiwaannada xaadiriska, sidaas darteed lama tirtiri karo.",
    ar: "{name} ما زال مستخدماً من الطلاب أو الامتحانات أو سجلات الحضور، لذا لا يمكن حذفه.",
  },
  'Delete "{name}"?': { so: 'Ma tirtireysaa "{name}"?', ar: 'هل تريد حذف "{name}"؟' },
  "Nothing yet.": { so: "Wali waxba ma jiraan.", ar: "لا يوجد شيء بعد." },
  "New item name": { so: "Magaca cusub", ar: "اسم العنصر الجديد" },
  "Change password": { so: "Beddel password-ka", ar: "تغيير كلمة المرور" },
  "Current password": { so: "Password-ka hadda", ar: "كلمة المرور الحالية" },
  "New password": { so: "Password cusub", ar: "كلمة المرور الجديدة" },
  "Repeat new password": { so: "Ku celi password-ka cusub", ar: "كرر كلمة المرور الجديدة" },
  "At least 4 characters.": { so: "Ugu yaraan 4 xaraf.", ar: "4 أحرف على الأقل." },
  "New password must contain at least 4 characters.": {
    so: "Password-ka cusub waa inuu leeyahay ugu yaraan 4 xaraf.",
    ar: "يجب أن تتكون كلمة المرور الجديدة من 4 أحرف على الأقل.",
  },
  "The new passwords do not match.": {
    so: "Password-yada cusub isma lahan.",
    ar: "كلمتا المرور الجديدتان غير متطابقتين.",
  },
  "Password changed. Other devices have been signed out.": {
    so: "Password-ka waa la beddelay. Qalabka kale waa laga saaray.",
    ar: "تم تغيير كلمة المرور. تم تسجيل الخروج من الأجهزة الأخرى.",
  },
  "Could not change the password.": {
    so: "Password-ka lama beddeli karo.",
    ar: "تعذّر تغيير كلمة المرور.",
  },

  // ---- HR ----
  "Teachers and staff, with their roles and monthly salaries.": {
    so: "Macallimiinta iyo shaqaalaha, oo ay la socdaan doorarkooda iyo mushaarkooda bilaha ah.",
    ar: "المعلمون والموظفون، مع أدوارهم ورواتبهم الشهرية.",
  },
  "New staff member": { so: "Shaqaale cusub", ar: "موظف جديد" },
  "Enter a name and role.": { so: "Geli magac iyo door.", ar: "أدخل الاسم والدور." },
  "Enter a monthly salary of 0 or more.": {
    so: "Geli mushaar bilaha ah oo 0 ama ka badan.",
    ar: "أدخل راتباً شهرياً 0 أو أكثر.",
  },
  "Staff member added": { so: "Shaqaale waa la daray", ar: "تمت إضافة الموظف" },
  Role: { so: "Door", ar: "الدور" },
  "Monthly salary (USD)": { so: "Mushaarka bilaha ah (USD)", ar: "الراتب الشهري (دولار)" },
  "Start date": { so: "Taariikhda bilowga", ar: "تاريخ البدء" },
  "Add staff member": { so: "Ku dar shaqaale", ar: "إضافة موظف" },
  "monthly salaries {amount}": {
    so: "mushaarka bilaha ah {amount}",
    ar: "الرواتب الشهرية {amount}",
  },
  "No staff added yet.": { so: "Shaqaale wali lama darin.", ar: "لم تتم إضافة أي موظف بعد." },
  "No staff match your search.": {
    so: "Shaqaale ku habboon raadintaada lama helin.",
    ar: "لم يتم العثور على موظفين يطابقون بحثك.",
  },
  Name: { so: "Magaca", ar: "الاسم" },
  Salary: { so: "Mushaar", ar: "الراتب" },
  Started: { so: "Bilowday", ar: "بدأ" },
  "Edit staff member": { so: "Beddel shaqaalaha", ar: "تعديل الموظف" },
  "Edit {name}": { so: "Beddel {name}", ar: "تعديل {name}" },
  "Delete {name}": { so: "Tirtir {name}", ar: "حذف {name}" },
  "{name} has {count} salary record(s). Delete those first so the payroll history stays correct.": {
    so: "{name} wuxuu leeyahay {count} diiwaan mushaar ah. Marka hore tirtir kuwaas si taariikhda mushaarka ay u saxnaato.",
    ar: "لدى {name} {count} سجل راتب. احذفها أولاً حتى يبقى سجل الرواتب صحيحاً.",
  },
  "Remove {name}?": { so: "Ma saaraysaa {name}?", ar: "هل تريد إزالة {name}؟" },
  " Their {count} leave request(s) will be removed too.": {
    so: " Codsigooda fasaxa ee {count} sidoo kale waa la saari doonaa.",
    ar: " سيتم أيضاً إزالة طلبات الإجازة {count} الخاصة بهم.",
  },
  "Register teacher": { so: "Diiwaangeli macallin", ar: "تسجيل معلم" },
  "Enter the teacher's full name.": {
    so: "Geli magaca oo buuxa ee macallinka.",
    ar: "أدخل الاسم الكامل للمعلم.",
  },
  "Teacher registered": { so: "Macallin waa la diiwaangeliyay", ar: "تم تسجيل المعلم" },
  "Subjects taught": { so: "Maadooyinka uu dhigo", ar: "المواد التي يدرّسها" },
  "Hold Ctrl (Windows) or Command (Mac) to select more than one subject.": {
    so: "Riix Ctrl (Windows) ama Command (Mac) si aad u doorato in ka badan hal maaddo.",
    ar: "اضغط Ctrl (Windows) أو Command (Mac) لاختيار أكثر من مادة واحدة.",
  },
  "Classes assigned": { so: "Fasallada loo xilsaaray", ar: "الفصول المعينة" },
  "The teacher appears in the timetable picker and staff attendance.": {
    so: "Macallinku wuxuu ka muuqdaa jadwalka iyo xaadiriska shaqaalaha.",
    ar: "يظهر المعلم في منتقي الجدول وحضور الموظفين.",
  },
  Teachers: { so: "Macallimiinta", ar: "المعلمون" },
  "No teachers registered yet.": {
    so: "Macallin wali lama diiwaangeliyay.",
    ar: "لم يتم تسجيل أي معلم بعد.",
  },
  "Staff member updated": { so: "Shaqaale waa la cusboonaysiiyay", ar: "تم تحديث الموظف" },
  "Save changes": { so: "Kaydi isbeddellada", ar: "حفظ التغييرات" },
  "Record salary payment": { so: "Diiwaangeli lacag-bixinta mushaarka", ar: "تسجيل دفعة راتب" },
  "Add a staff member first.": { so: "Marka hore ku dar shaqaale.", ar: "أضف موظفاً أولاً." },
  "Staff member": { so: "Shaqaalaha", ar: "الموظف" },
  "Choose…": { so: "Dooro…", ar: "اختر…" },
  "Salary month": { so: "Bisha mushaarka", ar: "شهر الراتب" },
  "Amount (USD)": { so: "Lacagta (USD)", ar: "المبلغ (دولار)" },
  "Paid on": { so: "La bixiyay", ar: "تاريخ الدفع" },
  Note: { so: "Faallo", ar: "ملاحظة" },
  "Records only — this does not move any money. Salary payments also appear in Accounting.": {
    so: "Diiwaangelin kaliya — tani lacag ma dhaqaajiso. Lacag-bixinnada mushaarka waxay sidoo kale ka muuqdaan Xisaabaadka.",
    ar: "سجلات فقط — هذا لا يحرّك أي أموال. تظهر دفعات الرواتب أيضاً في المحاسبة.",
  },
  Payroll: { so: "Mushaarka", ar: "الرواتب" },
  "total paid {amount}": { so: "wadarta la bixiyay {amount}", ar: "إجمالي المدفوع {amount}" },
  "No salary payments recorded yet.": {
    so: "Lacag-bixin mushaar wali lama diiwaangelin.",
    ar: "لم يتم تسجيل أي دفعات رواتب بعد.",
  },
  Staff: { so: "Shaqaalaha", ar: "الموظف" },
  Month: { so: "Bisha", ar: "الشهر" },
  Amount: { so: "Lacagta", ar: "المبلغ" },
  "Choose a staff member.": { so: "Dooro shaqaale.", ar: "اختر موظفاً." },
  "Choose the salary month.": { so: "Dooro bisha mushaarka.", ar: "اختر شهر الراتب." },
  "Enter an amount greater than 0.": { so: "Geli lacag ka badan 0.", ar: "أدخل مبلغاً أكبر من 0." },
  "Enter the payment date.": { so: "Geli taariikhda lacag-bixinta.", ar: "أدخل تاريخ الدفع." },
  "{name} already has a salary payment recorded for {month}.": {
    so: "{name} horay ayuu u leeyahay lacag-bixin mushaar ah oo la diiwaangeliyay {month}.",
    ar: "لدى {name} بالفعل دفعة راتب مسجلة لشهر {month}.",
  },
  "Salary payment recorded": {
    so: "Lacag-bixinta mushaarka waa la diiwaangeliyay",
    ar: "تم تسجيل دفعة الراتب",
  },
  "Delete salary payment for {month}": {
    so: "Tirtir lacag-bixinta mushaarka ee {month}",
    ar: "حذف دفعة الراتب لشهر {month}",
  },
  "Delete this salary payment ({month})?": {
    so: "Ma tirtireysaa lacag-bixintan mushaarka ({month})?",
    ar: "هل تريد حذف دفعة الراتب هذه ({month})؟",
  },
  "New leave request": { so: "Codsi fasax cusub", ar: "طلب إجازة جديد" },
  "Leave requests": { so: "Codsiyada fasaxa", ar: "طلبات الإجازة" },
  "No leave requests yet.": { so: "Codsi fasax wali ma jiro.", ar: "لا توجد طلبات إجازة بعد." },
  Type: { so: "Nooca", ar: "النوع" },
  From: { so: "Laga bilaabo", ar: "من" },
  To: { so: "Ilaa", ar: "إلى" },
  "Add leave request": { so: "Ku dar codsi fasax", ar: "إضافة طلب إجازة" },
  "Choose the leave dates.": { so: "Dooro taariikhaha fasaxa.", ar: "اختر تواريخ الإجازة." },
  "End date cannot be before the start date.": {
    so: "Taariikhda dhammaadka kama horreyn karto taariikhda bilowga.",
    ar: "لا يمكن أن يكون تاريخ الانتهاء قبل تاريخ البدء.",
  },
  "Leave request added": { so: "Codsi fasax waa la daray", ar: "تمت إضافة طلب الإجازة" },
  Dates: { so: "Taariikhaha", ar: "التواريخ" },
  Status: { so: "Xaaladda", ar: "الحالة" },
  "Delete leave request": { so: "Tirtir codsiga fasaxa", ar: "حذف طلب الإجازة" },
  "Delete this leave request?": {
    so: "Ma tirtireysaa codsigan fasaxa?",
    ar: "هل تريد حذف طلب الإجازة هذا؟",
  },
  "Staff attendance": { so: "Xaadiriska shaqaalaha", ar: "حضور الموظفين" },
  Date: { so: "Taariikh", ar: "التاريخ" },
  "Save attendance": { so: "Kaydi xaadiriska", ar: "حفظ الحضور" },
  "Add staff members first.": { so: "Marka hore ku dar shaqaale.", ar: "أضف الموظفين أولاً." },
  "Add staff members before taking attendance.": {
    so: "Ku dar shaqaale ka hor inta aadan qaadin xaadiriska.",
    ar: "أضف الموظفين قبل تسجيل الحضور.",
  },
  Present: { so: "Xaadir", ar: "حاضر" },
  Absent: { so: "Maqan", ar: "غائب" },
  Late: { so: "Daahay", ar: "متأخر" },
  "Daily staff attendance is stored separately from student attendance.": {
    so: "Xaadiriska maalinlaha ah ee shaqaalaha wuxuu si gaar ah ugu kaydsan yahay xaadiriska ardayda.",
    ar: "يتم تخزين حضور الموظفين اليومي بشكل منفصل عن حضور الطلاب.",
  },
  "Staff attendance saved": {
    so: "Xaadiriska shaqaalaha waa la kaydiyay",
    ar: "تم حفظ حضور الموظفين",
  },
  Annual: { so: "Sannadlaha ah", ar: "سنوية" },
  Sick: { so: "Jirro", ar: "مرضية" },
  Emergency: { so: "Degdeg ah", ar: "طارئة" },
  Approved: { so: "Waa la oggolaaday", ar: "تمت الموافقة" },
  Rejected: { so: "Waa la diiday", ar: "مرفوضة" },

  // ---- attendance ----
  "Mark each student Present, Absent, Late or Excused.": {
    so: "Calaamee arday kasta Xaadir, Maqan, Daahay ama Cafis.",
    ar: "سجّل كل طالب حاضراً أو غائباً أو متأخراً أو معذوراً.",
  },
  "Take attendance": { so: "Qaado xaadiriska", ar: "تسجيل الحضور" },
  "Past records": { so: "Diiwaannadii hore", ar: "السجلات السابقة" },
  "Absent Today": { so: "Maqnaanta maanta", ar: "الغائبون اليوم" },
  "Late Today": { so: "Daahitaanka maanta", ar: "المتأخرون اليوم" },
  "Excused Today": { so: "Cafiska maanta", ar: "المعذورون اليوم" },
  "Attendance Rate": { so: "Heerka xaadiriska", ar: "معدل الحضور" },
  "Choose a class and date.": { so: "Dooro fasal iyo taariikh.", ar: "اختر فصلاً وتاريخاً." },
  "This class has no students.": { so: "Fasalkan arday ma leh.", ar: "لا يوجد طلاب في هذا الفصل." },
  "{count} student(s) not marked yet.": {
    so: "{count} arday wali lama calaamaynin.",
    ar: "{count} طالب لم يتم تسجيلهم بعد.",
  },
  "Add a valid reason for {name}'s excused absence.": {
    so: "Ku dar sabab sax ah cafiska {name}.",
    ar: "أضف سبباً صحيحاً لغياب {name} المعذور.",
  },
  "Attendance record updated": {
    so: "Diiwaanka xaadiriska waa la cusboonaysiiyay",
    ar: "تم تحديث سجل الحضور",
  },
  "Attendance saved": { so: "Xaadiriska waa la kaydiyay", ar: "تم حفظ الحضور" },
  "A record already exists for this class and date — saving will update it.": {
    so: "Diiwaan horay ayuu u jiray fasalkan iyo taariikhdan — kaydinta ayaa cusboonaysiin doonta.",
    ar: "يوجد سجل بالفعل لهذا الفصل وهذا التاريخ — سيؤدي الحفظ إلى تحديثه.",
  },
  "No students in this class.": {
    so: "Arday kuma jiraan fasalkan.",
    ar: "لا يوجد طلاب في هذا الفصل.",
  },
  "No classes yet. Add them in Settings.": {
    so: "Fasal wali ma jiro. Ku dar Dejinta.",
    ar: "لا توجد فصول بعد. أضفها من الإعدادات.",
  },
  "Marked {marked}/{total}": {
    so: "La calaameeyay {marked}/{total}",
    ar: "تم تسجيل {marked}/{total}",
  },
  "Mark all present": { so: "Dhammaan ka dhig xaadir", ar: "تسجيل الجميع حاضرين" },
  "Excused means an approved absence; it is excluded from the attendance-rate calculation and requires a reason.":
    {
      so: "Cafis waxaa loola jeedaa maqnaansho la oggolaaday; lagama tirinayo xisaabta heerka xaadiriska waxayna u baahan tahay sabab.",
      ar: "المعذور يعني غياباً معتمداً؛ يُستثنى من حساب معدل الحضور ويتطلب سبباً.",
    },
  "(approved absence with valid reason)": {
    so: "(maqnaansho la oggolaaday oo sabab sax ah leh)",
    ar: "(غياب معتمد بسبب صحيح)",
  },
  "Student Name": { so: "Magaca Ardayga", ar: "اسم الطالب" },
  "Student ID": { so: "Lambarka Ardayga", ar: "رقم الطالب" },
  Gender: { so: "Jinsiga", ar: "الجنس" },
  "Attendance status": { so: "Xaaladda xaadiriska", ar: "حالة الحضور" },
  "Attendance %": { so: "Xaadiris %", ar: "الحضور %" },
  "Not marked": { so: "Lama calaamaynin", ar: "لم يتم التسجيل" },
  Excused: { so: "Cafis", ar: "معذور" },
  "Required reason for {name}'s approved absence — e.g. medical appointment": {
    so: "Sababta loo baahan yahay ee cafiska {name} — tusaale: ballan caafimaad",
    ar: "السبب المطلوب لغياب {name} المعذور — مثال: موعد طبي",
  },
  "Required excused absence reason for {name}": {
    so: "Sababta cafiska ee loo baahan yahay ee {name}",
    ar: "سبب الغياب المعذور المطلوب لـ {name}",
  },
  "Update record": { so: "Cusboonaysii diiwaanka", ar: "تحديث السجل" },
  "Filter by class": { so: "Ku shaandhee fasal", ar: "تصفية حسب الفصل" },
  "All classes": { so: "Dhammaan fasallada", ar: "كل الفصول" },
  "Deleted class": { so: "Fasal la tirtiray", ar: "فصل محذوف" },
  "Present {present} · Absent {absent} · Late {late} · Excused {excused}": {
    so: "Xaadir {present} · Maqan {absent} · Daahay {late} · Cafis {excused}",
    ar: "حاضر {present} · غائب {absent} · متأخر {late} · معذور {excused}",
  },
  Hide: { so: "Qari", ar: "إخفاء" },
  View: { so: "Eeg", ar: "عرض" },
  "Delete record": { so: "Tirtir diiwaanka", ar: "حذف السجل" },
  "Delete this attendance record?": {
    so: "Ma tirtireysaa diiwaankan xaadiriska?",
    ar: "هل تريد حذف سجل الحضور هذا؟",
  },
  // ---- messages (bulk WhatsApp, §8) ----
  "About {date}": { so: "Ku saabsan {date}", ar: "حول {date}" },
  "Absent message": { so: "Fariinta maqnaanta", ar: "رسالة الغياب" },
  "Absent report": { so: "Warbixinta maqnaanta", ar: "تقرير الغياب" },
  "All messages": { so: "Dhammaan fariimaha", ar: "كل الرسائل" },
  "Choose a student.": { so: "Dooro arday.", ar: "اختر طالباً." },
  "Choose a template…": { so: "Dooro template…", ar: "اختر قالباً…" },
  "Default sender": { so: "Dirista caadiga ah", ar: "المرسل الافتراضي" },
  "Discard the changes that could not be saved?": {
    so: "Ma iska tuurtaa isbeddeladii aan la kaydin karin?",
    ar: "هل تريد تجاهل التغييرات التي تعذّر حفظها؟",
  },
  Done: { so: "Waa la dhammeeyay", ar: "تم" },
  "Edit message": { so: "Beddel fariinta", ar: "تعديل الرسالة" },
  "Enter a template name and text.": {
    so: "Geli magaca template-ka iyo qoraalka.",
    ar: "أدخل اسم القالب والنص.",
  },
  Exam: { so: "Imtixaan", ar: "امتحان" },
  "Exam message": { so: "Fariinta imtixaanka", ar: "رسالة الامتحان" },
  Filter: { so: "Shaandhee", ar: "تصفية" },
  "Guardians with an outstanding balance for {month}.": {
    so: "Waalidiinta leh lacag la sugayo ee {month}.",
    ar: "أولياء الأمور الذين لديهم رصيد مستحق عن {month}.",
  },
  "Invoice message": { so: "Fariinta qaansheegta", ar: "رسالة الفاتورة" },
  "Invoice reminders": { so: "Xusuusinta qaansheegta", ar: "تذكيرات الفواتير" },
  "Mark as sent": { so: "U calaamee in la diray", ar: "وضع علامة كمُرسلة" },
  Message: { so: "Fariin", ar: "رسالة" },
  "Message log": { so: "Diiwaanka fariimaha", ar: "سجل الرسائل" },
  "No absent students on this date.": {
    so: "Arday maqan ma jiro taariikhdan.",
    ar: "لا يوجد طلاب غائبون في هذا التاريخ.",
  },
  "No attendance marked for this date yet.": {
    so: "Xaadiris wali lama calaamaynin taariikhdan.",
    ar: "لم يتم تسجيل الحضور لهذا التاريخ بعد.",
  },
  "No exams yet.": { so: "Imtixaan wali ma jiro.", ar: "لا توجد امتحانات بعد." },
  "No marks recorded for this exam yet.": {
    so: "Calaamado wali lama diiwaangelin imtixaankan.",
    ar: "لم يتم تسجيل أي درجات لهذا الامتحان بعد.",
  },
  "No messages yet.": { so: "Fariin wali ma jirto.", ar: "لا توجد رسائل بعد." },
  "No outstanding balances.": { so: "Lacag la sugayo ma jirto.", ar: "لا توجد أرصدة مستحقة." },
  "No phone number for this guardian.": {
    so: "Waalidkan telefoon ma leh.",
    ar: "لا يوجد رقم هاتف لولي الأمر هذا.",
  },
  "No templates yet.": { so: "Template wali ma jiro.", ar: "لا توجد قوالب بعد." },
  "Open SMS app": { so: "Fur app-ka SMS", ar: "فتح تطبيق الرسائل النصية" },
  "Open WhatsApp": { so: "Fur WhatsApp", ar: "فتح واتساب" },
  "Open again": { so: "Fur mar kale", ar: "فتح مرة أخرى" },
  "Open in WhatsApp": { so: "Ku fur WhatsApp", ar: "فتح في واتساب" },
  "Open next": { so: "Fur kan xiga", ar: "فتح التالي" },
  "Open the phone or computer's SMS app with the selected guardian and message prefilled. Your device or mobile operator handles delivery; MaamulTech does not claim that an SMS was sent until you send it from that app.":
    {
      so: "Fur app-ka SMS ee telefoonka ama kombiyuutarka adigoo waalidka la doortay iyo fariinta oo diyaar ah. Qalabkaaga ama shirkadda telefoonka ayaa bixisa; MaamulTech ma sheeganayso in SMS la diray ilaa aad ka dirto app-kaas.",
      ar: "افتح تطبيق الرسائل النصية في الهاتف أو الكمبيوتر مع ولي الأمر المحدد والرسالة جاهزة. يتولى جهازك أو مشغّل الهاتف التسليم؛ ولا تدّعي MaamulTech أن رسالة نصية أُرسلت حتى ترسلها من ذلك التطبيق.",
    },
  "Opened — waiting for confirmation": {
    so: "Waa la furay — sug xaqiijin",
    ar: "تم الفتح — بانتظار التأكيد",
  },
  "Reset to default": { so: "Ku celi asalka", ar: "إعادة إلى الافتراضي" },
  "Save as note only": { so: "Kaydi note ahaan kaliya", ar: "حفظ كملاحظة فقط" },
  "Save template": { so: "Kaydi template", ar: "حفظ القالب" },
  "Save templates": { so: "Kaydi template-yada", ar: "حفظ القوالب" },
  "Saved to message log": {
    so: "Waa la kaydiyay diiwaanka fariimaha",
    ar: "تم الحفظ في سجل الرسائل",
  },
  "Send SMS from this device": { so: "Ka dir SMS qalabkan", ar: "إرسال رسالة نصية من هذا الجهاز" },
  Sent: { so: "Waa la diray", ar: "تم الإرسال" },
  Settings: { so: "Dejinta", ar: "الإعدادات" },
  "Single message": { so: "Fariin kaliya", ar: "رسالة فردية" },
  "Student (message goes to the guardian)": {
    so: "Ardayga (fariintu waxay u socotaa waalidka)",
    ar: "الطالب (تصل الرسالة إلى ولي الأمر)",
  },
  "Template name": { so: "Magaca template-ka", ar: "اسم القالب" },
  "Template saved": { so: "Template waa la kaydiyay", ar: "تم حفظ القالب" },
  "Template text": { so: "Qoraalka template-ka", ar: "نص القالب" },
  Templates: { so: "Template-yada", ar: "القوالب" },
  "Templates saved": { so: "Template-yada waa la kaydiyay", ar: "تم حفظ القوالب" },
  "The app does not send SMS by itself. “Open in WhatsApp” opens WhatsApp on this phone with the message ready — you press send.":
    {
      so: "App-ku SMS kaligiis ma diro. “Ku fur WhatsApp” wuxuu furayaa WhatsApp-ka telefoonkan iyadoo fariintu diyaar tahay — adiga ayaa riixaya dir.",
      ar: "التطبيق لا يرسل الرسائل القصيرة بنفسه. «فتح في واتساب» يفتح واتساب على هذا الهاتف والرسالة جاهزة — وأنت تضغط إرسال.",
    },
  "This name signs the bulk messages ({sender}). Leave empty to use the school name.": {
    so: "Magacan ayaa saxiixaya fariimaha badan ({sender}). Ka tag madhan si loo isticmaalo magaca dugsiga.",
    ar: "هذا الاسم يوقّع الرسائل الجماعية ({sender}). اتركه فارغاً لاستخدام اسم المدرسة.",
  },
  "To:": { so: "Ku socota:", ar: "إلى:" },
  "Use a template": { so: "Isticmaal template", ar: "استخدام قالب" },
  "Write a message first.": { so: "Marka hore qor fariin.", ar: "اكتب رسالة أولاً." },
  "Write a message to a parent and send it yourself through WhatsApp.": {
    so: "Qor fariin waalidka una dir adiga oo isticmaalaya WhatsApp.",
    ar: "اكتب رسالة إلى ولي الأمر وأرسلها بنفسك عبر واتساب.",
  },
  "Write message": { so: "Qor fariin", ar: "كتابة رسالة" },
  "You can use these placeholders:": {
    so: "Waxaad isticmaali kartaa calaamadahan:",
    ar: "يمكنك استخدام هذه العناصر النائبة:",
  },
  "You can use {guardian}, {student}, {balance} and {school} in the text.": {
    so: "Waxaad isticmaali kartaa {guardian}, {student}, {balance} iyo {school} qoraalka.",
    ar: "يمكنك استخدام {guardian} و{student} و{balance} و{school} في النص.",
  },
  "no guardian": { so: "waalid ma leh", ar: "لا يوجد ولي أمر" },
  "no phone": { so: "telefoon ma leh", ar: "لا يوجد هاتف" },
  "A record already exists for this exam and date — saving will update it.": {
    so: "Waxaa horay u jiray diiwaan loogu talagalay imtixaanka iyo taariikhdaas — kaydin ayaa cusboonaysiin doonta.",
    ar: "يوجد سجل لهذا الامتحان وهذا التاريخ — الحفظ سيحدّثه.",
  },
  "Add a follow-up note…": { so: "Ku dar qoraal dabagal…", ar: "أضف ملاحظة متابعة…" },
  "Add an exam first.": { so: "Marka hore ku dar imtixaan.", ar: "أضف امتحانًا أولًا." },
  "Add case": { so: "Ku dar kiis", ar: "أضف حالة" },
  "Add note": { so: "Ku dar qoraal", ar: "أضف ملاحظة" },
  "Arrival time for {name}": { so: "Waqtiga imaanshaha {name}", ar: "وقت وصول {name}" },
  "Arrived at": { so: "Wuu yimid", ar: "وصل في" },
  "Attendance alerts": { so: "Digniino xaadiris", ar: "تنبيهات الحضور" },
  "Attendance settings": { so: "Dejinta xaadiriska", ar: "إعدادات الحضور" },
  "Attendance settings saved": {
    so: "Dejinta xaadiriska waa la kaydiyay",
    ar: "تم حفظ إعدادات الحضور",
  },
  "Attendance edit window (minutes)": {
    so: "Wakhtiga wax ka beddelka xaadiriska (daqiiqo)",
    ar: "نافذة تعديل الحضور (بالدقائق)",
  },
  "After a teacher submits attendance, they can still edit it for this long. After that it locks until the admin re-opens it.":
    {
      so: "Ka dib marka macalinku xaadiriska gudbiyo, wuu sii beddeli karaa muddadan. Ka dib way xirmaysaa ilaa maamuluhu mar kale furo.",
      ar: "بعد أن يرسل المعلم الحضور، يمكنه تعديله خلال هذه المدة. بعدها يُقفل حتى يعيد المدير فتحه.",
    },
  "Edit window must be between 1 and 480 minutes.": {
    so: "Wakhtiga wax ka beddelku waa inuu u dhexeeyaa 1 iyo 480 daqiiqo.",
    ar: "يجب أن تكون نافذة التعديل بين 1 و480 دقيقة.",
  },
  Custom: { so: "Gaar ah", ar: "مخصص" },
  Users: { so: "Isticmaalayaasha", ar: "المستخدمون" },
  total: { so: "wadar", ar: "الإجمالي" },
  "Attendance taken during an exam — separate from daily attendance, so it never changes the daily rate.":
    {
      so: "Xaadiriska imtixaanka — wuu ka duwan yahay xaadiriska maalinlaha ah, mana beddeli doono boqolleyda maalinlaha ah.",
      ar: "حضور يُسجَّل أثناء الامتحان — منفصل عن الحضور اليومي، ولن يغيّر معدل الحضور اليومي.",
    },
  CSV: { so: "CSV", ar: "CSV" },
  "Case added": { so: "Kiis waa la ku daray", ar: "تمت إضافة الحالة" },
  "Case records": { so: "Diiwaannada kiisaska", ar: "سجلات الحالات" },
  Cases: { so: "Kiisaska", ar: "الحالات" },
  "Enter a title for the case.": { so: "Geli ciwaan kiiska.", ar: "أدخل عنوانًا للحالة." },
  "Exam attendance": { so: "Xaadiriska imtixaanka", ar: "حضور الامتحان" },
  "Exam attendance saved": {
    so: "Xaadiriska imtixaanka waa la kaydiyay",
    ar: "تم حفظ حضور الامتحان",
  },
  "Exam attendance updated": {
    so: "Xaadiriska imtixaanka waa la cusboonaysiiyay",
    ar: "تم تحديث حضور الامتحان",
  },
  Excel: { so: "Excel", ar: "Excel" },
  "First note": { so: "Qoraalka koowaad", ar: "الملاحظة الأولى" },
  "Keep at least one attendance status enabled.": {
    so: "Ugu yaraan hal xaalad xaadiris ha ahaato mid shidan.",
    ar: "أبقِ حالة حضور واحدة على الأقل مفعّلة.",
  },
  Kind: { so: "Nooc", ar: "النوع" },
  "Late ({minutes} min after the bell)": {
    so: "Daahsan ({minutes} daqiiqo ka dib gambada)",
    ar: "متأخر ({minutes} دقيقة بعد الجرس)",
  },
  "Late = arriving more than this many minutes after the 07:30 bell. The enabled statuses are the ones shown when marking attendance.":
    {
      so: "Daahsan = imaansho ka badan intaas daqiiqo ka dib gambada 07:30. Xaaladaha shidan ayaa ah kuwa la muujiyo marka xaadiriska la qoro.",
      ar: "متأخر = الوصول بعد هذا العدد من الدقائق من جرس 07:30. الحالات المفعّلة هي التي تظهر عند تسجيل الحضور.",
    },
  "Late = arriving more than {minutes} minutes after the 07:30 bell.": {
    so: "Daahsan = imaansho ka badan {minutes} daqiiqo ka dib gambada 07:30.",
    ar: "متأخر = الوصول بعد أكثر من {minutes} دقيقة من جرس 07:30.",
  },
  "Late threshold (minutes after 07:30)": {
    so: "Xadka daahashada (daqiiqo ka dib 07:30)",
    ar: "حد التأخر (دقائق بعد 07:30)",
  },
  "Late threshold must be 0 or more.": {
    so: "Xadka daahashada waa inuu ahaadaa 0 ama ka badan.",
    ar: "يجب أن يكون حد التأخر 0 أو أكثر.",
  },
  "Mark every student first.": {
    so: "Marka hore calaamadee arday walba.",
    ar: "حدّد كل طالب أولًا.",
  },
  "New case": { so: "Kiis cusub", ar: "حالة جديدة" },
  "No attendance concerns right now.": {
    so: "Hadda wax dhibaato xaadiris ah ma jiraan.",
    ar: "لا توجد مخاوف حضور حاليًا.",
  },
  "No case records yet.": { so: "Weli ma jirto diiwaan kiis.", ar: "لا توجد سجلات حالات بعد." },
  "No exams yet. Add one in Exams first.": {
    so: "Weli imtixaan ma jiro. Marka hore ku dar mid Imtixaanno.",
    ar: "لا توجد امتحانات بعد. أضف واحدًا في الامتحانات أولًا.",
  },
  "On time": { so: "Waqtigii", ar: "في الوقت" },
  Open: { so: "Furan", ar: "مفتوح" },
  "Open attendance": { so: "Fur xaadiriska", ar: "افتح الحضور" },
  "Open cases": { so: "Kiisaska furan", ar: "الحالات المفتوحة" },
  PDF: { so: "PDF", ar: "PDF" },
  Print: { so: "Daabac", ar: "اطبع" },
  Reopen: { so: "Dib u fur", ar: "إعادة فتح" },
  Resolve: { so: "Xallin", ar: "حلّ" },
  Resolved: { so: "La xalliyay", ar: "تم حلها" },
  "Save exam attendance": { so: "Kaydi xaadiriska imtixaanka", ar: "احفظ حضور الامتحان" },
  "Save settings": { so: "Kaydi dejinta", ar: "احفظ الإعدادات" },
  "Statuses shown when marking": {
    so: "Xaaladaha la muujiyo marka la calaamadeeyo",
    ar: "الحالات المعروضة عند التسجيل",
  },
  Title: { so: "Ciwaan", ar: "العنوان" },
  "What happened, and what was agreed?": {
    so: "Maxaa dhacay, maxaase la isku afgartay?",
    ar: "ماذا حدث، وما الذي تم الاتفاق عليه؟",
  },
  "e.g. Absent 3 days without a reason": {
    so: "tusaale: Maqan 3 maalmood iyadoo aan sabab lahayn",
    ar: "مثال: غائب 3 أيام بدون عذر",
  },
  "A student whose attendance falls below this % automatically gets a warning, shown on their profile and on the dashboard.":
    {
      so: "Arday xaadiriskiisu ka hooseeyo boqolleydaas si otomaatig ah ayuu digniin u helayaa, oo ka muuqanaysa profile-kiisa iyo Dashboard-ka.",
      ar: "الطالب الذي ينخفض حضوره عن هذه النسبة يحصل تلقائيًا على تحذير يظهر في ملفه ولوحة التحكم.",
    },
  "Add contract": { so: "Ku dar heshiis", ar: "أضف عقدًا" },
  "Attendance warning": { so: "Digniin xaadiris", ar: "تحذير حضور" },
  "Choose a staff member…": { so: "Dooro shaqaale…", ar: "اختر موظفًا…" },
  "Contract added": { so: "Heshiis waa la ku daray", ar: "تمت إضافة العقد" },
  "Contract deleted": { so: "Heshiis waa la tirtiray", ar: "تم حذف العقد" },
  "Contract type": { so: "Nooca heshiiska", ar: "نوع العقد" },
  "Contract updated": { so: "Heshiis waa la cusboonaysiiyay", ar: "تم تحديث العقد" },
  Contracts: { so: "Heshiisyada", ar: "العقود" },
  "Delete the contract for {name}?": {
    so: "Ma tirtirtaa heshiiska {name}?",
    ar: "هل تحذف عقد {name}؟",
  },
  "Edit contract": { so: "Wax ka beddel heshiiska", ar: "تعديل العقد" },
  "Enter a salary greater than 0.": {
    so: "Geli mushahar ka badan 0.",
    ar: "أدخل راتبًا أكبر من 0.",
  },
  "Enter the contract start date.": {
    so: "Geli taariikhda bilowga heshiiska.",
    ar: "أدخل تاريخ بدء العقد.",
  },
  "Low-attendance warning below (%)": {
    so: "Digniinta xaadiris hoose ka hooseysa (%)",
    ar: "تحذير الحضور المنخفض أقل من (٪)",
  },
  "New contract": { so: "Heshiis cusub", ar: "عقد جديد" },
  "No contracts yet.": { so: "Weli heshiis ma jiro.", ar: "لا توجد عقود بعد." },
  Notes: { so: "Qoraallo", ar: "ملاحظات" },
  "Open-ended": { so: "Furan", ar: "مفتوح" },
  "Unknown staff": { so: "Shaqaale aan la aqoon", ar: "موظف غير معروف" },
  Warning: { so: "Digniin", ar: "تحذير" },
  "Warning threshold must be between 0 and 100.": {
    so: "Xadka digniinta waa inuu u dhexeeyaa 0 iyo 100.",
    ar: "يجب أن يكون حد التحذير بين 0 و 100.",
  },
  "e.g. Renewal terms, probation period": {
    so: "tusaale: Shuruudaha cusboonaysiinta, muddada tijaabada",
    ar: "مثال: شروط التجديد، فترة التجربة",
  },
  "{name} already has an active contract.": {
    so: "{name} horay ayuu u leeyahay heshiis shaqeynaya.",
    ar: "{name} لديه عقد نشط بالفعل.",
  },
  "Removed student": { so: "Arday la saaray", ar: "طالب محذوف" },
  "{sent} sent · {opened} opened · {left} left": {
    so: "{sent} la diray · {opened} la furay · {left} hadhay",
    ar: "{sent} أُرسلت · {opened} فُتحت · {left} متبقية",
  },

  // ---- sponsor finances (§9) ----
  "Advance money from a sponsor. When an invoice is paid by this sponsor, the amount is drawn from the deposit first.":
    {
      so: "Lacag horudhac ah oo sponsor bixiyo. Marka qaansheeg lagu bixiyo sponsor-kan, lacagta waxaa marka hore laga jarayaa deebaajiga.",
      ar: "مال مقدم من الكفيل. عند دفع فاتورة بواسطة هذا الكفيل، يُخصم المبلغ من الوديعة أولاً.",
    },
  "All sponsored": { so: "Dhammaan la kafaalo qaaday", ar: "كل المكفولين" },
  "All students": { so: "Dhammaan ardayda", ar: "كل الطلاب" },
  "Amount per student (USD)": { so: "Lacagta arday kasta (USD)", ar: "المبلغ لكل طالب (دولار)" },
  Balance: { so: "Haraaga", ar: "الرصيد" },
  Boarding: { so: "Boarding", ar: "الإقامة الداخلية" },
  Charity: { so: "Sadaqo", ar: "جمعية خيرية" },
  "Charity sponsored": { so: "Sadaqo lagu kafaalo qaaday", ar: "مكفول من جمعية خيرية" },
  "Choose a sponsor.": { so: "Dooro sponsor.", ar: "اختر كفيلاً." },
  "Choose a sponsor…": { so: "Dooro sponsor…", ar: "اختر كفيلاً…" },
  "Choose at least one student.": {
    so: "Dooro ugu yaraan hal arday.",
    ar: "اختر طالباً واحداً على الأقل.",
  },
  "Credit left": { so: "Credit hadhay", ar: "الرصيد المتبقي" },
  "Delete promise": { so: "Tirtir ballanqaadka", ar: "حذف الوعد" },
  "Deposit credit left": { so: "Credit-ka deebaajiga ee hadhay", ar: "رصيد الوديعة المتبقي" },
  "Deposit left": { so: "Deebaaji hadhay", ar: "الوديعة المتبقية" },
  "Deposit saved": { so: "Deebaajiga waa la kaydiyay", ar: "تم حفظ الوديعة" },
  Deposited: { so: "La deebaajiyay", ar: "المودَع" },
  "Employee sponsored": { so: "Shaqaale la kafaalo qaaday", ar: "مكفول كابن موظف" },
  "End date": { so: "Taariikhda dhamaadka", ar: "تاريخ الانتهاء" },
  "Enter a valid start and end date.": {
    so: "Geli taariikh bilow iyo dhamaad sax ah.",
    ar: "أدخل تاريخ بداية ونهاية صحيحين.",
  },
  "Enter an amount between $0.01 and {max}.": {
    so: "Geli lacag u dhaxaysa $0.01 iyo {max}.",
    ar: "أدخل مبلغاً بين 0.01 دولار و{max}.",
  },
  "Enter an amount greater than zero.": {
    so: "Geli lacag ka badan eber.",
    ar: "أدخل مبلغاً أكبر من صفر.",
  },
  "Filter by sponsorship": { so: "Ku shaandhee kafaalasho", ar: "تصفية حسب الكفالة" },
  "From deposit": { so: "Laga jaray deebaajiga", ar: "من الوديعة" },
  Full: { so: "Dhammaan", ar: "كامل" },
  "General payment": { so: "Lacag guud", ar: "دفعة عامة" },
  "Hold Ctrl (or Cmd) to choose several.": {
    so: "Hayso Ctrl (ama Cmd) si aad u doorato dhowr.",
    ar: "اضغط Ctrl (أو Cmd) لاختيار عدة عناصر.",
  },
  "Invoice not found.": { so: "Qaansheeg lama helin.", ar: "الفاتورة غير موجودة." },
  "Mark this invoice paid by a sponsor. The amount is drawn from the sponsor's deposit first; the rest is a direct payment.":
    {
      so: "U calaamee qaansheegtan in sponsor bixiyay. Lacagta waxaa marka hore laga jarayaa deebaajiga sponsor-ka; inta hadhay waa lacag toos ah.",
      ar: "حدّد هذه الفاتورة على أنها مدفوعة من كفيل. يُخصم المبلغ من وديعة الكفيل أولاً؛ والباقي دفعة مباشرة.",
    },
  Method: { so: "Habka", ar: "الطريقة" },
  "New promise": { so: "Ballanqaad cusub", ar: "وعد جديد" },
  "No sponsor owes money right now.": {
    so: "Sponsor lacag ku leh hadda ma jiro.",
    ar: "لا يوجد كفيل مدين الآن.",
  },
  "No sponsors yet.": { so: "Sponsor wali ma jiro.", ar: "لا يوجد كفلاء بعد." },
  "No students in this view yet.": {
    so: "Arday ku jira aragtidhan wali ma jiro.",
    ar: "لا يوجد طلاب في هذا العرض بعد.",
  },
  "Open Sponsor Balances": { so: "Haraaga Fur ah ee Sponsors-ka", ar: "أرصدة الكفلاء المفتوحة" },
  "Optional — leave empty for a general payment.": {
    so: "Ikhtiyaari — ka tag madhan haddii ay tahay lacag guud.",
    ar: "اختياري — اتركه فارغاً لدفعة عامة.",
  },
  Outstanding: { so: "Lacag la sugayo", ar: "المستحق" },
  Paid: { so: "La bixiyay", ar: "مدفوع" },
  "Paid (total)": { so: "La bixiyay (wadar)", ar: "المدفوع (الإجمالي)" },
  "Paid for student": { so: "Loo bixiyay ardayga", ar: "المدفوع عن الطالب" },
  "Pay by sponsor": { so: "Ku bixi sponsor", ar: "الدفع بواسطة كفيل" },
  "Payment date": { so: "Taariikhda lacag-bixinta", ar: "تاريخ الدفع" },
  "Payment date is required.": {
    so: "Taariikhda lacag-bixinta waa loo baahan yahay.",
    ar: "تاريخ الدفع مطلوب.",
  },
  Period: { so: "Muddada", ar: "الفترة" },
  Promise: { so: "Ballanqaad", ar: "وعد" },
  "Promise saved": { so: "Ballanqaadka waa la kaydiyay", ar: "تم حفظ الوعد" },
  Promised: { so: "La ballanqaaday", ar: "الموعود به" },
  "Promised (per period)": { so: "La ballanqaaday (muddo kasta)", ar: "الموعود به (لكل فترة)" },
  "Record a deposit": { so: "Diiwaangeli deebaaji", ar: "تسجيل وديعة" },
  "Record a sponsor payment": { so: "Diiwaangeli lacag sponsor", ar: "تسجيل دفعة كفيل" },
  "Record sponsor payment": { so: "Diiwaangeli lacagta sponsor-ka", ar: "تسجيل دفعة الكفيل" },
  "Save deposit": { so: "Kaydi deebaajiga", ar: "حفظ الوديعة" },
  "Save payment": { so: "Kaydi lacag-bixinta", ar: "حفظ الدفعة" },
  "Save promise": { so: "Kaydi ballanqaadka", ar: "حفظ الوعد" },
  Sponsor: { so: "Sponsor", ar: "الكفيل" },
  "Sponsor Balances": { so: "Haraaga Sponsors-ka", ar: "أرصدة الكفلاء" },
  "Sponsor payment saved": { so: "Lacagta sponsor-ka waa la kaydiyay", ar: "تم حفظ دفعة الكفيل" },
  "Sponsored students": { so: "Ardayda la kafaalo qaaday", ar: "الطلاب المكفولون" },
  Students: { so: "Ardayda", ar: "الطلاب" },
  "paid by sponsor": { so: "waxaa bixiyay sponsor", ar: "دفعها الكفيل" },
  students: { so: "arday", ar: "طالب" },
  "{amount} drawn from the deposit.": {
    so: "{amount} waxaa laga jaray deebaajiga.",
    ar: "تم خصم {amount} من الوديعة.",
  },
  "{amount} paid directly.": {
    so: "{amount} waxaa si toos ah loo bixiyay.",
    ar: "تم دفع {amount} مباشرة.",
  },

  // ---- bulk registration + promotion (§10) ----
  "Bulk import": { so: "Soo dejin badan", ar: "استيراد جماعي" },
  "Bulk import students": { so: "Soo dejin arday badan", ar: "استيراد جماعي للطلاب" },
  "Choose a CSV file": { so: "Dooro fayl CSV ah", ar: "اختر ملف CSV" },
  "Choose the class to promote and the target class.": {
    so: "Dooro fasalka la kor qaadayo iyo fasalka loo wareejinayo.",
    ar: "اختر الصف المراد ترقيته والصف المستهدف.",
  },
  "Columns:": { so: "Tiirarka:", ar: "الأعمدة:" },
  "Confirm promotion": { so: "Xaqiiji kor u qaadidda", ar: "تأكيد الترقية" },
  "Download CSV template": { so: "Soo degso template-ka CSV", ar: "تنزيل قالب CSV" },
  "Enter the new academic year.": {
    so: "Geli sanad-dugsiyeedka cusub.",
    ar: "أدخل العام الدراسي الجديد.",
  },
  "From class": { so: "Fasalka laga qaadayo", ar: "من الصف" },
  History: { so: "Taariikhda", ar: "السجل" },
  "Import {count} students": { so: "Soo deji {count} arday", ar: "استيراد {count} طلاب" },
  "Move a whole class to the next class and academic year. Students marked repeat stay in the same class. Every promoted student gets a history entry.":
    {
      so: "U wareeji fasal dhan fasalka xiga iyo sanad-dugsiyeedka xiga. Ardayda loo calaameeyay repeat waxay ku haraan isla fasalka. Arday kasta oo la kor qaaday wuxuu helayaa taariikh (history) cusub.",
      ar: "انقل صفاً كاملاً إلى الصف التالي والعام الدراسي التالي. الطلاب المحددون كراسبين يبقون في نفس الصف. ويحصل كل طالب مُرقّى على قيد في سجله.",
    },
  "New academic year": { so: "Sanad-dugsiyeed cusub", ar: "العام الدراسي الجديد" },
  "Promote class": { so: "Kor u qaad fasal", ar: "ترقية الصف" },
  Repeat: { so: "Ku celin", ar: "إعادة" },
  Row: { so: "Safka", ar: "الصف" },
  "The target class must be different from the current class.": {
    so: "Fasalka loo wareejinayo waa inuu ka duwan yahay fasalka hadda.",
    ar: "يجب أن يكون الصف المستهدف مختلفاً عن الصف الحالي.",
  },
  "The template includes 2 example students — replace them with your own.": {
    so: "Template-ka waxaa ku jira 2 arday oo tusaale ah — ku beddel kuwaaga.",
    ar: "يحتوي القالب على طالبين كمثال — استبدلهما بطلابك.",
  },
  "To class": { so: "Fasalka loo wareejinayo", ar: "إلى الصف" },
  "Upload a CSV file with one student per row. Every row is checked first — rows with errors are shown below and skipped, valid rows are imported at once.":
    {
      so: "Soo rar fayl CSV ah oo arday kasta safkiisa ku jiro. Saf kasta waa la hubinayaa marka hore — safafka khaladka leh waa la muujinayaa oo waa laga boodayaa, kuwa saxda ahna hal mar waa la soo dejinayaa.",
      ar: "ارفع ملف CSV يحتوي على طالب في كل صف. يتم التحقق من كل صف أولاً — تُعرض الصفوف التي بها أخطاء وتُتخطى، وتُستورد الصفوف الصحيحة دفعة واحدة.",
    },
  Valid: { so: "Sax ah", ar: "صحيح" },
  promoted: { so: "la kor qaaday", ar: "مُرقّى" },
  repeat: { so: "ku celin", ar: "راسب" },
  "{count} rows skipped because of errors.": {
    so: "{count} saf ayaa laga booday khalad awgeed.",
    ar: "تم تخطي {count} صفوف بسبب أخطاء.",
  },
  "{count} students imported.": {
    so: "{count} arday waa la soo dejiyay.",
    ar: "تم استيراد {count} طلاب.",
  },
  "{moved} students promoted, {repeated} repeat.": {
    so: "{moved} arday waa la kor qaaday, {repeated} waa ku celiyeen.",
    ar: "تمت ترقية {moved} طلاب، و{repeated} راسبون.",
  },
  "{valid} valid · {invalid} with errors": {
    so: "{valid} sax ah · {invalid} khalad leh",
    ar: "{valid} صحيح · {invalid} به أخطاء",
  },

  // ---- buses (§11) ----
  "Add bus": { so: "Ku dar bas", ar: "إضافة حافلة" },
  Bus: { so: "Bas", ar: "حافلة" },
  "Bus added": { so: "Baska waa la ku daray", ar: "تمت إضافة الحافلة" },
  "Bus deleted": { so: "Baska waa la tirtiray", ar: "تم حذف الحافلة" },
  "Bus name": { so: "Magaca baska", ar: "اسم الحافلة" },
  "Bus name is required.": { so: "Magaca baska waa loo baahan yahay.", ar: "اسم الحافلة مطلوب." },
  "Bus number": { so: "Lambarka baska", ar: "رقم الحافلة" },
  "Bus updated": { so: "Baska waa la cusbooneysiiyay", ar: "تم تحديث الحافلة" },
  Buses: { so: "Basaska", ar: "الحافلات" },
  Capacity: { so: "Awoodda", ar: "السعة" },
  "Capacity must be more than 0.": {
    so: "Awooddu waa inay ka badan tahay 0.",
    ar: "يجب أن تكون السعة أكبر من 0.",
  },
  "Delete this bus?": { so: "Baskan ma tirtirtaa?", ar: "هل تريد حذف هذه الحافلة؟" },
  Driver: { so: "Darawalka", ar: "السائق" },
  "Driver name": { so: "Magaca darawalka", ar: "اسم السائق" },
  "Driver phone": { so: "Telefoonka darawalka", ar: "هاتف السائق" },
  "Edit bus": { so: "Wax ka beddel baska", ar: "تعديل الحافلة" },
  Fullness: { so: "Buuxnaanta", ar: "الامتلاء" },
  "Monthly fee": { so: "Lacagta bilaha ah", ar: "الرسوم الشهرية" },
  "Monthly fee (USD)": { so: "Lacagta bilaha ah (USD)", ar: "الرسوم الشهرية (دولار)" },
  "Monthly fee must be 0 or more.": {
    so: "Lacagta bilaha ah waa inay tahay 0 ama ka badan.",
    ar: "يجب أن تكون الرسوم الشهرية 0 أو أكثر.",
  },
  "No buses yet. Add the first bus.": {
    so: "Bas wali ma jiro. Ku dar baska ugu horreeya.",
    ar: "لا توجد حافلات بعد. أضف أول حافلة.",
  },
  "No buses match your search.": {
    so: "Bas ku habboon raadintaada lama helin.",
    ar: "لم يتم العثور على حافلات تطابق بحثك.",
  },
  "Over capacity": { so: "Wuu ka buuxsamay", ar: "فوق السعة" },
  "Over capacity by {count}.": {
    so: "Wuxuu ka buuxsamay {count}.",
    ar: "تجاوز السعة بمقدار {count}.",
  },
  Route: { so: "Jidka", ar: "المسار" },
  "Save assignments": { so: "Kaydi meelaynta", ar: "حفظ التعيينات" },
  "Search name or phone": { so: "Raadi magac ama telefoon", ar: "ابحث بالاسم أو الهاتف" },
  "Stops (one per line)": { so: "Joogsiyada (mid safkiiba)", ar: "المحطات (واحدة في كل سطر)" },
  "This bus still has students assigned. Move them to another bus first.": {
    so: "Baskan wali waxaa ku jira arday. U wareeji bas kale marka hore.",
    ar: "ما زال في هذه الحافلة طلاب. انقلهم إلى حافلة أخرى أولاً.",
  },
  stops: { so: "joogsi", ar: "محطة" },
  "{count} students on this bus.": {
    so: "{count} arday ayaa ku jira baskan.",
    ar: "{count} طلاب في هذه الحافلة.",
  },

  // ---- Phase 7 ----
  All: { so: "Dhammaan", ar: "الكل" },
  Active: { so: "Firfircoon", ar: "نشط" },
  Inactive: { so: "Aan firfircoonayn", ar: "غير نشط" },
  Scholarship: { so: "Deeqda waxbarasho", ar: "المنحة الدراسية" },
  "Guardian name": { so: "Magaca waalidka", ar: "اسم ولي الأمر" },
  Yes: { so: "Haa", ar: "نعم" },
  No: { so: "Maya", ar: "لا" },
  "Choose an image file.": { so: "Dooro fayl sawir ah.", ar: "اختر ملف صورة." },
  "Photo uploaded": { so: "Sawirka waa la soo galiyay", ar: "تم رفع الصورة" },
  "Could not upload the photo.": { so: "Sawirka lama soo galin karo.", ar: "تعذّر رفع الصورة." },
  "Upload photo": { so: "Soo gali sawir", ar: "رفع صورة" },
  "Uploading…": { so: "Wuu soo galinayaa…", ar: "جارٍ الرفع…" },
  Deactivate: { so: "Demi", ar: "تعطيل" },
  Reactivate: { so: "Dib u daa", ar: "إعادة تفعيل" },
  "Student deactivated": { so: "Ardayga waa la demiyay", ar: "تم تعطيل الطالب" },
  "Student reactivated": { so: "Ardayga waa dib loo daayay", ar: "تمت إعادة تفعيل الطالب" },
  Close: { so: "Xir", ar: "إغلاق" },
  "New students this month": { so: "Ardayda cusub ee bishan", ar: "الطلاب الجدد هذا الشهر" },
  "registered this month": { so: "la diiwaangeliyay bishan", ar: "تم تسجيلهم هذا الشهر" },
  "{count} users": { so: "{count} isticmaale", ar: "{count} مستخدمين" },
  Locked: { so: "Waa la xiray", ar: "مقفل" },
  Lock: { so: "Xir", ar: "قفل" },
  Unlock: { so: "Fur", ar: "إلغاء القفل" },
  Enter: { so: "Gal", ar: "دخول" },
  "Lock {name}? Locked schools cannot sign in.": {
    so: "Ma xireysaa {name}? Dugsiyada la xiray ma gali karaan.",
    ar: "هل تريد قفل {name}؟ المدارس المقفلة لا يمكنها تسجيل الدخول.",
  },
  "Unlock {name}?": { so: "Ma fureysaa {name}?", ar: "هل تريد فتح {name}؟" },
  "School locked": { so: "Dugsiga waa la xiray", ar: "تم قفل المدرسة" },
  "School unlocked": { so: "Dugsiga waa la furay", ar: "تم فتح المدرسة" },
  "Could not update the school lock.": {
    so: "Qufulka dugsiga lama beddeli karo.",
    ar: "تعذّر تحديث قفل المدرسة.",
  },
  "Enter {name} as super admin?": {
    so: "Ma u galaysaa {name} adigoo ah super admin?",
    ar: "هل تريد الدخول إلى {name} كمشرف عام؟",
  },
  "Could not enter the school.": { so: "Dugsiga lama geli karo.", ar: "تعذّر الدخول إلى المدرسة." },
  "Monthly summary": { so: "Soo koobidda bilaha", ar: "الملخص الشهري" },
  "No staff attendance records yet.": {
    so: "Diiwaan xaadiris shaqaale wali ma jiro.",
    ar: "لا توجد سجلات حضور للموظفين بعد.",
  },
  "Enter marks": { so: "Geli calaamadaha", ar: "إدخال الدرجات" },
  "Report cards": { so: "Kaararka warbixinta", ar: "بطاقات التقارير" },
  "Results dashboard": { so: "Dashboard-ka natiijooyinka", ar: "لوحة النتائج" },
  "Choose a deadline date.": {
    so: "Dooro taariikhda ugu dambeysa.",
    ar: "اختر تاريخ الموعد النهائي.",
  },
  "Submission deadline saved": {
    so: "Waqtiga kama dambaysta ah waa la kaydiyay",
    ar: "تم حفظ الموعد النهائي",
  },
  "Exam re-opened — teachers can enter marks again.": {
    so: "Imtixaanka waa dib loo furay — macallimiintu mar kale ayay geli karaan calaamadaha.",
    ar: "تمت إعادة فتح الامتحان — يمكن للمعلمين إدخال الدرجات مرة أخرى.",
  },
  "Exam locked again.": {
    so: "Imtixaanka waa mar kale la xiray.",
    ar: "تم قفل الامتحان مرة أخرى.",
  },
  "Marks are locked. The submission deadline was {date}. Ask the school admin to re-open this exam.":
    {
      so: "Calaamaduhu way xiran yihiin. Waqtiga kama dambaysta ahaa wuxuu ahaa {date}. Weydii maamulaha dugsiga inuu dib u furo imtixaankan.",
      ar: "الدرجات مقفلة. كان الموعد النهائي {date}. اطلب من مدير المدرسة إعادة فتح هذا الامتحان.",
    },
  "Submission deadline: {date}": {
    so: "Waqtiga kama dambaysta ah: {date}",
    ar: "الموعد النهائي: {date}",
  },
  "This exam is re-opened. Teachers can enter marks even after the deadline.": {
    so: "Imtixaankan waa dib loo furay. Macallimiintu way geli karaan calaamadaha xitaa ka dib waqtiga kama dambaysta ah.",
    ar: "هذا الامتحان أُعيد فتحه. يمكن للمعلمين إدخال الدرجات حتى بعد الموعد النهائي.",
  },
  "Submission deadline": { so: "Waqtiga kama dambaysta ah", ar: "الموعد النهائي للتسليم" },
  "Set deadline": { so: "Deji waqtiga", ar: "تعيين الموعد النهائي" },
  "Re-open": { so: "Dib u fur", ar: "إعادة فتح" },
  "Lock again": { so: "Mar kale xir", ar: "قفل مرة أخرى" },
  "After the deadline, teachers cannot enter or edit marks until you re-open the exam.": {
    so: "Ka dib waqtiga kama dambaysta ah, macallimiintu ma geli karaan mana beddeli karaan calaamadaha ilaa aad dib u furto imtixaanka.",
    ar: "بعد الموعد النهائي، لا يمكن للمعلمين إدخال الدرجات أو تعديلها حتى تعيد فتح الامتحان.",
  },
  "No exams for this class yet. Create exams in the Enter marks tab first.": {
    so: "Imtixaan fasalkan wali ma jiro. Marka hore ku samee imtixaanno tab-ka Geli calaamadaha.",
    ar: "لا توجد امتحانات لهذا الفصل بعد. أنشئ الامتحانات أولاً من تبويب إدخال الدرجات.",
  },
  "Did not sit this exam": { so: "Imtixaankan ma gelin", ar: "لم يحضر هذا الامتحان" },
  Subject: { so: "Maaddada", ar: "المادة" },
  Marks: { so: "Calaamadaha", ar: "الدرجات" },
  Grade: { so: "Darajada", ar: "التقدير" },
  Total: { so: "Wadarta", ar: "المجموع" },
  Average: { so: "Celceliska", ar: "المتوسط" },
  "Overall grade": { so: "Darajada guud", ar: "التقدير العام" },
  Position: { so: "Booska", ar: "الترتيب" },
  Attendance: { so: "Xaadiriska", ar: "الحضور" },
  "Teacher comment (optional)": {
    so: "Faallada macallinka (ikhtiyaari)",
    ar: "تعليق المعلم (اختياري)",
  },
  "Write a short comment for this student…": {
    so: "Qor faallo gaaban ardaygan…",
    ar: "اكتب تعليقاً قصيراً لهذا الطالب…",
  },
  "Sat the exam": { so: "Imtixaanka galay", ar: "حضر الامتحان" },
  Passed: { so: "Baasay", ar: "ناجح" },
  Failed: { so: "Dhacay", ar: "راسب" },
  "Did not sit": { so: "Ma gelin", ar: "لم يحضر" },
  "Class average": { so: "Celceliska fasalka", ar: "متوسط الفصل" },
  "Class averages": { so: "Celcelisyada fasallada", ar: "متوسطات الفصول" },
  "No class has this exam yet.": {
    so: "Fasalna imtixaankan wali ma leh.",
    ar: "لا يوجد فصل لديه هذا الامتحان بعد.",
  },
  "School top 10": { so: "10-ka ugu sarreeya dugsiga", ar: "أفضل 10 في المدرسة" },
  "No results yet.": { so: "Natiijo wali ma jirto.", ar: "لا توجد نتائج بعد." },
  "No student failed this exam.": {
    so: "Arday imtixaankan ku dhacay ma jiro.",
    ar: "لم يرسب أي طالب في هذا الامتحان.",
  },
  "Every student sat this exam.": {
    so: "Arday kasta imtixaankan wuu galay.",
    ar: "حضر كل طالب هذا الامتحان.",
  },
  "Attendance record re-opened": {
    so: "Diiwaanka xaadiriska waa dib loo furay",
    ar: "تمت إعادة فتح سجل الحضور",
  },
  "This record was re-opened by the admin and can be edited.": {
    so: "Diiwaankan waxaa dib u furay maamulaha waana la beddeli karaa.",
    ar: "أعاد المدير فتح هذا السجل ويمكن تعديله.",
  },
  "You can still edit this record for {minutes} more minute(s).": {
    so: "Waxaad wali beddeli kartaa diiwaankan {minutes} daqiiqo oo kale.",
    ar: "ما زال بإمكانك تعديل هذا السجل لمدة {minutes} دقيقة أخرى.",
  },
  "This record was saved before the edit window started, so it can still be edited.": {
    so: "Diiwaankan waxaa la kaydiyay ka hor inta aysan bilaaban muddada beddelka, sidaas darteed wali waa la beddeli karaa.",
    ar: "تم حفظ هذا السجل قبل بدء فترة التعديل، لذا ما زال بالإمكان تعديله.",
  },
  "This record is locked. Teachers can edit attendance for {minutes} minutes after saving.": {
    so: "Diiwaankan waa la xiray. Macallimiintu waxay beddeli karaan xaadiriska {minutes} daqiiqo ka dib kaydinta.",
    ar: "هذا السجل مقفل. يمكن للمعلمين تعديل الحضور لمدة {minutes} دقيقة بعد الحفظ.",
  },
  "Re-open record": { so: "Dib u fur diiwaanka", ar: "إعادة فتح السجل" },
  "Add classes and subjects in Settings first.": {
    so: "Marka hore ku dar fasallo iyo maadooyin Dejinta.",
    ar: "أضف الفصول والمواد من الإعدادات أولاً.",
  },
  "Auto-generate the timetable for {year} · {term}? This replaces the current timetable for all classes in this year and term. Lessons in other years or terms are kept. You can still edit any generated lesson afterwards.":
    {
      so: "Ma si toos ah u sameeyaa jadwalka {year} · {term}? Tani waxay beddelaysaa jadwalka hadda jira ee dhammaan fasallada sanadkan iyo term-kan. Casharrada sanadaha ama term-yada kale waa la haynayaa. Cashar kasta oo la sameeyay waad beddeli kartaa ka dib.",
      ar: "هل تريد إنشاء الجدول تلقائياً لـ {year} · {term}؟ سيؤدي هذا إلى استبدال الجدول الحالي لجميع الفصول في هذه السنة وهذا الفصل الدراسي. تبقى دروس السنوات أو الفصول الدراسية الأخرى. ويمكنك تعديل أي درس بعد ذلك.",
    },
  "Timetable auto-generated": {
    so: "Jadwalka si toos ah ayaa loo sameeyay",
    ar: "تم إنشاء الجدول تلقائياً",
  },
  "Auto-generate": { so: "Si toos ah u samee", ar: "إنشاء تلقائي" },
  "Viewing {schoolName} as super admin": {
    so: "Waxaad eegaysaa {schoolName} adigoo ah super admin",
    ar: "تعرض {schoolName} كمشرف عام",
  },
  Exit: { so: "Ka bax", ar: "خروج" },
  "The register below describes paper files and where they are kept. Real files can be uploaded in the “Uploaded files” section below.":
    {
      so: "Diiwaanka hoose wuxuu sharxayaa warqadaha iyo halka lagu hayo. Faylasha dhabta ah waxaa lagu soo galin karaa qaybta “Faylasha la soo galiyay” ee hoose.",
      ar: "يصف السجل أدناه الملفات الورقية ومكان حفظها. يمكن رفع الملفات الحقيقية في قسم «الملفات المرفوعة» أدناه.",
    },
  "Upload files": { so: "Soo gali faylal", ar: "رفع الملفات" },
  Files: { so: "Faylal", ar: "ملفات" },
  "Choose files to upload": { so: "Dooro faylal aad soo galinayso", ar: "اختر الملفات للرفع" },
  "{count} file(s) selected.": {
    so: "{count} fayl ayaa la doortay.",
    ar: "تم اختيار {count} ملف.",
  },
  Category: { so: "Qaybta", ar: "الفئة" },
  Documents: { so: "Dukumentiyo", ar: "مستندات" },
  Scans: { so: "Sawirro la sawiray", ar: "مسح ضوئي" },
  Photos: { so: "Sawirro", ar: "صور" },
  Other: { so: "Kale", ar: "أخرى" },
  "Linked student (optional)": {
    so: "Ardayga ku xiran (ikhtiyaari)",
    ar: "الطالب المرتبط (اختياري)",
  },
  "School file (no student)": {
    so: "Faylka dugsiga (arday ma leh)",
    ar: "ملف المدرسة (بدون طالب)",
  },
  Upload: { so: "Soo gali", ar: "رفع" },
  "Maximum 10 MB per file. Files are stored on this server's disk — this works on localhost; a hosted deploy will need cloud storage.":
    {
      so: "Ugu badnaan 10 MB faylkiiba. Faylasha waxaa lagu kaydiyaa disk-ga server-kan — tani waxay ku shaqeysaa localhost; marka la daabaco online waxaa loo baahan doonaa kaydinta cloud.",
      ar: "الحد الأقصى 10 ميغابايت لكل ملف. تُحفظ الملفات على قرص هذا الخادم — يعمل هذا على localhost؛ أما النشر المستضاف فسيحتاج إلى تخزين سحابي.",
    },
  "Choose at least one file to upload.": {
    so: "Dooro ugu yaraan hal fayl oo aad soo galinayso.",
    ar: "اختر ملفاً واحداً على الأقل للرفع.",
  },
  "Could not upload the file.": { so: "Faylka lama soo galin karo.", ar: "تعذّر رفع الملف." },
  "Could not load uploaded files.": {
    so: "Faylasha la soo galiyay lama soo shubi karo.",
    ar: "تعذّر تحميل الملفات المرفوعة.",
  },
  "{count} file(s) uploaded.": {
    so: "{count} fayl ayaa la soo galiyay.",
    ar: "تم رفع {count} ملف.",
  },
  "Uploaded files": { so: "Faylasha la soo galiyay", ar: "الملفات المرفوعة" },
  "No files uploaded yet.": { so: "Fayl wali lama soo galin.", ar: "لم يتم رفع أي ملفات بعد." },
  File: { so: "Fayl", ar: "ملف" },
  Size: { so: "Cabbirka", ar: "الحجم" },
  "Download {name}": { so: "Soo deji {name}", ar: "تنزيل {name}" },
  'Delete the uploaded file "{name}"?': {
    so: 'Ma tirtireysaa faylka la soo galiyay "{name}"?',
    ar: 'هل تريد حذف الملف المرفوع "{name}"؟',
  },
  "File deleted": { so: "Faylka waa la tirtiray", ar: "تم حذف الملف" },
  "Could not download the file.": { so: "Faylka lama soo deji karo.", ar: "تعذّر تنزيل الملف." },
  "Could not delete the file.": { so: "Faylka lama tirtiri karo.", ar: "تعذّر حذف الملف." },
  "School logo": { so: "Logo-ga dugsiga", ar: "شعار المدرسة" },
  "No logo uploaded yet.": { so: "Logo wali lama soo galin.", ar: "لم يتم رفع شعار بعد." },
  "Choose a logo image": { so: "Dooro sawirka logo-ga", ar: "اختر صورة الشعار" },
  "Remove logo": { so: "Ka saar logo-ga", ar: "إزالة الشعار" },
  "The logo appears on printed pages and PDF exports.": {
    so: "Logo-gu wuxuu ka muuqdaa boggaga la daabaco iyo PDF-yada.",
    ar: "يظهر الشعار في الصفحات المطبوعة وملفات PDF.",
  },
  "School logo saved": { so: "Logo-ga dugsiga waa la kaydiyay", ar: "تم حفظ شعار المدرسة" },
  "Could not upload the logo.": { so: "Logo-ga lama soo galin karo.", ar: "تعذّر رفع الشعار." },
  "School logo removed": { so: "Logo-ga dugsiga waa la saaray", ar: "تمت إزالة شعار المدرسة" },
  Username: { so: "Username", ar: "اسم المستخدم" },
  "Choose your username": { so: "Dooro username-kaaga", ar: "اختر اسم المستخدم" },
  "Choose a username (3–30 characters: letters, numbers, dot, underscore or hyphen).": {
    so: "Dooro username (3–30 xaraf: xarfo, lambarro, dhibic, underscore ama hyphen).",
    ar: "اختر اسم مستخدم (3–30 حرفاً: أحرف وأرقام ونقطة وشرطة سفلية أو واصلة).",
  },
  "This username is already taken. Choose another username.": {
    so: "Username-kan waa la qaatay. Mid kale dooro.",
    ar: "اسم المستخدم هذا مستخدم بالفعل. اختر اسماً آخر.",
  },
  "Enter your username.": { so: "Geli username-kaaga.", ar: "أدخل اسم المستخدم." },
  "Invitation link created. Copy the link and share it — it works once and expires in 7 days.": {
    so: "Link-ga casuumaadda waa la sameeyay. Copy-garee oo dir — hal mar ayuu shaqeeyaa, 7 maalmood ayuuna dhacayaa.",
    ar: "تم إنشاء رابط الدعوة. انسخه وشاركه — يعمل مرة واحدة وينتهي بعد 7 أيام.",
  },
  "Copy link": { so: "Copy-garee link-ga", ar: "انسخ الرابط" },
  "Cancel this invitation?": {
    so: "Ma joojinaysaa casuumaaddan?",
    ar: "هل تريد إلغاء هذه الدعوة؟",
  },
  "Invitation link": { so: "Link-ga casuumaadda", ar: "رابط الدعوة" },
  "Renew link": { so: "Cusboonaysii link-ga", ar: "جدّد الرابط" },
  "Invite a teacher, cashier, parent, student or school admin with a link — no email is needed. Copy the link and share it; they choose their own username and password. Student accounts are linked to exactly one student record and receive read-only access. Each invitation is school-specific, works once and expires after 7 days.":
    {
      so: "Ku casuum macallin, cashier, waalid, arday ama maamule dugsi link — email looma baahna. Link-ga copy-garee oo dir; iyagu username iyo password ayay doortaan. Akoonka ardaygu hal arday ayuu ku xiran yahay oo akhris kaliya ayuu leeyahay. Casuumaad kasta dugsi gaar ah ayay u tahay, hal mar ayay shaqaysaa, 7 maalmood ayayna dhacaysaa.",
      ar: "ادعُ معلماً أو أمين صندوق أو ولي أمر أو طالباً أو مدير مدرسة برابط — لا حاجة لبريد إلكتروني. انسخ الرابط وشاركه؛ وسيختارون اسم المستخدم وكلمة المرور. حساب الطالب مرتبط بسجل طالب واحد وللقراءة فقط. كل دعوة خاصة بمدرسة، تعمل مرة واحدة وتنتهي بعد 7 أيام.",
    },
  "Invite a teacher or cashier. No email is needed — create the link, copy it and share it. They choose their own username and password from the link; it works once and expires in 7 days.":
    {
      so: "Ku casuum macallin ama cashier. Email looma baahna — link-ga samee, copy-garee oo dir. Iyagu username iyo password ayay link-ga ka doortaan; hal mar ayuu shaqeeyaa, 7 maalmood ayuuna dhacayaa.",
      ar: "ادعُ معلماً أو أمين صندوق. لا حاجة لبريد إلكتروني — أنشئ الرابط وانسخه وشاركه. سيختارون اسم المستخدم وكلمة المرور من الرابط؛ يعمل مرة واحدة وينتهي بعد 7 أيام.",
    },
  "If your account has no email, ask your school administrator to reset your password.": {
    so: "Haddii akoonkaagu email lahayn, maamulaha dugsigaaga ka codso inuu password-kaaga kuu beddelo.",
    ar: "إذا لم يكن لحسابك بريد إلكتروني، اطلب من مدير مدرستك إعادة تعيين كلمة المرور.",
  },
  "Your username": { so: "Username-kaaga", ar: "اسم المستخدم الخاص بك" },
  "Enter your username and password.": {
    so: "Geli username-kaaga iyo password-kaaga.",
    ar: "أدخل اسم المستخدم وكلمة المرور.",
  },
  "Your username is {username} — sign in with it. ": {
    so: "Username-kaagu waa {username} — ku gal.",
    ar: "اسم المستخدم الخاص بك هو {username} — سجّل الدخول به. ",
  },
  "School logo (optional)": { so: "Logo-ga dugsiga (ikhtiyaari)", ar: "شعار المدرسة (اختياري)" },
  "Logo selected: {name}": { so: "Logo la doortay: {name}", ar: "الشعار المختار: {name}" },
  "Optional — you can also add a logo later in Settings.": {
    so: "Ikhtiyaari — waxaad sidoo kale ku dari kartaa logo ka dib Dejinta.",
    ar: "اختياري — يمكنك أيضاً إضافة شعار لاحقاً من الإعدادات.",
  },
  "Send verification email": { so: "Dir email-ka xaqiijinta", ar: "إرسال بريد التحقق" },
  "Invoicing dashboard": { so: "Dashboard-ka qaansheegta", ar: "لوحة الفواتير" },
  "Monthly invoicing totals for this school.": {
    so: "Wadarta qaansheegta bilaha ah ee dugsigan.",
    ar: "إجماليات الفواتير الشهرية لهذه المدرسة.",
  },
  "Target (this month)": { so: "Bartilmaameedka (bishan)", ar: "الهدف (هذا الشهر)" },
  "Total Paid": { so: "Wadarta la bixiyay", ar: "إجمالي المدفوع" },
  "Full Paid": { so: "Si buuxda loo bixiyay", ar: "مدفوع بالكامل" },
  "Partial Paid": { so: "Qayb la bixiyay", ar: "مدفوع جزئياً" },
  Unpaid: { so: "Lama bixin", ar: "غير مدفوع" },
  Discount: { so: "Dhimis", ar: "خصم" },
  "Overall Balance": { so: "Haraaga guud", ar: "الرصيد الإجمالي" },
  Uninvoiced: { so: "Aan qaansheeg lahayn", ar: "بدون فاتورة" },
  "students with no invoice yet": {
    so: "arday aan wali qaansheeg lahayn",
    ar: "طلاب بدون فاتورة بعد",
  },
  "About these figures": { so: "Ku saabsan tirooyinkan", ar: "حول هذه الأرقام" },
  "Target, paid, unpaid and discount cover invoices dated in the selected month. Overall Balance is what is still owed across all invoices, and Uninvoiced counts active students who have never had an invoice.":
    {
      so: "Bartilmaameedka, lacagta la bixiyay, tan lama bixin iyo dhimista waxay daboolayaan qaansheegta taariikhdoodu tahay bisha la doortay. Haraaga Guud waa waxa wali lagu leeyahay dhammaan qaansheegta, Uninvoiced-na waa ardayda firfircoon ee aan weligood qaansheeg helin.",
      ar: "يغطي الهدف والمدفوع وغير المدفوع والخصم الفواتير المؤرخة في الشهر المحدد. الرصيد الإجمالي هو ما زال مستحقاً عبر جميع الفواتير، و«بدون فاتورة» يعد الطلاب النشطين الذين لم يحصلوا على فاتورة أبداً.",
    },
  "Send invoices to all parents": {
    so: "Dir qaansheegta dhamaan waalidiinta",
    ar: "أرسل الفواتير إلى جميع أولياء الأمور",
  },
  "Message type": { so: "Nooca fariinta", ar: "نوع الرسالة" },
  "The message is filled in automatically when you choose a student. You can edit it before sending.":
    {
      so: "Fariinta si toos ah ayaa loo buuxinayaa markaad doorato arday. Waad beddeli kartaa ka hor inta aadan dirin.",
      ar: "تُملأ الرسالة تلقائياً عند اختيار طالب. يمكنك تعديلها قبل الإرسال.",
    },
  "Include {name}": { so: "Ku dar {name}", ar: "تضمين {name}" },
  "Select all": { so: "Dooro dhammaan", ar: "تحديد الكل" },
  "Deselect all": { so: "Ka saar dhammaan", ar: "إلغاء تحديد الكل" },
  "{count} selected": { so: "{count} la doortay", ar: "تم اختيار {count}" },
  "WhatsApp opens once per guardian — press send in WhatsApp for each message. The app does not send messages by itself.":
    {
      so: "WhatsApp wuxuu furmayaa hal mar waalid kasta — riix dir gudaha WhatsApp fariin kasta. App-ku kaligiis fariimo ma diro.",
      ar: "يفتح واتساب مرة لكل ولي أمر — اضغط إرسال في واتساب لكل رسالة. التطبيق لا يرسل الرسائل بنفسه.",
    },
  School: { so: "Dugsiga", ar: "المدرسة" },
  Invoice: { so: "Qaansheeg", ar: "فاتورة" },

  // ---- Phase 8: AI Report (visual reports) ----
  "AI Report": { so: "Warbixin AI", ar: "تقرير الذكاء الاصطناعي" },
  "View full report": { so: "Eeg warbixinta oo dhan", ar: "عرض التقرير الكامل" },
  "Collected this month": { so: "Lacagta la ururiyay bishan", ar: "المُحصَّل هذا الشهر" },
  "Attendance rate": { so: "Heerka xaadirka", ar: "معدل الحضور" },
  "Collected vs outstanding by month": {
    so: "Lacag la ururiyay iyo haraaga bil kasta",
    ar: "المُحصَّل مقابل المستحق حسب الشهر",
  },
  Collected: { so: "La ururiyay", ar: "المُحصَّل" },
  "No finance data yet.": { so: "Wali xog maaliyadeed ma jirto.", ar: "لا توجد بيانات مالية بعد." },
  "Enrollment by gender": {
    so: "Diiwaangelinta marka loo eego jinsiga",
    ar: "التسجيل حسب الجنس",
  },
  "No students yet.": { so: "Wali arday ma jirto.", ar: "لا يوجد طلاب بعد." },
  "Attendance trend": { so: "Isbeddelka xaadirka", ar: "اتجاه الحضور" },
  "Attendance by class": { so: "Xaadirka fasal kasta", ar: "الحضور حسب الفصل" },
  "Exam class averages": {
    so: "Celceliska fasalada ee imtixaanka",
    ar: "متوسطات الفصول في الامتحان",
  },
  "Automatic insights": { so: "Aragtiyo toos ah", ar: "رؤى تلقائية" },
  "Computed automatically from this school's real data — no external service.": {
    so: "Waxaa si toos ah looga xisaabiyay xogta dhabta ah ee dugsigan — adeeg dibadeed ma jiro.",
    ar: "محسوبة تلقائياً من بيانات هذه المدرسة الحقيقية — دون أي خدمة خارجية.",
  },
  "Not enough data for insights yet.": {
    so: "Wali xog ku filan ma jirto si aragtiyo loo sameeyo.",
    ar: "لا توجد بيانات كافية للرؤى بعد.",
  },

  // ---- Phase 8: ranked merit list ----
  "Merit List": { so: "Liiska Kala Sarreynta", ar: "قائمة التفوق" },
  "Class mean score: {meanTotal} / {maxTotal} ({pct})": {
    so: "Celceliska fasalka: {meanTotal} / {maxTotal} ({pct})",
    ar: "متوسط الفصل: {meanTotal} / {maxTotal} ({pct})",
  },
  "Search student name or ID": {
    so: "Raadi magaca ardayga ama lambarka",
    ar: "ابحث عن اسم الطالب أو رقمه",
  },
  Rank: { so: "Darajo", ar: "الترتيب" },
  "No students match your search.": {
    so: "Arday ku habboon raadintaada ma jirto.",
    ar: "لا يوجد طلاب يطابقون بحثك.",
  },

  // ---- Phase 8: exam messages ----
  "One subject": { so: "Hal maaddo", ar: "مادة واحدة" },
  "All subjects": { so: "Dhammaan maaddooyinka", ar: "جميع المواد" },
  "Exam set": { so: "Kooxda imtixaanka", ar: "مجموعة الامتحان" },

  // ---- Phase 8: teachers & assignments ----
  "Add teachers first.": { so: "Hore u dar macallimiin.", ar: "أضف المعلمين أولاً." },
  "Assignment created": { so: "Hawl-guri waa la sameeyay", ar: "تم إنشاء الواجب" },
  "Assignment title": { so: "Cinwaanka hawl-guriga", ar: "عنوان الواجب" },
  Assignments: { so: "Hawl-guriyo", ar: "الواجبات" },
  "Change photo": { so: "Beddel sawirka", ar: "تغيير الصورة" },
  "Choose a class.": { so: "Dooro fasal.", ar: "اختر فصلاً." },
  "Choose a due date.": {
    so: "Dooro taariikhda kama dambaysta ah.",
    ar: "اختر تاريخ التسليم.",
  },
  "Choose a subject.": { so: "Dooro maaddo.", ar: "اختر مادة." },
  "Choose a teacher.": { so: "Dooro macallin.", ar: "اختر معلماً." },
  "Create assignment": { so: "Samee hawl-guri", ar: "إنشاء واجب" },
  "Created by": { so: "Waxaa sameeyay", ar: "أنشأه" },
  "Daily teacher attendance is stored with staff attendance.": {
    so: "Xaadirka maalinlaha ah ee macallimiinta waxaa lagu kaydiyaa xaadirka shaqaalaha.",
    ar: "يُحفظ حضور المعلمين اليومي مع حضور الموظفين.",
  },
  "Due date": { so: "Taariikhda kama dambaysta ah", ar: "تاريخ التسليم" },
  "Enter an assignment title.": { so: "Geli cinwaanka hawl-guriga.", ar: "أدخل عنوان الواجب." },
  Leave: { so: "Fasax", ar: "إجازة" },
  "Mark not submitted": { so: "Calaamadee inaan la gudbin", ar: "وضع علامة غير مُسلَّم" },
  "Mark submitted": { so: "Calaamadee in la gudbiyay", ar: "وضع علامة مُسلَّم" },
  "No assignments yet.": { so: "Wali hawl-guri ma jirto.", ar: "لا توجد واجبات بعد." },
  "No teacher attendance records yet.": {
    so: "Wali diiwaan xaadir macallin ma jiro.",
    ar: "لا توجد سجلات حضور للمعلمين بعد.",
  },
  "Not submitted": { so: "Lama gudbin", ar: "غير مُسلَّم" },
  Overdue: { so: "Wakhtigii dhaaftay", ar: "متأخر" },
  Submissions: { so: "Gudbinta", ar: "التسليمات" },
  Submitted: { so: "La gudbiyay", ar: "مُسلَّم" },
  "Submitted?": { so: "Ma la gudbiyay?", ar: "هل تم التسليم؟" },
  "Teacher attendance": { so: "Xaadirka macallimiinta", ar: "حضور المعلمين" },
  "Teacher attendance saved": {
    so: "Xaadirka macallimiinta waa la kaydiyay",
    ar: "تم حفظ حضور المعلمين",
  },
  "Teacher details": { so: "Faahfaahinta macallinka", ar: "تفاصيل المعلم" },
  "Teachers, their attendance and assignments.": {
    so: "Macallimiinta, xaadirkooda iyo hawl-guriyadooda.",
    ar: "المعلمون وحضورهم وواجباتهم.",
  },
  Topic: { so: "Mawduuc", ar: "الموضوع" },
  "What should the students do?": {
    so: "Maxay ardaydu samaynayaan?",
    ar: "ماذا يجب على الطلاب أن يفعلوا؟",
  },
  "You can only mark your own attendance.": {
    so: "Xaadirkaaga kaliya ayaad calaamadayn kartaa.",
    ar: "يمكنك تسجيل حضورك فقط.",
  },
  "Your account is not linked to a teacher record. Ask the school admin to link it.": {
    so: "Account-kaagu kuma xiran diiwaan macallin. Weydii maamulka dugsiga inuu ku xiro.",
    ar: "حسابك غير مرتبط بسجل معلم. اطلب من مدير المدرسة ربطه.",
  },

  // ---- Phase 8: users & reset password ----
  "All roles": { so: "Dhammaan doorka", ar: "جميع الأدوار" },
  "All statuses": { so: "Dhammaan xaaladaha", ar: "جميع الحالات" },
  "All users of the school, their role and status. Passwords are never shown — an admin can only set a new temporary password.":
    {
      so: "Dhammaan isticmaalayaasha dugsiga, doorkooda iyo xaaladooda. Password-yada lama muujiyo — maamulku wuxuu kaliya dejin karaa password ku-meel-gaar ah oo cusub.",
      ar: "جميع مستخدمي المدرسة ودورهم وحالتهم. لا تُعرض كلمات المرور أبداً — يمكن للمدير فقط تعيين كلمة مرور مؤقتة جديدة.",
    },
  Copied: { so: "Waa la koobiyeeyay", ar: "تم النسخ" },
  Copy: { so: "Koobi garee", ar: "نسخ" },
  "Could not copy. Select the password and copy it manually.": {
    so: "Lama koobiyeyn karin. Dooro password-ka oo gacanta ku koobi garee.",
    ar: "تعذّر النسخ. حدّد كلمة المرور وانسخها يدوياً.",
  },
  "Could not load users.": {
    so: "Isticmaalayaasha lama soo dejin karin.",
    ar: "تعذّر تحميل المستخدمين.",
  },
  "Could not reset the password.": {
    so: "Password-ka lama dib u dejin karin.",
    ar: "تعذّر إعادة تعيين كلمة المرور.",
  },
  "Filter by role": { so: "Ku shaandhee doorka", ar: "تصفية حسب الدور" },
  "Filter by status": { so: "Ku shaandhee xaaladda", ar: "تصفية حسب الحالة" },
  "Give this temporary password to {{name}}:": {
    so: "Password-kan ku-meel-gaarka ah sii {{name}}:",
    ar: "أعطِ كلمة المرور المؤقتة هذه إلى {{name}}:",
  },
  Joined: { so: "Ku biiray", ar: "انضم في" },
  "Loading users…": {
    so: "Isticmaalayaasha waa la soo dejinayaa…",
    ar: "جارٍ تحميل المستخدمين…",
  },
  "No users match your search.": {
    so: "Isticmaale ku habboon raadintaada ma jiro.",
    ar: "لا يوجد مستخدمون يطابقون بحثك.",
  },
  "No users yet.": { so: "Wali isticmaale ma jiro.", ar: "لا يوجد مستخدمون بعد." },
  "Only the school administrator can view users.": {
    so: "Maamulka dugsiga kaliya ayaa arki kara isticmaalayaasha.",
    ar: "يمكن لمدير المدرسة فقط عرض المستخدمين.",
  },
  "Password reset": { so: "Dib-u-dejinta password-ka", ar: "إعادة تعيين كلمة المرور" },
  "Passwords are never shown. Use Reset password to set a new temporary password.": {
    so: "Password-yada lama muujiyo. Isticmaal Dib-u-dejinta password-ka si aad u dejiso password ku-meel-gaar ah oo cusub.",
    ar: "لا تُعرض كلمات المرور أبداً. استخدم إعادة تعيين كلمة المرور لتعيين كلمة مرور مؤقتة جديدة.",
  },
  "Photo of {{name}}": { so: "Sawirka {{name}}", ar: "صورة {{name}}" },
  Remove: { so: "Ka saar", ar: "إزالة" },
  "Remove user": { so: "Ka saar isticmaalaha", ar: "إزالة المستخدم" },
  "Remove {{name}} from the school?": {
    so: "{{name}} ma ka saartaa dugsiga?",
    ar: "إزالة {{name}} من المدرسة؟",
  },
  "They will be signed out and will no longer be able to open this school. Their account is kept, so you can invite them again later.":
    {
      so: "Waa la saari doonaa, dugsiganna mar dambe ma furi karo. Akoonkiisu waa harayaa, markaa mar dambe waad casuumi kartaa.",
      ar: "سيتم تسجيل خروجه ولن يتمكن من فتح هذه المدرسة بعد الآن. يبقى حسابه، لذا يمكنك دعوته مرة أخرى لاحقاً.",
    },
  "{{name}} was removed from the school.": {
    so: "{{name}} waa laga saaray dugsiga.",
    ar: "تمت إزالة {{name}} من المدرسة.",
  },
  "Could not remove the user.": {
    so: "Isticmaalaha lama saari karin.",
    ar: "تعذّرت إزالة المستخدم.",
  },
  // ---- Phase 38: user lock + auto-deactivate absent students ----
  "Lock user": { so: "Xir isticmaalaha", ar: "قفل المستخدم" },
  "Unlock user": { so: "Fur isticmaalaha", ar: "إلغاء قفل المستخدم" },
  "Lock {{name}}?": { so: "{{name}} ma xireysaa?", ar: "هل تريد قفل {{name}}؟" },
  "Unlock {{name}}?": { so: "{{name}} ma fureysaa?", ar: "هل تريد إلغاء قفل {{name}}؟" },
  "They will lose access to this school at once and cannot sign in to it until you unlock them. Their data is kept, and other schools are not affected.":
    {
      so: "Isla markiiba wuu ka go'ayaa dugsigan, mana gali karo ilaa aad furto. Xogtiisu waa haraysaa, dugsiyada kalena waxba kama gaaraan.",
      ar: "سيفقد الوصول إلى هذه المدرسة فوراً ولن يتمكن من تسجيل الدخول إليها حتى تلغي القفل. تبقى بياناته، ولا تتأثر المدارس الأخرى.",
    },
  "They will be able to sign in to this school again.": {
    so: "Mar kale ayuu gali karaa dugsigan.",
    ar: "سيتمكن من تسجيل الدخول إلى هذه المدرسة مرة أخرى.",
  },
  "{{name}} was locked.": { so: "{{name}} waa la xiray.", ar: "تم قفل {{name}}." },
  "{{name}} was unlocked.": { so: "{{name}} waa la furay.", ar: "تم إلغاء قفل {{name}}." },
  "Could not lock the user.": {
    so: "Isticmaalaha lama xiri karin.",
    ar: "تعذّر قفل المستخدم.",
  },
  "Could not unlock the user.": {
    so: "Isticmaalaha lama furi karin.",
    ar: "تعذّر إلغاء قفل المستخدم.",
  },
  "Your account is locked for this school. Contact the school administrator to unlock it.": {
    so: "Akoonkaaga waa laga xiray dugsigan. La xiriir maamulaha dugsiga si uu kuu furo.",
    ar: "حسابك مقفل في هذه المدرسة. تواصل مع مدير المدرسة لإلغاء القفل.",
  },
  Deactivated: { so: "Waa la demiyay", ar: "غير نشط" },
  "{name} was deactivated after 3 weeks absent. An admin can reactivate them.": {
    so: "{name} waa la demiyay 3 toddobaad oo uu maqnaa kadib. Maamuluhu wuu dib u daayi karaa.",
    ar: "تم تعطيل {name} بعد غياب 3 أسابيع. يمكن للمدير إعادة تفعيله.",
  },
  "{count} student(s) were deactivated after 3 weeks absent. They are out of attendance lists and new batch invoices; history is kept.":
    {
      so: "{count} arday waa la demiyay 3 toddobaad oo ay maqnaayeen kadib. Kuma jiraan liisaska xaadiriska iyo qaansheegyada cusub; taariikhdoodu waa haraysaa.",
      ar: "تم تعطيل {count} طالب بعد غياب 3 أسابيع. هم خارج قوائم الحضور والفواتير الجماعية الجديدة؛ يبقى السجل محفوظاً.",
    },
  "Reset password": { so: "Dib u deji password-ka", ar: "إعادة تعيين كلمة المرور" },
  "Reset password for {{name}}": {
    so: "Dib u deji password-ka {{name}}",
    ar: "إعادة تعيين كلمة المرور لـ {{name}}",
  },
  "Role / Level": { so: "Doorka / Heerka", ar: "الدور / المستوى" },
  "School admin": { so: "Maamulka dugsiga", ar: "مدير المدرسة" },
  "Search name, username or email": {
    so: "Raadi magac, username ama email",
    ar: "ابحث عن الاسم أو اسم المستخدم أو البريد الإلكتروني",
  },
  "Tell the user to change this password after signing in. This password is shown only once.": {
    so: "U sheeg isticmaalaha inuu beddelo password-kan kadib marka uu galo. Password-kan hal mar kaliya ayaa la muujinayaa.",
    ar: "أخبر المستخدم بتغيير كلمة المرور هذه بعد تسجيل الدخول. تُعرض كلمة المرور هذه مرة واحدة فقط.",
  },
  "The two passwords do not match.": {
    so: "Labada password isma mid aha.",
    ar: "كلمتا المرور غير متطابقتين.",
  },
  "The user will be signed out everywhere. Give them the new temporary password and tell them to change it after signing in.":
    {
      so: "Isticmaalaha meel kasta waa laga saari doonaa. Sii password-ka ku-meel-gaarka ah ee cusub oo u sheeg inuu beddelo kadib marka uu galo.",
      ar: "سيتم تسجيل خروج المستخدم من كل مكان. أعطِه كلمة المرور المؤقتة الجديدة وأخبره بتغييرها بعد تسجيل الدخول.",
    },
  "View user": { so: "Eeg isticmaalaha", ar: "عرض المستخدم" },

  // ---- Phase 8: dashboard widgets ----
  "Top students": { so: "Ardayda ugu sarreeya", ar: "أفضل الطلاب" },

  // ---- Phase 12: combined batch invoice (school + bus in one invoice) ----
  "Combined (school + bus)": {
    so: "Isku-dhafan (dugsiga + baska)",
    ar: "مدمج (المدرسة + الحافلة)",
  },
  "School fee service": { so: "Adeegga lacagta dugsiga", ar: "خدمة رسوم المدرسة" },
  "Bus fee service": { so: "Adeegga lacagta baska", ar: "خدمة رسوم الحافلة" },
  "School fee price (USD)": { so: "Qiimaha lacagta dugsiga (USD)", ar: "سعر رسوم المدرسة (دولار)" },
  "Bus fee price (USD)": { so: "Qiimaha lacagta baska (USD)", ar: "سعر رسوم الحافلة (دولار)" },
  "{count} of {total} student(s) on this bus will get a combined invoice of {amount} each ({school} + {bus}).":
    {
      so: "{count} ka mid ah {total} arday ee baskan ku jira waxay heli doonaan qaansheeg isku-dhafan oo {amount} midkiiba ({school} + {bus}).",
      ar: "سيحصل {count} من أصل {total} طالباً في هذه الحافلة على فاتورة مدمجة بقيمة {amount} لكل منهم ({school} + {bus}).",
    },
  "{count} already invoiced for one of these services this month — skipped.": {
    so: "{count} horay ayaa loogu sameeyay qaansheeg mid ka mid ah adeegyadan bishan — waa laga booday.",
    ar: "تم إصدار فاتورة لـ {count} بالفعل لإحدى هاتين الخدمتين هذا الشهر — تم تخطيهم.",
  },

  // ---- Phase 13: automatic SMS (textbee) ----
  "Send via SMS": { so: "SMS ku dir", ar: "إرسال عبر الرسائل النصية" },
  "Automatic SMS": { so: "SMS otomaatig ah", ar: "الرسائل النصية التلقائية" },
  "SMS provider": { so: "Bixiyaha SMS", ar: "مزود الرسائل النصية" },
  "Manual (WhatsApp)": { so: "Gacanta (WhatsApp)", ar: "يدوي (واتساب)" },
  "Automatic (textbee)": { so: "Otomaatig ah (textbee)", ar: "تلقائي (textbee)" },
  "Automatic WhatsApp": {
    so: "WhatsApp otomaatig ah",
    ar: "واتساب تلقائي",
  },
  "WhatsApp server: configured ✓": {
    so: "Server-ka WhatsApp: waa la dejiyay ✓",
    ar: "خادم واتساب: تم إعداده ✓",
  },
  "WhatsApp server: not configured — WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID must be set on the server.":
    {
      so: "Server-ka WhatsApp: lama dejin — WHATSAPP_ACCESS_TOKEN iyo WHATSAPP_PHONE_NUMBER_ID waa in server-ka lagu dejiyaa.",
      ar: "خادم واتساب: غير معدّ — يجب تعيين WHATSAPP_ACCESS_TOKEN وWHATSAPP_PHONE_NUMBER_ID على الخادم.",
    },
  "Absence, invoice, exam and homework messages send by themselves on WhatsApp, using the approved templates. Turn on only the ones this school wants. Each message is billed by Meta ($0.004).":
    {
      so: "Fariimaha maqnaanshaha, qaansheegta, imtixaanka iyo hawl-gurigu WhatsApp ayay iskood ugu diraan, iyagoo adeegsanaya template-yada la oggolaaday. Kuwa dugsigu rabo oo keliya shid. Fariin kasta Meta ayaa $0.004 ka qaadata.",
      ar: "رسائل الغياب والفواتير والامتحانات والواجبات تُرسل تلقائيًا عبر واتساب باستخدام القوالب المعتمدة. فعّل فقط ما تريده المدرسة. كل رسالة تُحاسب عليها Meta ($0.004).",
    },
  "Homework messages": { so: "Fariimaha hawl-guriga", ar: "رسائل الواجبات المنزلية" },
  "Homework message queued for the guardian.": {
    so: "Fariinta hawl-guriga waa loo safay waalidka.",
    ar: "تمت إضافة رسالة الواجب إلى قائمة الإرسال لولي الأمر.",
  },
  "Could not queue homework message.": {
    so: "Fariinta hawl-guriga lama safi karin.",
    ar: "تعذّرت إضافة رسالة الواجب إلى القائمة.",
  },
  "{count} invoice reminder messages queued.": {
    so: "{count} fariin oo xasuusin qaansheeg ah ayaa safka la geliyay.",
    ar: "تمت إضافة {count} رسالة تذكير بالفواتير إلى القائمة.",
  },
  "{count} exam result messages queued.": {
    so: "{count} fariin oo natiijada imtixaanka ah ayaa safka la geliyay.",
    ar: "تمت إضافة {count} رسالة نتائج امتحانات إلى القائمة.",
  },
  "These exam result messages are already queued.": {
    so: "Fariimaha natiijada imtixaanka horay ayaa safka loo geliyay.",
    ar: "رسائل نتائج الامتحانات هذه موجودة في القائمة بالفعل.",
  },
  "{count} absence WhatsApp messages queued.": {
    so: "{count} fariin WhatsApp oo maqnaansho ah ayaa safka la geliyay.",
    ar: "تمت إضافة {count} رسالة واتساب للغياب إلى القائمة.",
  },
  "Gateway key: configured ✓": {
    so: "Furaha gateway: waa la dejiyay ✓",
    ar: "مفتاح البوابة: تم إعداده ✓",
  },
  "Gateway key: not configured — add this school's key below, or TEXTBEE_API_KEY in the server .env file.":
    {
      so: "Furaha gateway: lama dejin — ku dar furaha dugsigan hoos, ama TEXTBEE_API_KEY faylka .env ee server-ka.",
      ar: "مفتاح البوابة: غير معدّ — أضف مفتاح هذه المدرسة أدناه، أو TEXTBEE_API_KEY إلى ملف .env في الخادم.",
    },
  "Set up textbee first: create a free account at textbee.dev, install the app on the old phone, paste the school's API key below, then save.":
    {
      so: "Marka hore dejiso textbee: samee akoon bilaash ah textbee.dev, ku rakib app-ka telefoonka duugga ah, ku dheji furaha API ee dugsiga hoos, kadibna keydi.",
      ar: "أعدّ textbee أولًا: أنشئ حسابًا مجانيًا على textbee.dev، وثبّت التطبيق على الهاتف القديم، والصق مفتاح API الخاص بالمدرسة أدناه، ثم احفظ.",
    },
  "Gateway device ID (optional)": {
    so: "ID-ga aaladda gateway (ikhtiyaari)",
    ar: "معرّف جهاز البوابة (اختياري)",
  },
  "Leave empty for the default device": {
    so: "Ka tag madhan aaladda caadiga ah",
    ar: "اتركه فارغًا للجهاز الافتراضي",
  },
  "The free textbee plan sends up to 50 SMS a day and 300 a month per school (with its own key). The phone must stay on with internet and a SIM card.":
    {
      so: "Qorshaha bilaashka ah ee textbee wuxuu diraa ilaa 50 SMS maalintii iyo 300 bishii dugsi kasta (oo furahiisa gaar ah leh). Telefoonku waa inuu shidan yahay, internet iyo SIM leh.",
      ar: "الخطة المجانية في textbee ترسل حتى 50 رسالة نصية يوميًا و300 شهريًا لكل مدرسة (بمفتاحها الخاص). يجب أن يبقى الهاتف يعمل مع الإنترنت وبطاقة SIM.",
    },
  // ---- Phase 13.1: per-school key, trigger toggles, quota ----
  "Gateway API key (this school)": {
    so: "Furaha API ee gateway (dugsigan)",
    ar: "مفتاح API للبوابة (هذه المدرسة)",
  },
  "Enter the school's API key from textbee.dev — it stays in this school only.": {
    so: "Geli furaha API ee dugsiga (laga keenay textbee.dev) — dugsigan kaliya ayuu u gaar yahay.",
    ar: "أدخل مفتاح API الخاص بالمدرسة (من textbee.dev) — يخص هذه المدرسة فقط.",
  },
  "API key saved": { so: "Furaha API waa la keydiyay", ar: "تم حفظ مفتاح API" },
  "Clear API key": { so: "Tir furaha API", ar: "مسح مفتاح API" },
  "API key cleared": { so: "Furaha API waa la tirtiray", ar: "تم مسح مفتاح API" },
  "Which messages send by themselves?": {
    so: "Fariimaha kee iskood u diraan?",
    ar: "أي الرسائل تُرسل تلقائيًا؟",
  },
  "Absence messages": { so: "Fariimaha maqnaanshaha", ar: "رسائل الغياب" },
  "Exam result messages": {
    so: "Fariimaha natiijada imtixaanka",
    ar: "رسائل نتائج الامتحانات",
  },
  "Invoice reminder messages": {
    so: "Fariimaha xasuusinta lacagta",
    ar: "رسائل تذكير الفواتير",
  },
  "Today: {today} / {daily} · This month: {month} / {monthly}": {
    so: "Maanta: {today} / {daily} · Bishan: {month} / {monthly}",
    ar: "اليوم: {today} / {daily} · هذا الشهر: {month} / {monthly}",
  },
  "Daily limit reached — waiting messages will go out tomorrow.": {
    so: "Xadka maalinta waa la gaaray — fariimaha sugaya berri ayaa la diri doonaa.",
    ar: "تم بلوغ الحد اليومي — ستُرسل الرسائل المنتظرة غدًا.",
  },
  "Monthly limit reached — waiting messages will go out next month.": {
    so: "Xadka bisha waa la gaaray — fariimaha sugaya bisha dambe ayaa la diri doonaa.",
    ar: "تم بلوغ الحد الشهري — ستُرسل الرسائل المنتظرة الشهر المقبل.",
  },
  "SMS queue: {pending} waiting · {sent} sent · {failed} failed.": {
    so: "Safka SMS: {pending} sugaya · {sent} la diray · {failed} ku guuldarraystay.",
    ar: "قائمة الرسائل النصية: {pending} بانتظار الإرسال · {sent} أُرسلت · {failed} فشلت.",
  },
  "Loading SMS status…": {
    so: "Xaaladda SMS waa la soo dejinayaa…",
    ar: "جارٍ تحميل حالة الرسائل النصية…",
  },
  Refresh: { so: "Cusbooneysii", ar: "تحديث" },
  "Send failed": { so: "Diritaanku wuu guuldarraystay", ar: "فشل الإرسال" },
  "Send a test SMS": { so: "Dir SMS tijaabo ah", ar: "إرسال رسالة نصية تجريبية" },
  "Phone number": { so: "Lambarka telefoonka", ar: "رقم الهاتف" },
  "Test message from {school}": {
    so: "Fariin tijaabo ah oo ka timid {school}",
    ar: "رسالة تجريبية من {school}",
  },
  "Send test SMS": { so: "Dir SMS tijaabo ah", ar: "إرسال رسالة نصية تجريبية" },
  "Test SMS sent. Check the phone.": {
    so: "SMS tijaabo ah waa la diray. Eeg telefoonka.",
    ar: "تم إرسال الرسالة النصية التجريبية. تحقق من الهاتف.",
  },
  "The test SMS could not be sent.": {
    so: "SMS-ka tijaabada ah lama diri karin.",
    ar: "تعذر إرسال الرسالة النصية التجريبية.",
  },
  "Enter a phone number and a message first.": {
    so: "Marka hore geli lambar telefoon iyo fariin.",
    ar: "أدخل رقم هاتف ورسالة أولًا.",
  },
  "SMS provider saved": {
    so: "Bixiyaha SMS waa la keydiyay",
    ar: "تم حفظ مزود الرسائل النصية",
  },
  "Gateway device saved": {
    so: "Aaladda gateway waa la keydiyay",
    ar: "تم حفظ جهاز البوابة",
  },
  "Could not load SMS status.": {
    so: "Xaaladda SMS lama soo dejin karin.",
    ar: "تعذر تحميل حالة الرسائل النصية.",
  },
  "{count} absence SMS queued.": {
    so: "{count} SMS oo maqnaansho ah ayaa safka la geliyay.",
    ar: "تمت إضافة {count} رسالة نصية للغياب إلى القائمة.",
  },
  "{count} absent student(s) have no phone number.": {
    so: "{count} arday oo maqan ma laha telefoon.",
    ar: "{count} من الطلاب الغائبين ليس لديهم رقم هاتف.",
  },
  "Could not queue absence SMS.": {
    so: "SMS-ka maqnaanshaha lama gelin safka.",
    ar: "تعذرت إضافة رسائل الغياب إلى القائمة.",
  },
  "Queued for automatic sending — no need to open WhatsApp for each guardian.": {
    so: "Safka ayaa la geliyay si otomaatig ah loo diro — uma baahnid inaad WhatsApp u furto waalid kasta.",
    ar: "تمت الإضافة إلى القائمة للإرسال التلقائي — لا حاجة لفتح واتساب لكل ولي أمر.",
  },
  "Automatic SMS is on — absence messages are sent by themselves when attendance is saved. The WhatsApp list below still works if you want to send by hand.":
    {
      so: "SMS-ka otomaatig ah waa shidan yahay — fariimaha maqnaanshaha iskood ayaa loo diraa marka xaadirinta la keydiyo. Liiska WhatsApp ee hoose weli wuu shaqeynayaa haddii aad gacanta ku rabto inaad dirto.",
      ar: "الرسائل النصية التلقائية مفعّلة — تُرسل رسائل الغياب تلقائيًا عند حفظ الحضور. وتظل قائمة واتساب أدناه تعمل إذا أردت الإرسال يدويًا.",
    },
  "Automatic SMS is off. Turn it on in Settings → Messages.": {
    so: "SMS-ka otomaatig ah waa dansan yahay. Ka shid Settings → Messages.",
    ar: "الرسائل النصية التلقائية متوقفة. فعّلها من الإعدادات ← الرسائل.",
  },
  // ---- Phase 14: Backup & Restore ----
  "Backup & Restore": { so: "Backup & Soo Celin", ar: "النسخ الاحتياطي والاستعادة" },
  Download: { so: "Soo deji", ar: "تنزيل" },
  Restore: { so: "Soo celi", ar: "استعادة" },
  "The server automatically takes a backup every hour and before a large deletion. The latest 30 backups are kept; older ones are deleted automatically.":
    {
      so: "Server-ku wuxuu backup si otomaatig ah u qaataa saacad kasta iyo ka hor inta aan wax badan la tirin. 30-kii backup ee ugu dambeeyay ayaa la hayaa; kuwa ka weyn si otomaatig ah ayaa loo tirtiraa.",
      ar: "يأخذ الخادم نسخة احتياطية تلقائيًا كل ساعة وقبل أي حذف كبير. يتم الاحتفاظ بآخر 30 نسخة احتياطية؛ ويتم حذف الأقدم تلقائيًا.",
    },
  "Create backup now": { so: "Backup hadda samee", ar: "إنشاء نسخة احتياطية الآن" },
  "Creating backup…": { so: "Backup ayaa la sameynayaa…", ar: "جارٍ إنشاء النسخة الاحتياطية…" },
  "Backup created.": { so: "Backup waa la sameeyay.", ar: "تم إنشاء النسخة الاحتياطية." },
  "Could not create a backup.": {
    so: "Backup lama sameyn karin.",
    ar: "تعذر إنشاء نسخة احتياطية.",
  },
  "Could not load backups.": {
    so: "Backup-yada lama soo dejin karin.",
    ar: "تعذر تحميل النسخ الاحتياطية.",
  },
  "Loading backups…": {
    so: "Backup-yada ayaa la soo dejinayaa…",
    ar: "جارٍ تحميل النسخ الاحتياطية…",
  },
  "No backups yet. The first automatic backup is taken within an hour, or create one now.": {
    so: "Weli backup ma jiro. Backup-ga otomaatig ah ee ugu horreeya waxaa la qaataa saacad gudahood, ama hadda samee mid.",
    ar: "لا توجد نسخ احتياطية بعد. يتم أخذ أول نسخة احتياطية تلقائية خلال ساعة، أو أنشئ واحدة الآن.",
  },
  "Hourly backup": { so: "Backup saacadle ah", ar: "نسخة احتياطية كل ساعة" },
  "Before a large deletion": { so: "Ka hor tirtirid weyn", ar: "قبل حذف كبير" },
  "Manual backup": { so: "Backup gacanta lagu sameeyay", ar: "نسخة احتياطية يدوية" },
  "Before a restore": { so: "Ka hor soo celin", ar: "قبل الاستعادة" },
  "Version {version}": { so: "Nooca {version}", ar: "الإصدار {version}" },
  "Restore this backup?": {
    so: "Backup-gan ma soo celinaysaa?",
    ar: "هل تريد استعادة هذه النسخة؟",
  },
  "Restoring replaces all current data with this backup. A backup of the current data is taken first, so you can undo the restore.":
    {
      so: "Soo celintu waxay beddeshaa dhammaan xogta hadda jirta backup-gan. Marka hore backup cusub ayaa laga qaataa xogta hadda jirta, si aad dib ugu noqon karto soo celinta.",
      ar: "الاستعادة تستبدل جميع البيانات الحالية بهذه النسخة. يتم أولًا أخذ نسخة احتياطية من البيانات الحالية، حتى تتمكن من التراجع عن الاستعادة.",
    },
  "Yes, restore this backup": { so: "Haa, soo celi backup-gan", ar: "نعم، استعد هذه النسخة" },
  "Restoring…": { so: "Waa la soo celinayaa…", ar: "جارٍ الاستعادة…" },
  "Backup restored. The school data now matches the backup.": {
    so: "Backup waa la soo celiyay. Xogta dugsiga hadda waxay la mid tahay backup-ga.",
    ar: "تمت استعادة النسخة الاحتياطية. بيانات المدرسة الآن مطابقة للنسخة.",
  },
  "Could not restore this backup.": {
    so: "Backup-gan lama soo celin karin.",
    ar: "تعذرت استعادة هذه النسخة.",
  },
  "Restore from a backup file": {
    so: "Ka soo celi file backup ah",
    ar: "الاستعادة من ملف نسخة احتياطية",
  },
  "Choose a backup file (.json) you downloaded before.": {
    so: "Dooro file backup (.json) ah oo aad hore u soo dejisay.",
    ar: "اختر ملف نسخة احتياطية (.json) قمت بتنزيله من قبل.",
  },
  "Restore from file": { so: "Ka soo celi file", ar: "استعادة من ملف" },
  "The backup file is not valid.": {
    so: "File-ka backup waa khalad.",
    ar: "ملف النسخة الاحتياطية غير صالح.",
  },
  "This backup belongs to a different school.": {
    so: "Backup-gani wuxuu leeyahay dugsi kale.",
    ar: "هذه النسخة الاحتياطية تخص مدرسة أخرى.",
  },
  "Could not download the backup.": {
    so: "Backup lama soo dejin karin.",
    ar: "تعذر تنزيل النسخة الاحتياطية.",
  },
  "{count} exam result SMS queued.": {
    so: "{count} SMS oo natiijo imtixaan ah ayaa safka la geliyay.",
    ar: "تمت إضافة {count} رسالة نصية لنتائج الامتحانات إلى القائمة.",
  },
  "These exam result SMS are already queued.": {
    so: "SMS-yadan natiijada imtixaanka hore ayaa safka loo geliyay.",
    ar: "رسائل نتائج الامتحانات هذه موجودة بالفعل في القائمة.",
  },
  "{count} student(s) have no phone number.": {
    so: "{count} arday ma laha telefoon.",
    ar: "{count} من الطلاب ليس لديهم رقم هاتف.",
  },
  "Could not queue exam result SMS.": {
    so: "SMS-ka natiijada imtixaanka lama gelin safka.",
    ar: "تعذرت إضافة رسائل نتائج الامتحانات إلى القائمة.",
  },
  "{count} invoice reminder SMS queued.": {
    so: "{count} SMS oo xasuusin lacag ah ayaa safka la geliyay.",
    ar: "تمت إضافة {count} رسالة نصية لتذكير الفواتير إلى القائمة.",
  },
  "These invoice reminders are already queued for this month.": {
    so: "Xasuusintan lacagta bishan hore ayaa safka loo geliyay.",
    ar: "تذكيرات الفواتير هذه موجودة بالفعل في القائمة لهذا الشهر.",
  },
  "{count} guardian(s) have no phone number.": {
    so: "{count} waalid ma laha telefoon.",
    ar: "{count} من أولياء الأمور ليس لديهم رقم هاتف.",
  },
  "Could not queue invoice reminders.": {
    so: "Xasuusinta lacagta lama gelin safka.",
    ar: "تعذرت إضافة تذكيرات الفواتير إلى القائمة.",
  },
  "Send absence, exam result and invoice messages by SMS by themselves, using an old Android phone as the gateway (textbee). Turn it off to keep sending by hand in WhatsApp.":
    {
      so: "Fariimaha maqnaanshaha, natiijada imtixaanka iyo lacagta SMS iskood ugu dir, adoo isticmaalaya telefoon Android oo duug ah (textbee). Demi haddii aad rabto inaad gacanta ku dirto WhatsApp.",
      ar: "أرسل رسائل الغياب ونتائج الامتحانات والفواتير عبر الرسائل النصية تلقائيًا، باستخدام هاتف أندرويد قديم كبوابة (textbee). أوقفها للاستمرار في الإرسال يدويًا عبر واتساب.",
    },
  // ---- Phase 37: madrasa fully Arabic — every label/status/header ----
  Partial: { so: "Qayb ahaan la bixiyay", ar: "جزئي" },
  Cash: { so: "Kaash", ar: "نقداً" },
  Bank: { so: "Bangiga", ar: "بنك" },
  Others: { so: "Kuwa kale", ar: "أخرى" },
  None: { so: "Midna", ar: "لا شيء" },
  Half: { so: "Bar", ar: "نصف" },
  Free: { so: "Bilaash", ar: "مجاني" },
  Community: { so: "Bulsho", ar: "مجتمع" },
  Individual: { so: "Qof", ar: "فرد" },
  Company: { so: "Shirkad", ar: "شركة" },
  Absence: { so: "Maqnaansho", ar: "غياب" },
  Discipline: { so: "Anshax", ar: "انضباط" },
  open: { so: "Furan", ar: "مفتوح" },
  resolved: { so: "La xalliyay", ar: "تم الحل" },
  Cancelled: { so: "La joojiyay", ar: "ملغي" },
  Term: { so: "Teeram", ar: "فصل دراسي" },
  Yearly: { so: "Sanad kasta", ar: "سنوي" },
  "Employee Advance": { so: "Hormarinta shaqaalaha", ar: "تقديم الموظف" },
  Dividends: { so: "Saami-qaybsi", ar: "أرباح موزعة" },
  "Customer Advance": { so: "Hormarinta macmiilka", ar: "تقديم العميل" },
  "Add sponsor": { so: "Ku dar kafiil", ar: "إضافة كفيل" },
  "All genders": { so: "Dhammaan jinsiyada", ar: "كل الجنسين" },
  "All methods": { so: "Dhammaan hababka", ar: "كل الطرق" },
  "All scholarships": { so: "Dhammaan deeqaha waxbarasho", ar: "كل المنح" },
  "Batch invoices": { so: "Qaansheegyo badan", ar: "فواتير جماعية" },
  "By class (invoice totals)": {
    so: "Fasal ahaan (wadarta qaansheegyada)",
    ar: "حسب الفصل (مجاميع الفواتير)",
  },
  "By payment method": { so: "Habka lacag-bixinta ahaan", ar: "حسب طريقة الدفع" },
  "By service / item (before discount and tax)": {
    so: "Adeeg / shay ahaan (ka hor dhimista iyo canshuurta)",
    ar: "حسب الخدمة / البند (قبل الخصم والضريبة)",
  },
  Check: { so: "Hubi", ar: "تحقق" },
  "Choose a student": { so: "Dooro arday", ar: "اختر طالباً" },
  "Choose a student to see their records.": {
    so: "Dooro arday si aad u aragto diiwaankiisa.",
    ar: "اختر طالباً لعرض سجلاته.",
  },
  "Choose a student…": { so: "Dooro arday…", ar: "اختر طالباً…" },
  "Choose a supplier.": { so: "Dooro alaab-qaybiye.", ar: "اختر مورّداً." },
  "Collected (recorded)": { so: "La ururiyay (la diiwaan geliyay)", ar: "المحصّل (المسجل)" },
  Count: { so: "Tirada", ar: "العدد" },
  "Daabac rasiidhka": { so: "Daabac rasiidhka", ar: "طباعة الإيصال" },
  "Delete this sponsor?": { so: "Ma tirtirtaa kafiilkan?", ar: "هل تريد حذف هذا الكفيل؟" },
  Description: { so: "Sharaxaadda", ar: "الوصف" },
  "Discard this invoice? Your changes will be lost.": {
    so: "Ma tuurtaa qaansheegtan? Isbeddelladaadu way lumin doonaan.",
    ar: "هل تريد تجاهل هذه الفاتورة؟ ستفقد تغييراتك.",
  },
  "Drag and drop the result sheet here": {
    so: "Warqadda natiijada halkan ku soo jiid oo ku rid",
    ar: "اسحب ورقة النتائج وأفلتها هنا",
  },
  "Enter who the dividend is for.": {
    so: "Geli qofka saami-qaybsigu u socdo.",
    ar: "أدخل لمن هذه الأرباح الموزعة.",
  },
  "Exam created": { so: "Imtixaanka waa la sameeyay", ar: "تم إنشاء الامتحان" },
  "Exam name": { so: "Magaca imtixaanka", ar: "اسم الامتحان" },
  Fees: { so: "Lacagaha", ar: "الرسوم" },
  "Fill in all exam fields.": {
    so: "Buuxi dhammaan meelaha imtixaanka.",
    ar: "املأ جميع حقول الامتحان.",
  },
  "Filter by gender": { so: "Ku kala saar jinsiga", ar: "التصفية حسب الجنس" },
  "Filter by method": { so: "Ku kala saar habka", ar: "التصفية حسب الطريقة" },
  "Filter by scholarship": {
    so: "Ku kala saar deeqda waxbarasho",
    ar: "التصفية حسب المنحة",
  },
  For: { so: "U socda", ar: "لـ" },
  ID: { so: "Aqoonsiga", ar: "الرقم" },
  "Import method": { so: "Habka soo gelinta", ar: "طريقة الاستيراد" },
  "Invoice Date": { so: "Taariikhda qaansheegta", ar: "تاريخ الفاتورة" },
  "Invoice deleted": { so: "Qaansheegta waa la tirtiray", ar: "تم حذف الفاتورة" },
  "Invoice details": { so: "Faahfaahinta qaansheegta", ar: "تفاصيل الفاتورة" },
  "Invoice not found": { so: "Qaansheegta lama helin", ar: "الفاتورة غير موجودة" },
  "Invoiced amount": { so: "Qaddarka la qaansheegay", ar: "المبلغ المفوتر" },
  "Invoices issued": { so: "Qaansheegyada la soo saaray", ar: "الفواتير الصادرة" },
  Location: { so: "Goobta", ar: "الموقع" },
  "Marks saved": { so: "Dhibcaha waa la kaydiyay", ar: "تم حفظ الدرجات" },
  "Max marks": { so: "Dhibcaha ugu badan", ar: "الدرجة القصوى" },
  "Maximum marks must be more than 0.": {
    so: "Dhibcaha ugu badan waa inay ka badnaadaan 0.",
    ar: "يجب أن تكون الدرجة القصوى أكبر من 0.",
  },
  "Mulkiilaha guriga": { so: "Mulkiilaha guriga", ar: "صاحب المنزل" },
  "New exam": { so: "Imtixaan cusub", ar: "امتحان جديد" },
  "No attendance recorded.": {
    so: "Xaadiris lama diiwaan gelin.",
    ar: "لم يتم تسجيل حضور.",
  },
  "No bus": { so: "Bas ma jiro", ar: "لا حافلة" },
  "No exams yet. Create one above.": {
    so: "Imtixaanno weli ma jiraan. Kor ka samee mid.",
    ar: "لا توجد امتحانات بعد. أنشئ واحداً أعلاه.",
  },
  "No invoices yet.": { so: "Qaansheegyo weli ma jiraan.", ar: "لا توجد فواتير بعد." },
  "No invoices.": { so: "Qaansheegyo ma jiraan.", ar: "لا توجد فواتير." },
  "No other payments recorded.": {
    so: "Lacag-bixinno kale lama diiwaan gelin.",
    ar: "لم يتم تسجيل مدفوعات أخرى.",
  },
  "No payments in this range.": {
    so: "Lacag-bixinno ma jiraan muddadan.",
    ar: "لا توجد مدفوعات في هذه الفترة.",
  },
  "No payments recorded for this invoice.": {
    so: "Qaansheegtan lacag-bixin looma diiwaan gelin.",
    ar: "لم يتم تسجيل مدفوعات لهذه الفاتورة.",
  },
  "No payments recorded.": {
    so: "Lacag-bixinno lama diiwaan gelin.",
    ar: "لم يتم تسجيل مدفوعات.",
  },
  "No sponsor": { so: "Kafiil ma jiro", ar: "لا كفيل" },
  "No suppliers yet.": { so: "Alaab-qaybiyeyaal weli ma jiraan.", ar: "لا يوجد مورّدون بعد." },
  "No.": { so: "Lambarka", ar: "الرقم" },
  "Nothing was created — every student already has this invoice for the month.": {
    so: "Waxba lama abuurin — arday kastaa hore ayuu u leeyahay qaansheegtan bishan.",
    ar: "لم يتم إنشاء شيء — كل طالب لديه هذه الفاتورة لهذا الشهر من قبل.",
  },
  Number: { so: "Lambarka", ar: "الرقم" },
  "On the sheet": { so: "Warqadda ku qoran", ar: "في الورقة" },
  Ordered: { so: "La dalbaday", ar: "تم الطلب" },
  "Other payment": { so: "Lacag-bixin kale", ar: "دفعة أخرى" },
  "Paid to": { so: "Loo bixiyay", ar: "دُفع إلى" },
  "Payment record deleted": {
    so: "Diiwaanka lacag-bixinta waa la tirtiray",
    ar: "تم حذف سجل الدفعة",
  },
  "Payment recorded": { so: "Lacag-bixinta waa la diiwaan geliyay", ar: "تم تسجيل الدفعة" },
  Payments: { so: "Lacag-bixinno", ar: "المدفوعات" },
  "Payments recorded": { so: "Lacag-bixinnada la diiwaan geliyay", ar: "المدفوعات المسجلة" },
  "Please fix the highlighted problems.": {
    so: "Fadlan hagaaji dhibaatooyinka la calaamadeeyay.",
    ar: "يرجى إصلاح المشكلات المميزة.",
  },
  "Qaddarka la Bixiyey": { so: "Qaddarka la Bixiyey", ar: "المبلغ المدفوع" },
  Qty: { so: "Tirada", ar: "الكمية" },
  "Reading the result sheet…": {
    so: "Warqadda natiijada waa la akhrinayaa…",
    ar: "جارٍ قراءة ورقة النتائج…",
  },
  Received: { so: "La helay", ar: "تم الاستلام" },
  "Record a payment": { so: "Diiwaan geli lacag-bixin", ar: "تسجيل دفعة" },
  "Record payment": { so: "Diiwaan geli lacag-bixin", ar: "تسجيل دفعة" },
  Ref: { so: "Tixraac", ar: "المرجع" },
  Reference: { so: "Tixraaca", ar: "المرجع" },
  "Required Date": { so: "Taariikhda loo baahan yahay", ar: "تاريخ الاستحقاق" },
  "Search class, date or student": {
    so: "Raadi fasal, taariikh ama arday",
    ar: "ابحث عن فصل أو تاريخ أو طالب",
  },
  "Search name, guardian or phone": {
    so: "Raadi magac, waalid ama telefoon",
    ar: "ابحث عن اسم أو ولي أمر أو هاتف",
  },
  "Search sponsor name or phone": {
    so: "Raadi magaca kafiilka ama telefoon",
    ar: "ابحث عن اسم الكفيل أو الهاتف",
  },
  "Search student by name, guardian, admission no. or phone": {
    so: "Raadi arday magac, waalid, lambar diiwaan ama telefoon",
    ar: "ابحث عن طالب بالاسم أو ولي الأمر أو رقم القبول أو الهاتف",
  },
  "Search student or guardian": {
    so: "Raadi arday ama waalid",
    ar: "ابحث عن طالب أو ولي أمر",
  },
  "Search student or invoice no.": {
    so: "Raadi arday ama lambar qaansheeg",
    ar: "ابحث عن طالب أو رقم فاتورة",
  },
  "Search student, invoice no. or payment no.": {
    so: "Raadi arday, lambar qaansheeg ama lambar lacag-bixin",
    ar: "ابحث عن طالب أو رقم فاتورة أو رقم دفعة",
  },
  "Select an exam to enter or view marks.": {
    so: "Dooro imtixaan si aad u geliso ama u aragto dhibcaha.",
    ar: "اختر امتحاناً لإدخال الدرجات أو عرضها.",
  },
  "Shaabadda Dugsiga": { so: "Shaabadda Dugsiga", ar: "ختم المدرسة" },
  "Some invoices in this batch already have payments, so it can't be deleted.": {
    so: "Qaansheegyada qaar ee kooxdan hore ayaa lacag loogu bixiyay, sidaas darteed lama tirtiri karo.",
    ar: "بعض فواتير هذه الدفعة لديها مدفوعات من قبل، فلا يمكن حذفها.",
  },
  "Sponsor added": { so: "Kafiilka waa la ku daray", ar: "تمت إضافة الكفيل" },
  "Sponsor name and phone are required.": {
    so: "Magaca kafiilka iyo telefoonku waa loo baahan yahay.",
    ar: "اسم الكفيل والهاتف مطلوبان.",
  },
  "Student added": { so: "Ardayga waa la ku daray", ar: "تمت إضافة الطالب" },
  "Student in system": { so: "Ardayga nidaamka ku jira", ar: "الطالب في النظام" },
  "Student updated": { so: "Ardayga waa la cusboonaysiiyay", ar: "تم تحديث الطالب" },
  "Sub Total": { so: "Wadarta hoose", ar: "المجموع الفرعي" },
  Supplier: { so: "Alaab-qaybiye", ar: "المورّد" },
  "Supplier balances": { so: "Haraaga alaab-qaybiyeyaasha", ar: "أرصدة المورّدين" },
  "Taleefanka dugsiga": { so: "Taleefanka dugsiga", ar: "هاتف المدرسة" },
  Tax: { so: "Canshuurta", ar: "الضريبة" },
  "Tax %": { so: "Canshuurta %", ar: "الضريبة %" },
  "The invoice for this payment no longer exists.": {
    so: "Qaansheegta lacag-bixintan mar dambe ma jirto.",
    ar: "فاتورة هذه الدفعة لم تعد موجودة.",
  },
  "There are no marks to save.": {
    so: "Dhibco la kaydiyaa ma jiraan.",
    ar: "لا توجد درجات لحفظها.",
  },
  "This can take up to a minute.": {
    so: "Tani waxay qaadan kartaa ilaa daqiiqad.",
    ar: "قد يستغرق هذا حتى دقيقة.",
  },
  "This invoice has payments recorded. Delete those payments first.": {
    so: "Qaansheegtan lacag-bixinno ayaa loo diiwaan geliyay. Marka hore tirtir lacag-bixinnadaas.",
    ar: "هذه الفاتورة لديها مدفوعات مسجلة. احذف تلك المدفوعات أولاً.",
  },
  "To pay": { so: "La bixinayo", ar: "المستحق" },
  "Unit Price": { so: "Qiimaha cutubka", ar: "سعر الوحدة" },
  "Upload a CSV file with the marks": {
    so: "Soo geli file CSV ah oo dhibcaha leh",
    ar: "ارفع ملف CSV فيه الدرجات",
  },
  "Uploaded result sheet": {
    so: "Warqadda natiijada la soo geliyay",
    ar: "ورقة النتائج المرفوعة",
  },
  "e.g. E-Dahab/Zaad transaction ID or receipt no.": {
    so: "tusaale aqoonsiga macaamilka E-Dahab/Zaad ama lambar rasiidh",
    ar: "مثال: رقم معاملة eDahab/Zaad أو رقم الإيصال",
  },
  "e.g. Grade 10": { so: "tusaale Fasalka 10", ar: "مثال: الصف 10" },
  "e.g. History": { so: "tusaale Taariikh", ar: "مثال: التاريخ" },
  "e.g. Midterm": { so: "tusaale Dhexe", ar: "مثال: منتصف الفصل" },
  "e.g. School owner": { so: "tusaale Mulkiilaha dugsiga", ar: "مثال: صاحب المدرسة" },
  "— Choose student —": { so: "— Dooro arday —", ar: "— اختر طالباً —" },
  "— Custom —": { so: "— Gaar ah —", ar: "— مخصص —" },

  "Print receipt {number}": { so: "Daabac rasiidhka {number}", ar: "طباعة الإيصال {number}" },
  "Rasiidka Lacag Bixinta": { so: "Rasiidka Lacag Bixinta", ar: "إيصال الدفع" },
  "Magaca Ardayga": { so: "Magaca Ardayga", ar: "اسم الطالب" },
  "Aqoonsiga (ID)": { so: "Aqoonsiga (ID)", ar: "الرقم" },
  Fasalka: { so: "Fasalka", ar: "الفصل" },
  Bisha: { so: "Bisha", ar: "الشهر" },
  "Taariikhda Bixinta": { so: "Taariikhda Bixinta", ar: "تاريخ الدفع" },
  Xaaladda: { so: "Xaaladda", ar: "الحالة" },
  Hadhaaga: { so: "Hadhaaga", ar: "الرصيد المتبقي" },
  "Saxeexa Maamulka": { so: "Saxeexa Maamulka", ar: "توقيع الإدارة" },
  "End of Day": { so: "Dhammaadka Maalinta", ar: "نهاية اليوم" },
  "End of Month": { so: "Dhammaadka Bisha", ar: "نهاية الشهر" },
  "Sales Summary": { so: "Koobidda Iibka", ar: "ملخص المبيعات" },
  "Payments Detail": { so: "Faahfaahinta Lacag-bixinnada", ar: "تفاصيل المدفوعات" },
  Sponsors: { so: "Kafiillada", ar: "الكفلاء" },
  "Students, sponsors and classes.": {
    so: "Ardayda, kafiillada iyo fasallada.",
    ar: "الطلاب والكفلاء والفصول.",
  },
  "Create an exam, then enter marks for each student.": {
    so: "Samee imtixaan, kadibna geli dhibcaha arday kasta.",
    ar: "أنشئ امتحاناً، ثم أدخل درجات كل طالب.",
  },
  "Create at least one class in Settings before registering a student.": {
    so: "Marka hore hal fasal ka samee Dejinta ka hor inta aadan arday diiwaan gelin.",
    ar: "أنشئ فصلاً واحداً على الأقل في الإعدادات قبل تسجيل طالب.",
  },
  "Add student": { so: "Ku dar arday", ar: "إضافة طالب" },
  "Edit student": { so: "Beddel ardayga", ar: "تعديل الطالب" },
  "Add a class in Settings before adding students.": {
    so: "Fasal ka ku dar Dejinta ka hor inta aadan arday ku darin.",
    ar: "أضف فصلاً في الإعدادات قبل إضافة الطلاب.",
  },
  "Students ({shown} of {total})": {
    so: "Ardayda ({shown} ka mid ah {total})",
    ar: "الطلاب ({shown} من {total})",
  },
  "Full name, class, guardian name and phone are required.": {
    so: "Magaca oo buuxa, fasalka, magaca waalidka iyo telefoonku waa loo baahan yahay.",
    ar: "الاسم الكامل والفصل واسم ولي الأمر والهاتف مطلوبة.",
  },
  "This sponsor supports {count} student(s). Remove them from those students first.": {
    so: "Kafiilkani wuxuu taageeraa {count} arday. Marka hore ka saar ardaydaas.",
    ar: "هذا الكفيل يدعم {count} طالباً. أزله من أولئك الطلاب أولاً.",
  },
  "Sponsors ({count})": { so: "Kafiillada ({count})", ar: "الكفلاء ({count})" },
  "No sponsors match your search.": {
    so: "Kafiillo raadinataada la mid ah ma jiraan.",
    ar: "لا يوجد كفلاء يطابقون بحثك.",
  },
  "{count} student(s)": { so: "{count} arday", ar: "{count} طالباً" },
  "Sponsored students ({count})": {
    so: "Ardayda la kafaalo qaaday ({count})",
    ar: "الطلاب المكفولون ({count})",
  },
  "None yet. Assign this sponsor to a student in the student form.": {
    so: "Weli midna ma jiro. Kafiilkan u qoondee arday foomka ardayga.",
    ar: "لا أحد بعد. عيّن هذا الكفيل لطالب في نموذج الطالب.",
  },
  "Manage classes": { so: "Maaree fasallada", ar: "إدارة الفصول" },
  "Classes ({count})": { so: "Fasallada ({count})", ar: "الفصول ({count})" },
  "{count} students · {male} male · {female} female": {
    so: "{count} arday · {male} wiil · {female} gabdho",
    ar: "{count} طالباً · {male} ذكر · {female} أنثى",
  },
  "Exams ({count})": { so: "Imtixaannada ({count})", ar: "الامتحانات ({count})" },
  "out of {max} · {count} marks entered": {
    so: "ka mid ah {max} · {count} dhibcood la geliyay",
    ar: "من {max} · تم إدخال {count} درجة",
  },
  "out of {max}": { so: "ka mid ah {max}", ar: "من {max}" },
  "Create exam": { so: "Samee imtixaan", ar: "إنشاء امتحان" },
  "{name}: marks must be between 0 and {max}.": {
    so: "{name}: dhibcuhu waa inay u dhexeeyaan 0 iyo {max}.",
    ar: "{name}: يجب أن تكون الدرجات بين 0 و{max}.",
  },
  'Delete exam "{name}" and all its marks?': {
    so: 'Ma tirtirtaa imtixaanka "{name}" iyo dhammaan dhibcihiisa?',
    ar: 'هل تريد حذف الامتحان "{name}" وكل درجاته؟',
  },
  "Import Results": { so: "Soo geli Natiijooyinka", ar: "استيراد النتائج" },
  "Delete exam": { so: "Tirtir imtixaanka", ar: "حذف الامتحان" },
  "Class average {avg}%": { so: "Celceliska fasalka {avg}%", ar: "متوسط الفصل {avg}%" },
  "Absent {count} days in a row ({dates})": {
    so: "Maqnaa {count} maalmood oo isku xigta ({dates})",
    ar: "غائب {count} أيام متتالية ({dates})",
  },
  "Attendance {pct}%": { so: "Xaadiriska {pct}%", ar: "الحضور {pct}%" },
  "{count} open case(s)": { so: "{count} kiis oo furan", ar: "{count} حالة مفتوحة" },
  "Scholarship:": { so: "Deeqda waxbarasho:", ar: "المنحة:" },
  "Admission No": { so: "Lambarka Diiwaanka", ar: "رقم القبول" },

  "This sponsor supports {count} student(s). Remove the sponsor from those students first.": {
    so: "Kafiilkani wuxuu taageeraa {count} arday. Marka hore kafiilka ka saar ardaydaas.",
    ar: "هذا الكفيل يدعم {count} طالباً. أزل الكفيل من أولئك الطلاب أولاً.",
  },
  "None yet. Assign this sponsor when adding or editing a student.": {
    so: "Weli midna ma jiro. Kafiilkan qoondee marka aad arday ku darayso ama beddelayso.",
    ar: "لا أحد بعد. عيّن هذا الكفيل عند إضافة طالب أو تعديله.",
  },

  "Could not load announcements.": {
    so: "Ogeysiisyada lama soo dejin karin.",
    ar: "تعذر تحميل الإعلانات.",
  },
  "Could not publish.": { so: "Lama daabici karin.", ar: "تعذر النشر." },
  "Could not delete.": { so: "Lama tirtiri karin.", ar: "تعذر الحذف." },
  "Could not load mobile money.": {
    so: "Lacagta moobilka lama soo dejin karin.",
    ar: "تعذر تحميل الأموال عبر الهاتف.",
  },
  "Could not create the phone code.": {
    so: "Koodhka telefoonka lama abuuri karin.",
    ar: "تعذر إنشاء رمز الهاتف.",
  },
  "Could not revoke the phone.": { so: "Telefoonka lama joojin karin.", ar: "تعذر إلغاء الهاتف." },
  "Could not confirm.": { so: "Lama xaqiijin karin.", ar: "تعذر التأكيد." },
  "Could not ignore.": { so: "Lama iska indho tiri karin.", ar: "تعذر التجاهل." },
  "Could not save the category.": { so: "Qaybta lama kaydin karin.", ar: "تعذر حفظ الفئة." },
  "Could not save.": { so: "Lama kaydin karin.", ar: "تعذر الحفظ." },
  "Could not classify.": { so: "Lama kala saari karin.", ar: "تعذر التصنيف." },
  "Could not dismiss.": { so: "Lama tuuri karin.", ar: "تعذر الرفض." },
  "Could not save the payee.": {
    so: "Qofka la siinayo lama kaydin karin.",
    ar: "تعذر حفظ المستلم.",
  },
  "Could not remove the payee.": {
    so: "Qofka la siinayo lama saari karin.",
    ar: "تعذر إزالة المستلم.",
  },
  "Something went wrong.": { so: "Wax baa khaldamay.", ar: "حدث خطأ ما." },
  "Your session ended. Sign in again — unsaved changes are kept on this device.": {
    so: "Fadhigaagu wuu dhammaaday. Mar kale gal — isbeddellada aan la kaydin waa ku jiraan aaladdan.",
    ar: "انتهت جلستك. سجّل الدخول مرة أخرى — التغييرات غير المحفوظة محفوظة على هذا الجهاز.",
  },
  "Not allowed.": { so: "Lama oggola.", ar: "غير مسموح." },

  "What a parent would see for their child.": {
    so: "Waxa waalidku u arki lahaa ilmihiisa.",
    ar: "ما يراه ولي الأمر لطفله.",
  },
  "Parent portal: this account can only view the child records linked by the school administrator.":
    {
      so: "Bogga waalidka: akoonkani wuxuu arki karaa oo keliya diiwaanka ilmaha ee maamulku isku xidhay.",
      ar: "بوابة ولي الأمر: هذا الحساب يعرض فقط سجلات الطفل التي ربطتها الإدارة.",
    },
  "Parent portal preview. A school administrator can invite a parent and link the account to one or more students.":
    {
      so: "Hordhaca bogga waalidka. Maamulku wuu casuumi karaa waalid oo akoonka ku xidhi karaa hal arday ama ka badan.",
      ar: "معاينة بوابة ولي الأمر. يمكن للإدارة دعوة ولي أمر وربط الحساب بطالب واحد أو أكثر.",
    },
  "Selected:": { so: "La doortay:", ar: "المحدد:" },
  Clear: { so: "Nadiifi", ar: "مسح" },
  "Balance due": { so: "Haraaga la bixinayo", ar: "الرصيد المستحق" },
  "Record payments made by Cash, E-Dahab, Zaad, Bank or Others.": {
    so: "Diiwaan geli lacag-bixinnada Kaash, E-Dahab, Zaad, Bangi ama kuwa kale.",
    ar: "سجّل المدفوعات نقداً أو eDahab أو Zaad أو بنك أو أخرى.",
  },
  "Built from the invoices and payment records in this app.": {
    so: "Waxaa laga sameeyay qaansheegyada iyo diiwaanka lacag-bixinta ee abkan.",
    ar: "مبني من الفواتير وسجلات المدفوعات في هذا التطبيق.",
  },
  "e.g. Lacag Bille": { so: "tusaale Lacag Bille", ar: "مثال: الرسوم الشهرية" },
  "e.g. Transport": { so: "tusaale Gaadiid", ar: "مثال: النقل" },
  "Class / Bus": { so: "Fasalka / Baska", ar: "الفصل / الحافلة" },

  item: { so: "shay", ar: "بند" },

  "Import results": { so: "Soo geli natiijooyinka", ar: "استيراد النتائج" },
  "CSV file": { so: "File CSV ah", ar: "ملف CSV" },
  "Photo (OCR)": { so: "Sawir (OCR)", ar: "صورة (OCR)" },
  "Download the template — every student in {className} is already listed. Fill in the marks column, save the file, and upload it here. No API key needed, and the marks are exact.":
    {
      so: "Soo deji template-ka — arday kasta oo {className} ku jira hore ayaa loo qoray. Buuxi tiirka dhibcaha, kaydi file-ka, halkan ku soo geli. API key looma baahna, dhibcuhuna waa sax.",
      ar: "نزّل القالب — كل طالب في {className} مدرج من قبل. املأ عمود الدرجات، احفظ الملف، وارفعه هنا. لا حاجة لمفتاح API، والدرجات دقيقة.",
    },
  "Choose CSV file": { so: "Dooro file CSV ah", ar: "اختر ملف CSV" },
  "Columns: admissionNo, name, marks. Rows with an empty marks cell are skipped.": {
    so: "Tiirarka: admissionNo, name, marks. Safafka unugga dhibcuhu madhan yahay waa la dhaafaa.",
    ar: "الأعمدة: admissionNo, name, marks. يتم تخطي الصفوف ذات خلية الدرجات الفارغة.",
  },
  "JPG, PNG or PDF · up to 6 MB. A straight, well-lit photo works best.": {
    so: "JPG, PNG ama PDF · ilaa 6 MB. Sawir toosan oo iftiin fiican leh ayaa ugu wanaagsan.",
    ar: "JPG أو PNG أو PDF · حتى 6 ميغابايت. الصورة المستقيمة جيدة الإضاءة تعمل بشكل أفضل.",
  },
  "Choose file": { so: "Dooro file", ar: "اختر ملفاً" },
  "Marks come straight from your file — no automatic reading. Nothing is saved until you review and confirm the marks.":
    {
      so: "Dhibcuhu waxay si toos ah uga yimaadaan file-kaaga — akhris otomaatig ah ma jiro. Waxba lama kaydinayo ilaa aad dib u eegto oo xaqiijiso dhibcaha.",
      ar: "تأتي الدرجات مباشرة من ملفك — لا قراءة تلقائية. لا يُحفظ شيء حتى تراجع الدرجات وتؤكدها.",
    },
  "The sheet is read automatically (OCR) and nothing is saved until you review and confirm the marks.":
    {
      so: "Warqadda si otomaatig ah ayaa loo akhriyaa (OCR) waxbana lama kaydinayo ilaa aad dib u eegto oo xaqiijiso dhibcaha.",
      ar: "تُقرأ الورقة تلقائياً (OCR) ولا يُحفظ شيء حتى تراجع الدرجات وتؤكدها.",
    },
  "{count} rows read": { so: "{count} saf oo la akhriyay", ar: "تمت قراءة {count} صفاً" },
  "{count} ready": { so: "{count} diyaar ah", ar: "{count} جاهز" },
  "{count} need fixing": { so: "{count} u baahan hagaajin", ar: "{count} يحتاج إصلاحاً" },
  "{count} unmatched": { so: "{count} aan la waafajin", ar: "{count} غير مطابق" },
  "Check every mark before saving. Nothing is saved until you confirm below.": {
    so: "Hubi dhibic kasta ka hor kaydinta. Waxba lama kaydinayo ilaa aad hoos ku xaqiijiso.",
    ar: "تحقق من كل درجة قبل الحفظ. لا يُحفظ شيء حتى تؤكد أدناه.",
  },
  "Automatic reading can misread handwriting. Check every mark against the document before saving.":
    {
      so: "Akhriska otomaatig ah wuu khaldi karaa qoraalka gacanta. Hubi dhibic kasta adigoo barbar dhigaya dukumeentiga ka hor kaydinta.",
      ar: "قد تخطئ القراءة التلقائية في خط اليد. تحقق من كل درجة مقابل المستند قبل الحفظ.",
    },
  "Hide document": { so: "Qari dukumeentiga", ar: "إخفاء المستند" },
  "Show document": { so: "Muuji dukumeentiga", ar: "عرض المستند" },
  "Marks typed by the teacher — no automatic reading.": {
    so: "Dhibcaha macallinku qoray — akhris otomaatig ah ma jiro.",
    ar: "درجات كتبها المعلم — لا قراءة تلقائية.",
  },
  "Show only rows that need attention": {
    so: "Muuji oo keliya safafka u baahan feejignaan",
    ar: "عرض الصفوف التي تحتاج انتباهاً فقط",
  },
  "Name on row {index}": { so: "Magaca safka {index}", ar: "الاسم في الصف {index}" },
  "Student ID on row {index}": {
    so: "Aqoonsiga ardayga safka {index}",
    ar: "رقم الطالب في الصف {index}",
  },
  "Student for row {index}": { so: "Ardayga safka {index}", ar: "الطالب للصف {index}" },
  "Marks for row {index}": { so: "Dhibcaha safka {index}", ar: "درجات الصف {index}" },
  "Remove row {index}": { so: "Ka saar safka {index}", ar: "إزالة الصف {index}" },
  Ready: { so: "Diyaar", ar: "جاهز" },
  "All rows were removed.": { so: "Dhammaan safafkii waa la saaray.", ar: "تمت إزالة كل الصفوف." },
  "No rows need attention.": {
    so: "Safaf u baahan feejignaan ma jiraan.",
    ar: "لا توجد صفوف تحتاج انتباهاً.",
  },
  "{count} student(s) in this class are not on the sheet; their marks stay as they are.": {
    so: "{count} arday oo fasalkan ku jira warqadda kuma jiraan; dhibcahoodu sidii hore ayay ahaanayaan.",
    ar: "{count} طالباً في هذا الفصل ليسوا في الورقة؛ تبقى درجاتهم كما هي.",
  },
  "Choose another file": { so: "Dooro file kale", ar: "اختر ملفاً آخر" },
  "Save Results ({count})": { so: "Kaydi Natiijooyinka ({count})", ar: "حفظ النتائج ({count})" },
  "No marks were found in this document. Try a clearer, straighter photo.": {
    so: "Dhibco lagama helin dukumeentigan. Isku day sawir ka cad oo ka toosan.",
    ar: "لم يتم العثور على درجات في هذا المستند. جرّب صورة أوضح وأكثر استقامة.",
  },
  "Upload a CSV file (ends with .csv).": {
    so: "Soo geli file CSV ah (ku dhammaada .csv).",
    ar: "ارفع ملف CSV (ينتهي بـ .csv).",
  },
  "The CSV is too large. Use one under 6 MB.": {
    so: "CSV-gu waa weyn yahay. Isticmaal mid ka yar 6 MB.",
    ar: "ملف CSV كبير جداً. استخدم ملفاً أقل من 6 ميغابايت.",
  },
  "The file could not be read.": { so: "File-ka lama akhrin karin.", ar: "تعذرت قراءة الملف." },
  "Could not read the document.": {
    so: "Dukumeentiga lama akhrin karin.",
    ar: "تعذرت قراءة المستند.",
  },
  "No marks were found in this file. Fill in the marks column and try again.": {
    so: "Dhibco lagama helin file-kan. Buuxi tiirka dhibcaha oo mar kale isku day.",
    ar: "لم يتم العثور على درجات في هذا الملف. املأ عمود الدرجات وحاول مرة أخرى.",
  },
  "{count} row(s) had no marks and were skipped.": {
    so: "{count} saf oo aan dhibco lahayn waa la dhaafay.",
    ar: "{count} صفاً بلا درجات تم تخطيه.",
  },
  "Fix the rows marked in red first.": {
    so: "Marka hore hagaaji safafka casaan ku calaamadsan.",
    ar: "أصلح الصفوف المميزة بالأحمر أولاً.",
  },
  "{count} mark(s) saved from the imported sheet": {
    so: "{count} dhibcood oo ka yimid warqadda la soo geliyay waa la kaydiyay",
    ar: "تم حفظ {count} درجة من الورقة المستوردة",
  },

  '"{name}" still has services. Delete them first.': {
    so: '"{name}" weli adeegyo ayay leedahay. Marka hore tirtir.',
    ar: '"{name}" ما زالت لديها خدمات. احذفها أولاً.',
  },
  "Price for {name} (now {price})": {
    so: "Qiimaha {name} (hadda {price})",
    ar: "سعر {name} (الآن {price})",
  },
  'Create {count} invoice(s) for "{itemName}"?': {
    so: 'Ma abuurtaa {count} qaansheeg oo "{itemName}" ah?',
    ar: 'هل تنشئ {count} فاتورة لـ "{itemName}"؟',
  },
  "{count} invoice(s) created": {
    so: "{count} qaansheeg oo la abuuray",
    ar: "تم إنشاء {count} فاتورة",
  },
  "Delete all {count} invoices in this batch?": {
    so: "Ma tirtirtaa dhammaan {count} qaansheeg ee kooxdan?",
    ar: "هل تحذف كل {count} فواتير في هذه الدفعة؟",
  },
  "Delete payment record {number}? The invoice balance will go back up.": {
    so: "Ma tirtirtaa diiwaanka lacag-bixinta {number}? Haraaga qaansheegtu kor ayuu u kacayaa.",
    ar: "هل تحذف سجل الدفعة {number}؟ سيعود رصيد الفاتورة إلى الارتفاع.",
  },
  "Edit {number}": { so: "Beddel {number}", ar: "تعديل {number}" },
  "Delete {number}": { so: "Tirtir {number}", ar: "حذف {number}" },
  "Payment {number} updated": {
    so: "Lacag-bixinta {number} waa la cusboonaysiiyay",
    ar: "تم تحديث الدفعة {number}",
  },
  "Delete payment record {number}?": {
    so: "Ma tirtirtaa diiwaanka lacag-bixinta {number}?",
    ar: "هل تحذف سجل الدفعة {number}؟",
  },
  "That is more than the {amount} owed to {name}.": {
    so: "Taasi waxay ka badan tahay {amount} ee {name} lagu leeyahay.",
    ar: "هذا أكثر من {amount} المستحقة لـ {name}.",
  },
  "Payment of {amount} recorded for {name}": {
    so: "Lacag-bixin {amount} ah oo {name} loo diiwaan geliyay",
    ar: "تم تسجيل دفعة {amount} لـ {name}",
  },
  "Invoice status updates automatically: Unpaid → Partial → Paid. Payments larger than the remaining balance are blocked.":
    {
      so: "Xaaladda qaansheegtu si otomaatig ah ayay isu cusboonaysiisaa: Lama bixin → Qayb ahaan → La bixiyay. Lacag-bixinno ka badan haraaga waa la xannibaa.",
      ar: "تتحدث حالة الفاتورة تلقائياً: غير مدفوع ← جزئي ← مدفوع. المدفوعات الأكبر من الرصيد المتبقي محظورة.",
    },
  "Advances and dividends are records only — no money is moved. An employee advance is taken from a future salary; a customer advance is money a family pays ahead.":
    {
      so: "Hormarinta iyo saami-qaybsigu waa diiwaan oo keliya — lacag lama dhaqaajiyo. Hormarinta shaqaalaha waxaa laga jaraa mushahar mustaqbal; hormarinta macmiilku waa lacag qoysku hore u bixiyo.",
      ar: "التقديمات والأرباح الموزعة سجلات فقط — لا تُنقل أموال. تقديم الموظف يُخصم من راتب مستقبلي؛ وتقديم العميل مال تدفعه الأسرة مقدماً.",
    },
  "Other payments ({count})": { so: "Lacag-bixinno kale ({count})", ar: "مدفوعات أخرى ({count})" },
  "Employee advances": { so: "Hormarinta shaqaalaha", ar: "تقديمات الموظفين" },
  "Customer advances": { so: "Hormarinta macaamiisha", ar: "تقديمات العملاء" },
  "Delete invoice {number}?": {
    so: "Ma tirtirtaa qaansheegta {number}?",
    ar: "هل تحذف الفاتورة {number}؟",
  },
  "Invoice {number}": { so: "Qaansheegta {number}", ar: "الفاتورة {number}" },
  "Invoice {number} updated": {
    so: "Qaansheegta {number} waa la cusboonaysiiyay",
    ar: "تم تحديث الفاتورة {number}",
  },
  "Invoice {number} saved": {
    so: "Qaansheegta {number} waa la kaydiyay",
    ar: "تم حفظ الفاتورة {number}",
  },
  "Remove line {index}": { so: "Ka saar safka {index}", ar: "إزالة البند {index}" },
  "This invoice does not exist (it may have been deleted).": {
    so: "Qaansheegtan ma jirto (waxaa laga yaabaa in la tirtiray).",
    ar: "هذه الفاتورة غير موجودة (ربما حُذفت).",
  },
  "Back to invoices": { so: "Ku noqo qaansheegyada", ar: "العودة إلى الفواتير" },
  "New Invoice": { so: "Qaansheeg cusub", ar: "فاتورة جديدة" },
  "Changes keep the same invoice number and payments.": {
    so: "Isbeddelladu waxay ilaalinayaan isla lambarka qaansheegta iyo lacag-bixinnada.",
    ar: "التغييرات تبقي رقم الفاتورة والمدفوعات نفسها.",
  },
  "Will be saved as {number}.": {
    so: "Waxaa loo kaydin doonaa {number}.",
    ar: "ستُحفظ برقم {number}.",
  },
  "Add services": { so: "Ku dar adeegyo", ar: "إضافة خدمات" },
  "Invoice Lines": { so: "Safafka qaansheegta", ar: "بنود الفاتورة" },
  "Line {index}": { so: "Safka {index}", ar: "البند {index}" },
  "Add Line": { so: "Ku dar saf", ar: "إضافة بند" },
  Discard: { so: "Tuur", ar: "تجاهل" },
  "Payments ({count})": { so: "Lacag-bixinno ({count})", ar: "المدفوعات ({count})" },
  "Invoices for school fees and services.": {
    so: "Qaansheegyo lacagta dugsiga iyo adeegyada.",
    ar: "فواتير رسوم المدرسة والخدمات.",
  },
  "All Invoices": { so: "Dhammaan qaansheegyada", ar: "كل الفواتير" },
  "Outstanding Invoices": { so: "Qaansheegyada hadhay", ar: "الفواتير المستحقة" },
  "{count} invoice(s)": { so: "{count} qaansheeg", ar: "{count} فاتورة" },
  "No outstanding invoices.": { so: "Qaansheegyo hadhay ma jiraan.", ar: "لا توجد فواتير مستحقة." },

  "{number} recorded: {amount} ({method}).": {
    so: "{number} waa la diiwaan geliyay: {amount} ({method}).",
    ar: "تم تسجيل {number}: {amount} ({method}).",
  },
  "Remaining balance {amount}.": { so: "Haraaga hadhay {amount}.", ar: "الرصيد المتبقي {amount}." },
  "Invoice is now Paid.": { so: "Qaansheegtu hadda waa la bixiyay.", ar: "الفاتورة مدفوعة الآن." },
  "This invoice is fully paid. No balance remains.": {
    so: "Qaansheegtan si buuxda ayaa loo bixiyay. Haraa ma jiro.",
    ar: "هذه الفاتورة مدفوعة بالكامل. لا يتبقى رصيد.",
  },
  "Choose an outstanding invoice": { so: "Dooro qaansheeg hadhay", ar: "اختر فاتورة مستحقة" },
  "No outstanding invoices": { so: "Qaansheegyo hadhay ma jiraan", ar: "لا توجد فواتير مستحقة" },
  "Maximum {amount}": { so: "Ugu badnaan {amount}", ar: "الحد الأقصى {amount}" },
  "Pay supplier": { so: "Bixi alaab-qeybiyaha", ar: "الدفع للمورد" },
  "SCHOOL MANAGEMENT": { so: "MAAMULKA DUGSIGA", ar: "إدارة المدرسة" },

  "Choose an invoice.": { so: "Dooro qaansheeg.", ar: "اختر فاتورة." },
  Unknown: { so: "Aan la aqoon", ar: "غير معروف" },

  "Mobile money": { so: "Lacagta moobilka", ar: "الأموال عبر الهاتف" },
  "School phone": { so: "Taleefanka dugsiga", ar: "هاتف المدرسة" },
  Zaad: { so: "Zaad", ar: "Zaad" },
  eDahab: { so: "eDahab", ar: "eDahab" },
  "EVC Plus": { so: "EVC Plus", ar: "EVC Plus" },

  Untitled: { so: "Aan cinwaan lahayn", ar: "بدون عنوان" },

  "Full waiver (100%)": { so: "Cafis buuxa (100%)", ar: "إعفاء كامل (100%)" },
  "No waiver (pays in full)": {
    so: "Cafis ma jiro (wuu bixinayaa oo dhan)",
    ar: "بدون إعفاء (يدفع كاملاً)",
  },
  "Half-fee waiver (50%)": { so: "Cafis badh lacagta (50%)", ar: "إعفاء نصف الرسوم (50%)" },
  "Scholarship is applied automatically: full waiver students are skipped, half-waiver students pay half, everyone else pays in full.":
    {
      so: "Deeqda waxbarasho si otomaatig ah ayaa loo dabaqaa: ardayda cafiska buuxa waa la dhaafaa, kuwa badhka cafiska leh badh ayay bixiyaan, inta kalena si buuxda ayay u bixiyaan.",
      ar: "تُطبق المنحة تلقائياً: يُعفى طلاب الإعفاء الكامل، ويدفع طلاب إعفاء النصف نصف الرسوم، ويدفع الباقون كاملاً.",
    },
  "{count} of {total} student(s) in this class will get an invoice of {amount}.": {
    so: "{count} ka mid ah {total} arday oo fasalkan ah waxay heli doonaan qaansheeg {amount} ah.",
    ar: "سيحصل {count} من {total} طالباً في هذا الفصل على فاتورة بقيمة {amount}.",
  },
  "{count} of {total} employee-sponsored student(s) will get an invoice of {amount} each.": {
    so: "{count} ka mid ah {total} arday oo shaqaale kafaalo qaaday waxay heli doonaan qaansheeg {amount} ah midkiiba.",
    ar: "سيحصل {count} من {total} طالباً مكفولاً من الموظفين على فاتورة بقيمة {amount} لكل واحد.",
  },
  "{count} already invoiced for this service this month — skipped.": {
    so: "{count} hore ayaa loogu qaansheegay adeeggan bishan — waa la dhaafay.",
    ar: "{count} صدرت لهم فاتورة لهذه الخدمة هذا الشهر من قبل — تم تخطيهم.",
  },
  "Show password": { so: "Muuji erayga sirta", ar: "إظهار كلمة المرور" },
  "Hide password": { so: "Qari erayga sirta", ar: "إخفاء كلمة المرور" },
  Backup: { so: "Kayd", ar: "نسخة احتياطية" },
};

export function translate(
  lang: Language,
  text: string,
  vars?: Record<string, string | number>,
): string {
  let out = text;
  if (lang !== "en") {
    const entry = TRANSLATIONS[text];
    if (entry) out = lang === "so" ? entry.so : entry.ar;
  }
  if (vars) {
    for (const [key, value] of Object.entries(vars)) {
      out = out.replaceAll(`{${key}}`, String(value));
    }
  }
  return out;
}

const LanguageContext = createContext<{
  lang: Language;
  setLang: (lang: Language) => void;
  t: (text: string, vars?: Record<string, string | number>) => string;
}>({
  lang: DEFAULT_LANGUAGE,
  setLang: () => {},
  t: (text, vars) => translate(DEFAULT_LANGUAGE, text, vars),
});

/** Provides the active language to the whole app and keeps <html> lang/dir in step. */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Language>(() => {
    if (typeof window === "undefined") return DEFAULT_LANGUAGE;
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === "so" || saved === "en" || saved === "ar" ? saved : DEFAULT_LANGUAGE;
  });

  useEffect(() => {
    setFormatLanguage(lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // Private browsing or storage blocked: the language still applies for this visit.
    }
  }, [lang]);

  const t = useCallback(
    (text: string, vars?: Record<string, string | number>) => translate(lang, text, vars),
    [lang],
  );

  return (
    <LanguageContext.Provider value={{ lang, setLang: setLangState, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}

/**
 * Phase 37: error text for toasts/notices. Server errors are English;
 * in Arabic (the madrasa, always) they must not leak — show the Arabic
 * fallback instead, unless the message is already Arabic (a thrown
 * t() string). Somali/English keep the server's exact message.
 */
export function errorText(lang: Language, error: unknown, fallbackKey: string): string {
  const message = error instanceof Error ? error.message : "";
  if (lang === "ar") {
    const stripped = message.replace(/MaamulTech|WhatsApp|SMS|textbee|Zaad|eDahab|EVC Plus/g, "");
    if (message && /[\u0600-\u06FF]/.test(message) && !/[A-Za-z]{3,}/.test(stripped))
      return message;
    return translate(lang, fallbackKey);
  }
  return message || translate(lang, fallbackKey);
}

export function useErrorText() {
  const { lang } = useLanguage();
  return useCallback(
    (error: unknown, fallbackKey: string) => errorText(lang, error, fallbackKey),
    [lang],
  );
}

/** Short helper: const t = useT(); t("Dashboard") */
export function useT() {
  return useLanguage().t;
}

/** Language picker shown in the header and on the sign-in screen.
 * `languages` restricts/orders the choices (Phase 34: a madrasa offers
 * only العربية / Soomaali). */
export function LanguageSwitcher({
  className,
  languages,
}: {
  className?: string;
  languages?: Language[];
}) {
  const { lang, setLang } = useLanguage();
  const options = languages
    ? languages
        .map((code) => LANGUAGES.find((l) => l.code === code))
        .filter((l): l is (typeof LANGUAGES)[number] => !!l)
    : LANGUAGES;
  return (
    <select
      aria-label="Language"
      value={lang}
      onChange={(e) => setLang(e.target.value as Language)}
      className={
        className ??
        "h-9 rounded-md border bg-background px-2 text-sm font-semibold text-foreground"
      }
    >
      {options.map((l) => (
        <option key={l.code} value={l.code}>
          {l.native}
        </option>
      ))}
    </select>
  );
}

/** Module title in the active language. Modules carry title (en), somali and arabic. */
export function moduleTitle(
  module: { title: string; somali: string; arabic: string },
  lang: Language,
): string {
  if (lang === "so") return module.somali;
  if (lang === "ar") return module.arabic;
  return module.title;
}
