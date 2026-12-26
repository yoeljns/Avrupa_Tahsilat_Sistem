import type { SupabaseClient } from '@supabase/supabase-js'
import { writeAudit } from '@/lib/db'
import { todayISO, trDate, trDateTime } from '@/lib/format'
import { EN_COK_DENEME, TAKILMA_DK } from '@/lib/gunluk/kart'
import { yedekAlicilari } from './alicilar'
import { SAKLAMA_GUN, dosyalariGetir, dosyalariSakla, eskiDosyalariSil, type SakliDosya } from './depo'
import { epostaGonder, epostaKurulu, type Eposta } from './eposta'
import { ozetSatirlari, yedekHazirla, type YedekDosyasi, type YedekOzeti } from './topla'
import { boyutYazisi } from './yonetim'

/**
 * calistir.ts — Bir yedeğin bütün işi: al → üç dosyayı üret → sunucuya yaz → e-postayla gönder.
 * Zamanlayıcı (api/cron/gunluk-isler) ve "Şimdi yedek gönder" düğmesi aynı yolu kullanır.
 *
 *  * Aynı dilimin yedeğini ya da elle yedeği aynı anda iki çağrı alamaz (0015: rpc_yedek_al).
 *  * Sunucuya yazılamazsa e-posta YİNE gönderilir; e-posta gitmezse dosyalar sunucuda durur.
 *  * Her adım bitince kaydedilir: yeniden deneme yalnız eksik kalanı yapar, gönderilmiş e-postayı yeniden
 *    göndermez. Tek açık nokta: dosyalar sunucuya yazılamamış VE gönderim hizmetinin yanıtı yolda
 *    kaybolmuşsa yeniden deneme veriyi baştan okur, ikinci bir e-posta gidebilir. Hiç gitmemesinden iyidir.
 *  * Başarısızlık sessiz kalmaz: yedeğin kaydı "hata" olur (nedenini yalnız yönetici okur), denetim
 *    kaydı düşer, Pano'da uyarı çıkar.
 */

/**
 * Ekler bu toplamı aşarsa e-posta yalnız özetle gider, dosyalar sunucudan indirilir. Posta kutularının
 * çoğu 25 MB'tan büyük iletiyi geri çevirir; ekler e-postada üçte bir büyür.
 */
export const EK_SINIRI = 18 * 1024 * 1024

export interface YedekIstegi {
  /** Türkiye günü */
  gun: string
  /** null = elle alınan yedek */
  dilim: string | null
  baslatan: string
}

export interface YedekSonucu {
  id: string
  /** saklandi: sunucuya yazıldı; alıcı ya da gönderim hizmeti tanımlı olmadığından e-posta gitmedi */
  durum: 'gonderildi' | 'saklandi' | 'hata'
  aliciSayisi: number
  dosyalar: SakliDosya[]
  hata: string | null
}

/** rpc_yedek_al'ın döndürdüğü satır */
interface YedekSatiri {
  id: string
  gun: string
  dilim: string | null
  deneme: number
  basladi: string
  dosyalar: SakliDosya[]
  ozet: YedekOzeti | null
  alici_sayisi: number
  eposta_kimligi: string | null
}

const iletiOku = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Yapılacak iş yoksa (dilimin yedeği alınmış ya da deneme hakkı bitmiş; aynı dilimin ya da başka bir elle yedek sürüyor) null döner. */
export async function yedekAl(admin: SupabaseClient, istek: YedekIstegi): Promise<YedekSonucu | null> {
  const { data, error } = await admin.rpc('rpc_yedek_al', {
    p_gun: istek.gun,
    p_dilim: istek.dilim,
    p_en_cok: EN_COK_DENEME,
    p_takilma_dk: TAKILMA_DK,
    p_baslatan: istek.baslatan,
  })
  // Kod iletinin sonundadır: göç uygulanmamışsa çağıran tanır (gocEksik.ts)
  if (error) throw new Error(`rpc_yedek_al: ${error.message}${error.code ? ` (${error.code})` : ''}`)
  if (!data) return null
  const y = data as YedekSatiri

  const sonuc = await isiYap(admin, y).catch((e: unknown): Omit<YedekSonucu, 'id'> => ({ durum: 'hata', aliciSayisi: y.alici_sayisi, dosyalar: y.dosyalar, hata: iletiOku(e) }))
  await kaydet(admin, y, { durum: sonuc.durum, hata: sonuc.hata, bitti: new Date().toISOString() })
  if (sonuc.durum === 'hata') {
    console.error('[yedek] tamamlanamadı:', y.gun, y.dilim ?? 'elle', sonuc.hata)
    await writeAudit(admin, [
      { actorEmail: 'sistem', entityType: 'yedek', entityId: y.id, action: 'YEDEK_HATASI', newValue: { gun: y.gun, dilim: y.dilim, deneme: y.deneme } },
    ])
  }
  await eskiDosyalariSil(admin, new Date()).catch((e: unknown) => console.error('[yedek] eski dosyalar silinemedi:', iletiOku(e)))
  return { id: y.id, ...sonuc }
}

