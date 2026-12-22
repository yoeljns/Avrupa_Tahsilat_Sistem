import { redirect } from 'next/navigation'
import GirisFormu from '@/components/GirisFormu'
import { oturumDurumu } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// Giriş sayfası. Oturumu sunucuda DOĞRULAR (jetonun imzası + aktif profil);
// yalnız gerçekten geçerli bir oturum varsa uygulamaya yollar. Geçersiz bir
// oturum çereziyle gelen kullanıcı formu görür — yönlendirme döngüsü olmaz.
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ durum?: string | string[] }> }) {
  const o = await oturumDurumu()
  if (o.durum === 'var') redirect(o.profil.mustChangePassword ? '/sifre-degistir' : '/')
  const { durum } = await searchParams
  // 'oturum': açıklama yalnız oturum GERÇEKTEN geçersizse gösterilir (doğrulanamadıysa değil).
  // 'cikis' : çıkış yapıldı ama diğer cihazlardaki oturumların hemen kapandığı doğrulanamadı.
  const uyari = durum === 'cikis' ? 'cikis' : o.durum === 'yok' && durum === 'oturum' ? 'oturum' : null
  return <GirisFormu uyari={uyari} />
}
