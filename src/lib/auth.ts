import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { oturumCerezleri } from '@/lib/jeton'
import { TUTARSIZ_ORTAM_ILETISI } from '@/lib/ortam'
import { ortamTutarli } from '@/lib/ortamDogrula'
import { createServerSupabase } from '@/lib/supabase/server'

export type Role = 'yonetici' | 'tahsilat_yoneticisi' | 'pazarlamaci'

const ROLLER: readonly Role[] = ['yonetici', 'tahsilat_yoneticisi', 'pazarlamaci']

export interface SessionProfile {
  userId: string
  email: string
  fullName: string | null
  role: Role
  /** Yöneticinin verdiği geçici şifreyle girilmiş: şifre değişene kadar uygulama kullanılamaz. */
  mustChangePassword: boolean
}

/**
 *  - 'var'  : oturum geçerli, profil aktif.
 *  - 'yok'  : oturum yok / süresi dolmuş / hesap pasif / oturumu kapatılmış / profili yok.
 *  - 'hata' : doğrulanamadı (veritabanına ulaşılamadı) — kullanıcı girişe ATILMAZ.
 */
export type OturumDurumu = { durum: 'var'; profil: SessionProfile } | { durum: 'yok' } | { durum: 'hata' }

/** Sistemin sahibi: veri sıfırlama yalnız bu hesaba açıktır; başka yönetici bu hesabı değiştiremez. */
export const SAHIP_EPOSTA = 'yy@avrupagroup.com'

export function isSahip(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === SAHIP_EPOSTA
}

/** Staff = irsaliye düzenleme, içe aktarma ve dışa aktarma yetkisi olan roller. */
export function isStaffRole(role: Role): boolean {
  return role === 'yonetici' || role === 'tahsilat_yoneticisi'
}

/** Yönetim ayarlarını (kullanıcılar, kategoriler, kurallar) değiştirebilen rol. */
export function isAdminRole(role: Role): boolean {
  return role === 'yonetici'
}

async function oturumCereziVar(): Promise<boolean> {
  const cerezler = (await cookies()).getAll().map((c) => ({ name: c.name, value: c.value }))
  return oturumCerezleri(cerezler).length > 0
}

/**
 * Oturumun durumu. TEK doğruluk kaynağı veritabanındaki rpc_oturum_profilim()'dir:
 * jetonun imzasını veritabanı katmanı doğrular; fonksiyon yalnız AKTİF ve oturumu
 * kapatılmamış profile yanıt verir. (Tek ağ turu; cache() ile istek başına bir kez.)
 */
export const oturumDurumu = cache(async (): Promise<OturumDurumu> => {
  // Oturum çerezi hiç yoksa veritabanına gitme (oturumsuz trafik veritabanını yormasın)
  if (!(await oturumCereziVar())) return { durum: 'yok' }

  const supabase = await createServerSupabase()
  const { data, error, status } = await supabase.rpc('rpc_oturum_profilim')
  if (error) {
    // 401: jeton bitmiş / geçersiz / anonim. Bunun dışındaki her şey altyapı hatasıdır.
    if (status === 401 || /^PGRST30\d$/.test(error.code ?? '')) return { durum: 'yok' }
    console.error('[oturum] profil okunamadı:', status, error.code, error.message)
    return { durum: 'hata' }
  }
  const p = data as Partial<SessionProfile> | null
  if (!p || typeof p.userId !== 'string' || typeof p.email !== 'string' || !ROLLER.includes(p.role as Role)) {
    return { durum: 'yok' }
  }
  return {
    durum: 'var',
    profil: {
      userId: p.userId,
      email: p.email,
      fullName: typeof p.fullName === 'string' ? p.fullName : null,
      role: p.role as Role,
      mustChangePassword: p.mustChangePassword === true,
    },
  }
})

/** Oturum + aktif profil; yoksa (ya da doğrulanamadıysa) null. */
export async function getSessionProfile(): Promise<SessionProfile | null> {
  const o = await oturumDurumu()
  return o.durum === 'var' ? o.profil : null
}

/**
 * Sayfalar için: oturum yoksa /login'e, geçici şifre değişmediyse şifre değiştirme
 * sayfasına yollar. Her sayfa KENDİSİ çağırmalıdır: düzen (layout) sayfa
 * geçişlerinde yeniden çalışmaz.
 */
export async function requireUser(): Promise<SessionProfile> {
  // "Test verisi" beyan edip test etiketi taşımayan bir veritabanına bağlı yayın çalışmaz
  // (bkz. ortamDogrula.ts). Üretim yayınında bu denetim veritabanına gitmez.
  if (!(await ortamTutarli())) throw new Error(TUTARSIZ_ORTAM_ILETISI)
  const o = await oturumDurumu()
  if (o.durum === 'hata') {
    throw new Error('Oturum doğrulanamadı: veritabanına ulaşılamadı. Lütfen yeniden deneyin.')
  }
  if (o.durum === 'yok') {
    // Çerez var ama oturum geçersiz: girişte açıklama gösterilir ve eski çerez temizlenir
    redirect((await oturumCereziVar()) ? '/login?durum=oturum' : '/login')
  }
  if (o.profil.mustChangePassword) redirect('/sifre-degistir')
  return o.profil
}

/** Sayfalar için: rol tutmuyorsa panoya yollar. */
export async function requireRole(roles: Role[]): Promise<SessionProfile> {
  const session = await requireUser()
  if (!roles.includes(session.role)) redirect('/')
  return session
}

/**
 * API route handler'ları için: oturum/rol kontrolü; hata durumunda null (çağıran 401/403 döner).
 * Geçici şifresini değiştirmemiş kullanıcı hiçbir uca erişemez (şifre değiştirme ve
 * çıkış uçları bu fonksiyonu kullanmaz).
 * Ortamı tutarsız bir yayında (bkz. ortamDogrula.ts) hiçbir uç oturum alamaz.
 */
export async function apiSession(roles?: Role[]): Promise<SessionProfile | null> {
  if (!(await ortamTutarli())) return null
  const session = await getSessionProfile()
  if (!session) return null
  if (session.mustChangePassword) return null
  if (roles && !roles.includes(session.role)) return null
  return session
}