async function isiYap(admin: SupabaseClient, y: YedekSatiri): Promise<Omit<YedekSonucu, 'id'>> {
  const hatalar: string[] = []
  let saklanan = y.dosyalar
  let ozet = y.ozet
  let dosyalar: YedekDosyasi[] | null = null

  if (saklanan.length === 0 || ozet === null) {
    const yeni = await yedekHazirla(admin, { gun: y.gun, saat: y.dilim ?? trDateTime(y.basladi).slice(-5) })
    dosyalar = yeni.dosyalar
    ozet = yeni.ozet
    try {
      saklanan = await dosyalariSakla(admin, `${y.gun}/${(y.dilim ?? 'elle').replace(':', '')}-${y.id.slice(0, 8)}`, dosyalar)
    } catch (e) {
      hatalar.push(iletiOku(e))
    }
    await kaydet(admin, y, { dosyalar: saklanan, ozet })
  }

  let gonderildi = y.eposta_kimligi !== null
  let aliciSayisi = y.alici_sayisi
  if (!gonderildi && epostaKurulu()) {
    const alicilar = await yedekAlicilari(admin)
    const icerik = alicilar.length > 0 ? (dosyalar ?? (await dosyalariGetir(admin, saklanan))) : []
    // Sığmayan dosyaların uygulamadan indirileceği yazılır: sunucuda da yoksa ileti yeniden denemeyi bekler
    if (icerik.length > 0 && (ekSigar(icerik) || saklanan.length > 0)) {
      const r = await epostaGonder(yedekEpostasi(y, ozet, icerik, alicilar, saklanan.length > 0), `yedek/${y.id}`)
      if (r.ok) {
        gonderildi = true
        aliciSayisi = alicilar.length
        await kaydet(admin, y, { eposta_kimligi: r.kimlik, alici_sayisi: aliciSayisi })
      } else hatalar.push(r.hata)
    }
  }
  return { durum: hatalar.length > 0 ? 'hata' : gonderildi ? 'gonderildi' : 'saklandi', aliciSayisi, dosyalar: saklanan, hata: hatalar.join(' ') || null }
}

/** Yalnız bu denemenin satırına yazar: süresi dolup devredilmiş bir deneme yenisinin sonucunu ezemez. */
async function kaydet(admin: SupabaseClient, y: YedekSatiri, alanlar: Record<string, unknown>): Promise<void> {
  const { error } = await admin.from('yedekler').update(alanlar).eq('id', y.id).eq('deneme', y.deneme).eq('durum', 'calisiyor')
  if (error) throw new Error(`Yedeğin kaydı yazılamadı: ${error.message}`)
}

const ekSigar = (dosyalar: readonly YedekDosyasi[]) => dosyalar.reduce((t, d) => t + d.icerik.length, 0) <= EK_SINIRI

/**
 * İleti yalnız yedeğin kendi bilgilerinden kurulur (gönderildiği an yazmaz): yeniden denemede aynı
 * ileti çıkar, gönderim hizmeti onu tanır ve ikinci kez göndermez.
 */
export function yedekEpostasi(y: Pick<YedekSatiri, 'gun' | 'dilim'>, ozet: YedekOzeti, dosyalar: readonly YedekDosyasi[], alicilar: string[], sunucuda: boolean): Eposta {
  const alindi = trDateTime(ozet.alindi)
  const ekli = ekSigar(dosyalar)
  const ACIKLAMA = ['gelen ödemeler (ödeme aracının yedeğiyle aynı biçim; İçe Aktarım okur)', 'borç tablosu', 'bütün kayıtlar (geri yükleme bu dosyadan yapılır)']
  return {
    alicilar,
    konu: `Tahsilat yedeği ${trDate(y.gun)} ${y.dilim ?? `${alindi.slice(-5)} (elle alındı)`}`,
    metin: [
      `Avrupa Tahsilat Sistemi yedeği. Alındığı an: ${alindi}.`,
      '',
      ...ozetSatirlari(ozet),
      '',
      ekli ? 'Ekteki dosyalar:' : 'Dosyalar e-postaya sığmayacak kadar büyük; Yönetici uygulamadan indirebilir:',
      ...dosyalar.map((d, i) => `- ${d.ad} (${boyutYazisi(d.icerik.length)}): ${ACIKLAMA[i]}`),
      '',
      sunucuda
        ? `Aynı dosyalar ${SAKLAMA_GUN} gün boyunca sunucuda durur; yalnız Yönetici indirebilir (Yönetim → Yedek ve hatırlatmalar).`
        : 'Dosyalar sunucuya yazılamadı: bu iletiyi saklayın.',
      'Bu ileti müşteri verisi içerir; yalnız yetkili kişilerle paylaşın.',
    ].join('\n'),
    ...(ekli ? { ekler: [...dosyalar] } : {}),
  }
}

/** Elle alınan yedeğin isteği */
export const elleYedek = (baslatan: string): YedekIstegi => ({ gun: todayISO(), dilim: null, baslatan })
