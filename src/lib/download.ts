import { saveBlobFile } from './native'

/** ذخیره/دانلود فایل JSON — وب: دانلود، اپ موبایل: اشتراک‌گذاری */
export async function downloadJSON(data: unknown, filename: string): Promise<void> {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  await saveBlobFile(filename, blob)
}
