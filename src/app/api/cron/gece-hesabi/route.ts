import { NextResponse } from 'next/server'
import { cronSecret } from '@/lib/env'
import { todayISO } from '@/lib/format'
import { cronKarari, trGunBasiUtc } from '@/lib/geceHesabi'
import { ortamDurumu } from '@/lib/ortamDogrula'
import { runRecompute } from '@/lib/recompute'
import { createAdminSupabase } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
export const maxDuration = 120
export const dynamic = 'force-dynamic'

// Her gece otomatik TAM hesap — Vercel Cron (vercel.json: 00:00 UTC ≈ 03:00 Türkiye).
// Tahsis zaten her düzenlemede firma bazlı güncellenir; gece hesabı bütün sistemi
// o günün tarihiyle tazeler (ör. kural değişikliklerinin geriye dönük etkisi, iadeler).
//
// KİM ÇAĞIRABİLİR (bkz. cronKarari):
//  * CRON_SECRET tanımlıysa yalnız Vercel'in zamanlayıcısı (Bearer başlığı).
//  * Tanımlı değilse uç yalnız gece penceresinde yanıt verir, o günün hesabını
//    en fazla BİR kez dener (veritabanında atomik kilit; başarısız olsa da o gün
//    yeniden tetiklenemez) ve rakam döndürmez. Pencere dışında her istek 401 alır.
//
// GÜNLÜK KORUMA: Türkiye günü başından beri bir tam hesap TAMAMLANDIYSA (ör. gün
// içinde dosya yüklendi) hiçbir şey yapılmaz. Yarıda kalmış (bitmemiş) bir hesap
// "yapıldı" sayılmaz: anahtarla doğrulanmış çağrı onu yeniden deneyebilir. Hiç hesap
// yoksa (kurulum ya da veri sıfırlama sonrası) boş bir koşu açılmaz.

const ONBELLEKSIZ = { 'Cache-Control': 'no-store' }

export async function GET(request: Request) {
  const karar = cronKarari(request.headers.get('authorization'), cronSecret(), new Date())
  if (karar === 'ret') return NextResponse.json({ error: 'Yetkisiz.' }, { status: 401, headers: ONBELLEKSIZ })

  // Zamanlanmış iş canlı veriyi DEĞİŞTİRİR ve GET ile çağrılır: ara katmandaki yazma
  // kilidi onu tutmaz. Canlı veriye bağlı önizlemede (ve ortamı tutarsız yayında) çalışmaz.
  const ortam = await ortamDurumu()
  if (ortam.yazma === 'kilitli') {
    return NextResponse.json({ error: 'Zamanlanmış işler canlı veriye bağlı önizlemede çalışmaz.' }, { status: 403, headers: ONBELLEKSIZ })
  }

  const admin = createAdminSupabase()
  const { data: guncel, error: kosuHatasi } = await admin.from('v_current_run').select('run_id').maybeSingle()
  if (kosuHatasi) {
    console.error('[gece-hesabi] güncel hesap okunamadı:', kosuHatasi.message)
    return NextResponse.json({ error: 'Güncel hesap okunamadı.' }, { status: 500, headers: ONBELLEKSIZ })
  }
  if (!guncel?.run_id) {
    return NextResponse.json({ ok: true, atlandi: 'Henüz hesap yok (kurulum ya da veri sıfırlama sonrası).' }, { headers: ONBELLEKSIZ })
  }

  const bugun = todayISO()
  const { count, error } = await admin
    .from('recon_runs')
    .select('id', { count: 'exact', head: true })
    .gte('started_at', trGunBasiUtc(bugun))
    .not('finished_at', 'is', null)
  if (error) {
    console.error('[gece-hesabi] hesap geçmişi okunamadı:', error.message)
    return NextResponse.json({ error: 'Hesap geçmişi okunamadı.' }, { status: 500, headers: ONBELLEKSIZ })
  }
  if ((count ?? 0) > 0) return NextResponse.json({ ok: true, atlandi: 'Bugün tam hesap zaten yapıldı.' }, { headers: ONBELLEKSIZ })

  // Atomik kilit: aynı anda gelen iki çağrıdan yalnız biri hesabı başlatır
  const { data: alindi, error: kilitHatasi } = await admin.rpc('rpc_gece_hesabi_al', { p_gun: bugun })
  if (kilitHatasi) {
    console.error('[gece-hesabi] günlük kilit alınamadı:', kilitHatasi.message)
    return NextResponse.json({ error: 'Günlük kilit alınamadı.' }, { status: 500, headers: ONBELLEKSIZ })
  }
  if (alindi !== true) {
    return NextResponse.json({ ok: true, atlandi: 'Bugünün gece hesabı zaten başlatıldı.' }, { headers: ONBELLEKSIZ })
  }

  try {
    const stats = await runRecompute(admin, 'cron', 'sistem (gece)')
    // Rakamlar yalnız anahtarla doğrulanmış çağrıya döner
    return NextResponse.json(karar === 'anahtar' ? { ok: true, stats } : { ok: true }, { headers: ONBELLEKSIZ })
  } catch (e) {
    console.error('[gece-hesabi] hesaplama başarısız:', e instanceof Error ? e.message : e)
    // Anahtarla doğrulanmış çağrıda başarısız hesap günü tüketmez: yeniden denenebilir.
    // Anahtarsız (pencere) kipte kilit BIRAKILMAZ: uç günde en fazla bir deneme yapar,
    // başarısız bir hesap dışarıdan art arda yeniden tetiklenemez.
    if (karar === 'anahtar') {
      const { error: birakHatasi } = await admin.rpc('rpc_gece_hesabi_birak', { p_gun: bugun })
      if (birakHatasi) console.error('[gece-hesabi] kilit bırakılamadı:', birakHatasi.message)
    }
    return NextResponse.json({ error: 'Hesaplama başarısız.' }, { status: 500, headers: ONBELLEKSIZ })
  }
}
