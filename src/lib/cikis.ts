/**
 * cikis.ts — Tarayıcı tarafı: çıkış yapar ve giriş sayfasına TAM sayfa geçişiyle gider
 * (bellekteki sayfa önbelleği — oturumlu veriler — tümüyle bırakılır).
 *
 * Çıkış, kullanıcının BÜTÜN cihazlardaki oturumlarını kapatır. Sunucu bunun hemen
 * gerçekleştiğini doğrulayamadıysa (`tamKapandi: false`) giriş sayfası kullanıcıyı
 * bilgilendirir: bu cihazdaki oturum kapanmıştır, diğer cihazlardaki oturumların
 * kapanması bir saate kadar sürebilir.
 */
import { tamYol } from '@/lib/adres'

export async function cikisYap(): Promise<void> {
  let tamKapandi = true
  try {
    const yanit = await fetch(tamYol('/api/auth/logout'), { method: 'POST' })
    const govde = (await yanit.json().catch(() => null)) as { tamKapandi?: boolean } | null
    tamKapandi = govde?.tamKapandi !== false
  } catch {
    // Ağ hatası: giriş sayfası oturumu sunucuda yeniden denetler (oturum sürüyorsa geri yollar)
  }
  window.location.assign(tamYol(tamKapandi ? '/login' : '/login?durum=cikis'))
}
