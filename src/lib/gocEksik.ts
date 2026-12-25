// Saf yardımcı (bileşen dosyasından ayrı): uçlar ve testler JSX yüklemeden kullanır.
// Bileşen tarafı: src/components/MigrationNeeded.tsx (aynı fonksiyonu yeniden dışa verir).

/** Supabase 'tablo / görünüm / fonksiyon yok' hatası mı? (göç eksik) */
export function isMissingRelationError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e)
  return (
    /relation .* does not exist/i.test(msg) ||
    /could not find the table/i.test(msg) ||
    /schema cache/i.test(msg) ||
    msg.includes('PGRST205') ||
    msg.includes('PGRST202') ||
    /could not find the function/i.test(msg) ||
    /function .* does not exist/i.test(msg) ||
    /column .* does not exist/i.test(msg)
  )
}
