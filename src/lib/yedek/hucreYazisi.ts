/**
 * Yazının Excel dosyasına konacak hali. Dosyada "_x0041_" biçimi kaçış dizisidir (büyük / küçük harf
 * fark etmez); satır başı (\r) ve görünmez denetim karakterleri ise kaçışsız saklanmaz: kitaplıkların
 * biri siler, öteki değiştirir. Hepsi kaçışla yazılır; Excel ve SheetJS okurken geri çevirir.
 */
export function hucreYazisi(yazi: string): string {
  return yazi
    .replace(/_(?=x[0-9A-F]{4})/gi, '_x005F_')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\uFFFE\uFFFF]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`)
}
