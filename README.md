# SAZORA Mobile

دستیار آفلاین مدیریت کار، پروژه‌های ساختمانی، کارگران و مالی — نسخهٔ اندروید.

SAZORA Mobile is the Android build of SAZORA. Data is stored on the device (IndexedDB), works fully offline, and optionally syncs with the Windows version through the same Supabase account.

## دانلود و نصب

آخرین نسخه از صفحهٔ [Releases](https://github.com/omidmasumi740-dev/apksazora/releases/latest) دریافت می‌شود:

| فایل | کاربرد |
|---|---|
| `SAZORA-X.Y.Z.apk` | فایل نصب اندروید (روی گوشی) |
| `SAZORA-Mobile-vX.Y.Z-Complete.zip` | سورس و پروژهٔ کامل همان نسخه |
| `SHA256SUMS.txt` | هش SHA-256 فایل‌های انتشار |

نیازمندی: اندروید ۷٫۰ (API 24) یا بالاتر. هنگام نصب، اجازهٔ «نصب برنامه از این منبع» را برای برنامه‌ای که APK را باز می‌کند (مرورگر یا مدیریت فایل) فعال کنید.

## به‌روزرسانی داخل اپ

در **تنظیمات → درباره سازورا**:

1. اپ روزی یک‌بار به‌صورت خودکار آخرین انتشار گیت‌هاب را بررسی می‌کند (قابل خاموش‌کردن از همان بخش).
2. اگر نسخهٔ جدید باشد، دکمهٔ نصب نمایش داده می‌شود.
3. فایل APK با پلاگین بومی `AppUpdate` دانلود می‌شود و پنجرهٔ نصب اندروید باز می‌شود؛ نصب به‌صورت به‌روزرسانی (`install -r`) انجام می‌شود.
4. فهرست ده انتشار اخیر و لینک دانلود مستقیم هر نسخه هم در همان صفحه هست.

- منبع بررسی: `https://api.github.com/repos/omidmasumi740-dev/apksazora/releases?per_page=10`
- اولین انتشار غیر پیش‌انتشار که فایل `.apk` داشته باشد انتخاب می‌شود؛ پس برچسب انتشار باید `vX.Y.Z` باشد.
- دانلود در سمت جاوا انجام می‌شود؛ محدودیت CORS مرورگر مشکلی ایجاد نمی‌کند.

## داده‌ها و حساب بعد از آپدیت

- داده‌های کاری در IndexedDB و اطلاعات محلی برنامه در حافظهٔ اپ می‌مانند و با به‌روزرسانی (`install -r`) حذف نمی‌شوند.
- نشست ابری در دو لایه ذخیره می‌شود: `localStorage` و مخزن امن اندروید (Keystore AES/GCM). اگر حافظهٔ WebView خالی شود، نشست از مخزن امن بازگردانی می‌شود و لازم نیست دوباره وارد حساب شوید.
- خطاهای موقت شبکه باعث خروج از حساب نمی‌شوند؛ فقط رد شدن قطعی توکن (نشست باطل‌شده) خروج می‌دهد.

## مجوزها

| مجوز | کاربرد |
|---|---|
| `INTERNET` | همگام‌سازی ابری و بررسی به‌روزرسانی |
| `CAMERA` | اسکن QR کلید بازیابی و بارکد |
| `REQUEST_INSTALL_PACKAGES` | باز کردن پنجرهٔ نصب APK به‌روزرسانی |
| `READ_SMS` | اختیاری؛ فقط پس از فعال‌سازی صریح کاربر در تنظیمات |

پیامک‌ها فقط روی همین دستگاه می‌مانند: نه آپلود می‌شوند، نه در پشتیبان ابری/فایل قرار می‌گیرند، و برنامه فقط پیامک فرستنده‌های انتخاب‌شدهٔ کاربر را می‌خواند. برنامه هیچ‌وقت `RECEIVE_SMS` یا سرویس پس‌زمینهٔ پیامک درخواست نمی‌کند.

## ساخت از سورس

پیش‌نیازها:

- Node.js 20+ و npm
- JDK 21 و Android SDK (build-tools 36)
- متغیر `ANDROID_HOME` یا فایل `android/local.properties`

مراحل:

```bash
npm ci

# ساخت وب + کپی به اندروید
npm run android:build

# ساخت APK دیباگ
cd android
./gradlew assembleDebug
```

APK در `android/app/build/outputs/apk/debug/app-debug.apk` ساخته می‌شود.

برای ساخت نسخهٔ انتشار (APK + بکاپ کامل ZIP) هم:

```bash
npm run mobile:release
```

این اسکریپت تایپ‌چک و بیلد وب، `cap sync`، ساخت Gradle و در پایان کپی خروجی‌ها را انجام می‌دهد. مسیر خروجی در `scripts/mobile-release.mjs` تنظیم شده است.

## انتشار نسخهٔ جدید

نسخه را هم‌زمان در این فایل‌ها تغییر دهید:

- `package.json` → `version`
- `package-lock.json` → مقدار ریشه و `packages[""]`
- `android/app/build.gradle` → `versionCode` و `versionName`
- `src/version.ts` → `APP_VERSION`

سپس:

```bash
npm run mobile:release

gh release create vX.Y.Z \
  "../SAZORA-X.Y.Z.apk" \
  "../SAZORA-Mobile-vX.Y.Z-Complete.zip" \
  "release/SHA256SUMS.txt" \
  --title "SAZORA Mobile vX.Y.Z" \
  --notes-file release-notes.md
```

- برچسب باید دقیقاً `vX.Y.Z` باشد (با پیشوند `v`).
- فایل APK باید در همان انتشار آپلود شود؛ اپ داخل خودش همین را پیدا می‌کند.
- انتشار draft یا prerelease در اپ نمایش داده نمی‌شود.

## ساختار مخزن

```text
src/                 اپ React + Vite + TypeScript + Dexie
  lib/appUpdate.ts   بررسی/دانلود به‌روزرسانی از GitHub Releases
  lib/supabase.ts    کلاینت سبک Auth و Storage
  auth/              نشست ابری و بازیابی آن
  pages/settings/    تنظیمات، حساب، پشتیبان ابری، خروجی‌ها، درباره/به‌روزرسانی
android/             پروژهٔ Capacitor اندروید + پلاگین‌های بومی
  app/src/main/java/ir/sazora/app/
    AppUpdate        دانلود APK و باز کردن نصب
    SecureStore      ذخیرهٔ امن نشست با Keystore
    BankSms          خواندن پیامک بانکی (فقط فرستنده‌های تأییدشده)
    TextZoom         تنظیم اندازهٔ متن
scripts/             ساخت انتشار و همگام‌سازی سورس مشترک
shared/              کد مشترک همگام‌سازی با نسخهٔ ویندوز
public/              آیکون، فونت و دارایی‌های استاتیک
```

## مجوز

این پروژه `UNLICENSED` است؛ همهٔ حقوق محفوظ است.
