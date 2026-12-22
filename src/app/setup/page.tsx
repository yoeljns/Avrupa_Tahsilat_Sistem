import { redirect } from 'next/navigation'
import KurulumFormu from '@/components/KurulumFormu'
import { createAdminSupabase } from '@/lib/supabase/admin'

export const dynamic = 'force-dynamic'

// Kurulum sihirbazı yalnız kurulum TAMAMLANMADAN önce görünür. Tamamlandıktan
// sonra sayfa girişe yollar (uç da 409 döner). "Tamamlandı" bilgisi kalıcıdır;
// sunucu örneği bir kez öğrenince veritabanına yeniden sormaz.
let tamamlandi = false

async function kurulumTamamMi(): Promise<boolean> {
  if (tamamlandi) return true
  try {
    const admin = createAdminSupabase()
    const { data } = await admin.from('app_settings').select('value').eq('key', 'setup_completed').maybeSingle()
    tamamlandi = data?.value === true
  } catch {
    // Ortam değişkenleri ya da veritabanı henüz hazır değil: sihirbaz yol gösterir
  }
  return tamamlandi
}

export default async function SetupPage() {
  if (await kurulumTamamMi()) redirect('/login')
  return <KurulumFormu />
}
