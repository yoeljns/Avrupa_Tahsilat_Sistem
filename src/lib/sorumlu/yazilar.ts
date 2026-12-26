import { ROL_ETIKETLERI } from '@/lib/denetimEtiketleri'
import type { FirmaYolu, SatirDurumu, SecimNedeni, SorumluSonucu } from './eslestir'
import { EN_COK_SATIR, type YoksaymaNedeni } from './liste'
import type { TakmaAdDosyasi } from './takmaAd'

// SORUMLU LİSTESİ — ekrandaki sözler (saf; ekran yalnız çizer).

/** Önizleme sayaçları: kısa ad ve ne anlama geldiği */
export const DURUM_YAZISI: Record<SatirDurumu, { ad: string; aciklama: string }> = {
  atanacak: { ad: 'Atanacak', aciklama: 'Firma ve hesap bulundu; firmada şu an sorumlu yok' },
  uzerine: { ad: 'Başkasına atanmış', aciklama: 'Firmanın şu an başka sorumlusu var; satırda işaretlemeden değişmez' },
  firma_secimi: { ad: 'Firma seçin', aciklama: 'Yazılan adın hangi firma olduğu kesin değil' },
  sorumlu_secimi: { ad: 'Hesap seçin', aciklama: 'Yazılan sorumlunun hangi hesap olduğu kesin değil' },
  celiski: { ad: 'Çelişki', aciklama: 'Aynı firma listede farklı sorumlularla geçiyor' },
  firma_yok: { ad: 'Firma bulunamadı', aciklama: 'Yazılan adla ya da kodla eşleşen firma yok' },
  sorumlu_yok: { ad: 'Hesap yok', aciklama: 'Yazılan sorumluya uyan, etkin pazarlamacı hesabı yok' },
  sorumlu_bos: { ad: 'Sorumlu yazılmamış', aciklama: 'Satırda sorumlu hücresi boş; firmaya dokunulmaz' },
  zaten: { ad: 'Zaten atanmış', aciklama: 'Firmanın sorumlusu zaten bu hesap' },
  yinelenen: { ad: 'Yinelenen', aciklama: 'Aynı firma listede yeniden geçiyor; bir satırı yeter' },
  cikarildi: { ad: 'Çıkardığınız', aciklama: 'Bu satırı listeden siz çıkardınız' },
}

/** "Nasıl bulundu" sütunu */
export const YOL_YAZISI: Record<FirmaYolu, string> = {
  kod: 'kod',
  dosya: 'eşleştirme dosyası',
  ad: 'tam ad',
  unvan: 'unvan',
  kisa_ad: 'kısa ad',
  elle: 'siz seçtiniz',
}

/** "Firma seçin" satırında: neden kendiliğinden bulunmadı */
export const SECIM_YAZISI: Record<SecimNedeni, string> = {
  benzer_kod: 'Bu kod tam tutmuyor; yalnız Türkçe harfi ya da boşluğu farklı olan var.',
  dosya: 'Eşleştirme dosyasındaki kod sistemde yok ya da dosyada bu ad birden çok kodla geçiyor.',
  ayni_ad: 'Birden çok firmanın adı bu ya da yalnız unvan eki farklı.',
  kisa_ad: 'Yazılan ad birden çok firmaya uyuyor.',
  icinde: 'Yazılan ad, unvanın başında değil içinde geçiyor.',
  ek_farkli: 'Yazılan addaki ek (SAN, TİC, PAZARLAMA …) bu unvanlarda yok.',
}

export const YOKSAYMA_YAZISI: Record<YoksaymaNedeni, string> = {
  baslik: 'başlık satırı',
  toplam: 'toplam satırı',
  firma_yok: 'firma hücresi boş',
}

/** Tablolarda görünen sorumlu adı: 'ali@ornek.com' → 'ALI' (Bayiler ve Sorumlular ile aynı) */
export const hesapKisaAdi = (email: string): string => email.split('@')[0].toUpperCase()

/**
 * Pano'daki uyarı: "173 firmanın sorumlusu yok (76 tanesinin açık borcu var)".
 * null: sorumlusuz firma yok, çağıran yönetim rolünde değil ya da veri yok (0013 uygulanmamış).
 */
export function sorumlusuzUyarisi(o: { firma: number; borclu: number } | null | undefined): string | null {
  if (!o || o.firma <= 0) return null
  const sayi = (n: number) => n.toLocaleString('tr-TR')
  return `${sayi(o.firma)} firmanın sorumlusu yok${o.borclu > 0 ? ` (${sayi(o.borclu)} tanesinin açık borcu var)` : ''}`
}

