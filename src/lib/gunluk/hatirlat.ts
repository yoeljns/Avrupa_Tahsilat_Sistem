import type { SupabaseClient } from '@supabase/supabase-js'
import { writeAudit } from '@/lib/db'
import { trDate, trDateTime } from '@/lib/format'
import { epostaGonder, epostaKurulu } from '@/lib/yedek/eposta'
import type { Dilim, GunlukAyar } from './dilim'

/**
 * hatirlat.ts — İsteğe bağlı hatırlatma e-postası (ayar; varsayılan kapalı): ekran uyarısı yalnız
 * uygulama açıkken görünür. Dilim saatinde, uyarıyı alan rollerdeki etkin hesaplara BİR kez gider;
 * irsaliye o ana kadar yüklendiyse gitmez. Gönderilemezse nedeni dilimin kaydına yazılır: yönetici
 * onu Pano'da ve "Son yedekler" listesinde görür.
 */

/** Dilimden bu kadar sonra artık gönderilmez: geç kalmış hatırlatma yanıltır */
const SURE_DK = 60
/** Gönderim hizmetinin ileti başına alıcı sınırı */
const EN_COK_ALICI = 50

export async function hatirlat(
  admin: SupabaseClient,
  ayar: Pick<GunlukAyar, 'hatirlatma_eposta' | 'uyari_rolleri'>,
  dilim: Dilim,
  simdi: Date,
): Promise<'gonderildi' | 'gerekmedi' | 'hata'> {
  if (!ayar.hatirlatma_eposta || ayar.uyari_rolleri.length === 0 || !epostaKurulu()) return 'gerekmedi'
  if (simdi.getTime() - dilim.zaman > SURE_DK * 60_000) return 'gerekmedi'

  const { data: yuklemeler, error } = await admin
    .from('import_batches')
    .select('committed_at')
    .eq('kind', 'irsaliye')
    .eq('status', 'committed')
    .not('committed_at', 'is', null)
    .order('committed_at', { ascending: false })
    .limit(1)
  if (error) throw new Error(`import_batches: ${error.message}`)
  const son = (yuklemeler[0]?.committed_at as string | undefined) ?? null
  if (son && Date.parse(son) >= dilim.zaman) return 'gerekmedi'

  // Dilimin satırını işaretleyen çağrı gönderir: aynı anda gelen ikinci çağrı satır bulamaz
  const { data: satir, error: almaHatasi } = await admin
    .from('yedekler')
    .update({ hatirlatma: simdi.toISOString() })
    .eq('gun', dilim.gun)
    .eq('dilim', dilim.saat)
    .is('hatirlatma', null)
    .select('id, hatirlatma_hatasi')
  if (almaHatasi) throw new Error(`yedekler: ${almaHatasi.message}`)
  if (satir.length === 0) return 'gerekmedi'
  const { id, hatirlatma_hatasi: oncekiHata } = satir[0] as { id: string; hatirlatma_hatasi: string | null }

  const { data: kisiler, error: kisiHatasi } = await admin.from('profiles').select('email').in('role', ayar.uyari_rolleri).eq('is_active', true).order('email').limit(EN_COK_ALICI)
  const alicilar = (kisiler ?? []).map((k) => k.email as string).filter(Boolean)
  if (!kisiHatasi && alicilar.length === 0) return 'gerekmedi'
  if (kisiHatasi) console.error('[hatırlatma] hesaplar okunamadı:', kisiHatasi.message)
  const sonuc = kisiHatasi
    ? { ok: false as const, hata: 'Hesaplar okunamadı.' }
    : await epostaGonder(
        {
          alicilar,
          konu: `İrsaliye dosyasını yükleme zamanı (${trDate(dilim.gun)} ${dilim.saat})`,
          metin: [
            `${dilim.saat} dilimi için irsaliye dosyası henüz yüklenmedi.`,
            son ? `Son yükleme: ${trDateTime(son)}.` : 'Henüz hiç irsaliye dosyası yüklenmemiş.',
            '',
            "Logo'dan güncel irsaliye dökümünü alıp Tahsilat uygulamasında İçe Aktarım sayfasından yükleyin.",
            'Dosyada yeni satır olmasa da yüklenmesi yeterlidir.',
          ].join('\n'),
        },
        `hatirlatma/${id}`,
      )
  if (sonuc.ok) {
    if (oncekiHata) await admin.from('yedekler').update({ hatirlatma_hatasi: null }).eq('id', id)
    return 'gonderildi'
  }
  console.error('[hatırlatma] gönderilemedi:', sonuc.hata)
  // Bir sonraki çağrı (5 dakika sonra) yeniden dener; denetim kaydı dilim başına bir kez düşer
  await admin.from('yedekler').update({ hatirlatma: null, hatirlatma_hatasi: sonuc.hata }).eq('id', id)
  if (!oncekiHata) await writeAudit(admin, [{ actorEmail: 'sistem', entityType: 'yedek', entityId: id, action: 'HATIRLATMA_HATASI', newValue: { gun: dilim.gun, dilim: dilim.saat } }])
  return 'hata'
}
