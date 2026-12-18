# Phase 02 — Android Signing-Key Backup and Recovery (Planning)
**التاريخ:** 2026-12-18. تخطيط فقط — لم يُطلب أو يُلمس أي مفتاح أو كلمة سر.

## A. Executive Summary
فحصت وثائق التوقيع الموجودة وجهّزت إجراء مالك آمن لنسختين مشفرتين منفصلتين وتدريب استعادة معزول. التنفيذ بيد 𝐕𝐀𝐍𝐓𝐎𝐌 👻 وحده؛ لا تُشارك passphrase أو ملف مفتاح في المحادثة أبدًا.

## B. Baseline Evidence
- `instasave-fixed/SIGNING_KEY_BACKUP_OWNER_GUIDE.md` — دليل مالك مفصّل (gpg AES256، نسختان منفصلتان، تدريب، حذف النسخة النصية بموافقة منفصلة).
- `instasave-fixed/SIGNING_KEY_PROTECTION.md` و`owner-signing-backup.sh` — مختبر على ملف وهمي فقط (إنشاء 600، رفض كتابة فوق وصلاحيات غلط، فك مطابق).
- بصمة الشهادة العامة المرجعية: `4735bd43…ca92` (ليست سرًا).
- نسخة نصية قديمة على نفس الجهاز بصلاحيات 600 — لا تُحذف إلا بعد نجاح النسختين والتدريب وبموافقة صريحة منفصلة.

## C. Initial State
سكربت ودليل جاهزان ومختبَران على وهمي؛ لا نسخ مشفرة حقيقية مؤكدة، ولا تدريب استعادة حقيقي.

## D. Identified Gaps
1. نسختان مشفرتان مستقلتان غير مؤكدتين. 2. تدريب استعادة حقيقي غير منفذ. 3. نسخة نصية قديمة على نفس الجهاز.

## E. Changes Made
لا تعديل سورس. هذا التقرير + Baseline + Tracker فقط.

## F. Test Results
فحص وثائق وAPK vc56 (SHA مطابق للمنشور) — PASS. اختبار السكربت السابق على وهمي — PASS (موثق). النسخ الحقيقية — BLOCKED على المالك.

## G. Regression Assessment
لا أثر؛ لا تغيير كود أو إصدار.

## H. Security and Privacy Assessment
لا أسرار في التقارير؛ passphrase في مدير كلمات سر المالك فقط، منفصلة عن النسخ؛ لا رفع GitHub/سحابة نصية؛ لا مفتاح جديد ولا تدوير.

## I. Owner Actions (بالترتيب، من الدليل)
1. passphrase طويلة فريدة في مدير كلمات السر، عنصر مستقل.
2. تشفير الأصل بـgpg AES256 (أو age إن ثبّته) من غير تمرير passphrase كوسيط.
3. نسخ الملف المشفر لمكانين منفصلين فعلًا (خزنة مدير كلمات سر + وسيط خارجي غير متصل)، صلاحيات 600، تسجيل التاريخ والحجم وSHA-256 للملف المشفر فقط.
4. تدريب معزول: فك نسخة واحدة في مجلد 700، توقيع تجريبي، مطابقة `CERT_OK 4735bd43…ca92` وv1/v2/v3، ثم حذف المفكوك فورًا وتسجيل التاريخ.
5. تأكيد للوكيل بصيغة: «نسختان مشفرتان + تدريب ناجح + التاريخ» فقط.
6. حذف النسخة النصية القديمة بعدها فقط وبموافقة صريحة منفصلة.

## J. Remaining Risks
فقدان المفتاح قبل النسخ = فقدان التحديث فوق التثبيتات؛ نسيان passphrase = نسخ عديمة القيمة؛ النسخة النصية القديمة على نفس الجهاز حتى حذفها المعتمد.

## K. Acceptance Criteria
نسختان مستقلتان: BLOCKED. سلامة قابلة للتحقق: BLOCKED. إجراء استعادة موثق: PASS. هوية توقيع ثابتة: PASS. لا كشف أسرار: PASS.

## L. Final Phase Status
**OWNER ACTION REQUIRED**

## M. Next Phase Recommendation
Phase 03 لا تبدأ إلا بموافقة صريحة بعد تأكيد المالك إتمام Phase 02 أو تجاوزها بقراره.

## Addendum 2026-12-18 (owner: «كملهم»)
Re-checked safely: `owner-signing-backup.sh` present, dummy-tested previously; no key read/copied, no passphrase requested. Status unchanged: **OWNER ACTION REQUIRED** — owner creates two encrypted copies in separate locations + isolated restore drill, then confirms only «نسختان + تدريب ناجح + التاريخ».