/** Sorumlu adının yanındaki açıklama; hesap kesin bulunduysa '' */
export function sorumluAciklamasi(s: SorumluSonucu): string {
  if (s.tur === 'bulundu') return ''
  if (s.tur === 'bos') return 'Listede sorumlu yazmıyor'
  if (s.tur === 'secim') return s.adaylar.length === 1 ? 'Yalnız benzeyen bir hesap var; doğruysa seçin' : `${s.adaylar.length} hesaba uyuyor; seçin`
  if (s.neden === 'pasif') return `Hesabı pasif: ${s.hesap?.email ?? ''}`
  if (s.neden === 'rol') return `Pazarlamacı hesabı değil: ${s.hesap?.email ?? ''}${s.hesap ? ` (${ROL_ETIKETLERI[s.hesap.rol] ?? s.hesap.rol})` : ''}`
  return 'Bu ada uyan hesap yok'
}

/** 0 → 'A', 25 → 'Z', 26 → 'AA' */
export function sutunHarfi(i: number): string {
  let s = ''
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s
  return s
}

/** "84 satır okundu: 79 firma satırı · 3 başlık satırı · 1 toplam satırı · 2 boş satır" */
export function okumaOzeti(l: { satirlar: readonly unknown[]; yoksayilan: ReadonlyArray<{ neden: YoksaymaNedeni }>; bos: number }): string {
  const say = (n: YoksaymaNedeni) => l.yoksayilan.filter((y) => y.neden === n).length
  const parcalar = [
    `${l.satirlar.length} firma satırı`,
    ...(['baslik', 'toplam', 'firma_yok'] as const).filter((n) => say(n) > 0).map((n) => (n === 'firma_yok' ? `${say(n)} satırda firma hücresi boş` : `${say(n)} ${YOKSAYMA_YAZISI[n]}`)),
    ...(l.bos > 0 ? [`${l.bos} boş satır`] : []),
  ]
  return `${l.satirlar.length + l.yoksayilan.length + l.bos} satır okundu: ${parcalar.join(' · ')}`
}

/** Eşleştirme dosyasının altındaki satır. `kodVar`: bu cari kodu sistemde var mı */
export function takmaAdOzeti(d: Pick<TakmaAdDosyasi, 'adlar' | 'atlanan'>, kodVar: (kod: string) => boolean): string {
  const kodlar = [...d.adlar.values()]
  const celisen = kodlar.filter((k) => k.length > 1).length
  const olmayan = kodlar.filter((k) => k.length === 1 && !kodVar(k[0])).length
  const parcalar = [
    `${d.adlar.size} ad okundu`,
    ...(d.atlanan > 0 ? [`${d.atlanan} kaydın kodu yok, atlandı`] : []),
    ...(olmayan > 0 ? [`${olmayan} adın kodu sistemde yok`] : []),
    ...(celisen > 0 ? [`${celisen} ad dosyada birden çok kodla geçiyor`] : []),
  ]
  return parcalar.join('; ') + '.' + (olmayan + celisen > 0 ? ' Bunlar listenizde geçiyorsa firma sorulur.' : '')
}

/** Satır sınırını aştığı için okunmayan sayfalar; yoksa null */
export function atlananSayfaIletisi(adlar: readonly string[]): string | null {
  if (adlar.length === 0) return null
  const sayfalar = adlar.map((a) => `“${a}”`).join(', ')
  return `${sayfalar} okunmadı: ${EN_COK_SATIR.toLocaleString('tr-TR')} satırı aşıyor. Listeniz bu sayfadaysa firma ve sorumlu sütunlarını kopyalayıp yapıştırın.`
}

/** "Kısa addan eşleşen 3 satırı kontrol ettim (2 tanesi “Başkasına atanmış firmalar” bölümünde)." */
export function kontrolYazisi(satir: number, baskasinda: number): string {
  return `Kısa addan eşleşen ${satir} satırı kontrol ettim${baskasinda > 0 ? ` (${baskasinda} tanesi “Başkasına atanmış firmalar” bölümünde)` : ''}.`
}

/** Kısa ad önerisinin altında: aynı yazıya daha zayıf uyan öteki firmalar; yoksa null */
export function benzerlerYazisi(benzerler: ReadonlyArray<{ kod: string; ad: string }>): string | null {
  if (benzerler.length === 0) return null
  const gosterilen = benzerler.slice(0, 3)
  const kalan = benzerler.length - gosterilen.length
  return `Şuna da benziyor: ${gosterilen.map((f) => `${f.kod} ${f.ad}`).join(' · ')}${kalan > 0 ? ` ve ${kalan} firma daha` : ''}`
}
