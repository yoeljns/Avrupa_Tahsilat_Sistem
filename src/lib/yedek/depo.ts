import type { SupabaseClient } from '@supabase/supabase-js'
import type { YedekDosyasi } from './topla'

/**
 * depo.ts — Yedek dosyalarının sunucudaki kopyası: Supabase Storage'da ÖZEL kova. Kovaya yalnız
 * servis rolü erişir (politika yoktur); indirme uygulamanın yetki denetleyen ucundan geçer.
 */

const KOVA = 'yedekler'
const XLSX_TURU = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
/** Dosyalar bu kadar gün saklanır; yedeğin kaydı (gün, saat, sonuç) silinmez */
export const SAKLAMA_GUN = 60
/** Bir çalışmada en çok bu kadar yedeğin dosyası silinir: birikmiş temizlik yedeği geciktirmesin */
const TEMIZLIK_SINIRI = 20

/** yedekler.dosyalar */
export interface SakliDosya {
  ad: string
  yol: string
  boyut: number
}

async function kovayiAc(admin: SupabaseClient): Promise<void> {
  const { error } = await admin.storage.createBucket(KOVA, { public: false, fileSizeLimit: '50MB' })
  // Aynı anda başka bir çalışma açmış olabilir
  if (error && !/already exists|duplicate/i.test(error.message)) throw new Error(`Yedek alanı açılamadı: ${error.message}`)
}

/**
 * Dosyaları `klasor` altına yazar (yeniden denemede üstüne yazar). Kova yoksa bir kez açar. Ya hepsi ya
 * hiçbiri: yarım kalırsa yazılanları geri alır, yoksa kaydı olmayan dosyalar süresiz kalırdı.
 */
export async function dosyalariSakla(admin: SupabaseClient, klasor: string, dosyalar: readonly YedekDosyasi[]): Promise<SakliDosya[]> {
  const sonuc: SakliDosya[] = []
  try {
    for (const d of dosyalar) {
      const yol = `${klasor}/${d.ad}`
      const yukle = () => admin.storage.from(KOVA).upload(yol, d.icerik, { contentType: XLSX_TURU, upsert: true })
      let { error } = await yukle()
      if (error && /bucket not found/i.test(error.message)) {
        await kovayiAc(admin)
        error = (await yukle()).error
      }
      if (error) throw new Error(`${d.ad} sunucuya yazılamadı: ${error.message}`)
      sonuc.push({ ad: d.ad, yol, boyut: d.icerik.length })
    }
    return sonuc
  } catch (e) {
    if (sonuc.length > 0) {
      const { error } = await admin.storage.from(KOVA).remove(sonuc.map((d) => d.yol))
      if (error) console.error('[yedek] yarım kalan dosyalar geri alınamadı:', error.message)
    }
    throw e
  }
}

export async function dosyalariGetir(admin: SupabaseClient, dosyalar: readonly SakliDosya[]): Promise<YedekDosyasi[]> {
  return Promise.all(
    dosyalar.map(async (d) => {
      const { data, error } = await admin.storage.from(KOVA).download(d.yol)
      if (error) throw new Error(`${d.ad} sunucudan okunamadı: ${error.message}`)
      return { ad: d.ad, icerik: Buffer.from(await data.arrayBuffer()) }
    }),
  )
}

/** İndirme ucu için: dosya belleğe alınmadan akar (Vercel'de akışsız yanıt 4,5 MB'ı geçemez). */
export async function dosyaAkisi(admin: SupabaseClient, dosya: SakliDosya): Promise<ReadableStream | null> {
  const { data, error } = await admin.storage.from(KOVA).download(dosya.yol).asStream()
  if (error) {
    console.error('[yedek] dosya okunamadı:', error.message)
    return null
  }
  return data
}

/** Saklama süresi dolan yedeklerin dosyalarını siler; kayıtları kalır. Silinen yedek sayısını döndürür. */
export async function eskiDosyalariSil(admin: SupabaseClient, simdi: Date): Promise<number> {
  const sinir = new Date(simdi.getTime() - SAKLAMA_GUN * 86_400_000).toISOString()
  const { data, error } = await admin
    .from('yedekler')
    .select('id, dosyalar')
    .lt('created_at', sinir)
    .is('dosyalar_silindi', null)
    .neq('durum', 'calisiyor')
    .order('created_at')
    .limit(TEMIZLIK_SINIRI)
  if (error) throw new Error(error.message)
  let silinen = 0
  for (const y of (data ?? []) as { id: string; dosyalar: SakliDosya[] }[]) {
    if (y.dosyalar.length > 0) {
      const { error: silmeHatasi } = await admin.storage.from(KOVA).remove(y.dosyalar.map((d) => d.yol))
      if (silmeHatasi) throw new Error(silmeHatasi.message)
    }
    const { error: kayitHatasi } = await admin.from('yedekler').update({ dosyalar_silindi: simdi.toISOString() }).eq('id', y.id)
    if (kayitHatasi) throw new Error(kayitHatasi.message)
    silinen++
  }
  return silinen
}
