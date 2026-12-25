import { YoneticiyeOzel } from '@/components/Oturum'

// Veritabanı şeması eksik olduğunda (yeni migration çalıştırılmamış)
// sayfaların çökmesi yerine gösterilen yönerge kartı. SQL adımları yalnız
// yöneticiye gösterilir; diğer roller yöneticiye yönlendirilir.

export default function MigrationNeeded() {
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-amber-300 bg-amber-50 p-6">
      <h2 className="text-base font-bold text-amber-900">Veritabanı güncellemesi gerekli</h2>
      <YoneticiyeOzel
        yoksa={
          <p className="mt-2 text-sm text-amber-800">
            Uygulama yeni sürüme geçti; veritabanı güncellemesi henüz tamamlanmadı. Bu sayfa güncelleme bitince açılır. Lütfen sistem yöneticinize haber verin ve
            birkaç dakika sonra yeniden deneyin. Verileriniz yerinde durur.
          </p>
        }
      >
        <p className="mt-2 text-sm text-amber-800">
          Uygulama yeni sürüme geçti ama veritabanı şeması henüz güncellenmedi. Yapmanız gereken:
        </p>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-amber-900">
          <li>
            Supabase Dashboard → <strong>SQL Editor</strong>&apos;ü açın.
          </li>
          <li>
            Repodaki <code className="rounded bg-amber-100 px-1">supabase/migrations</code> klasöründeki dosyaları{' '}
            <strong>sırayla</strong> (0002&apos;den başlayıp en büyük numaralı dosyaya kadar, hiçbirini atlamadan) yapıştırıp her birinde <strong>Run</strong>{' '}
            deyin. Daha önce çalıştırdıklarınızı yeniden çalıştırmak zarar vermez.
          </li>
          <li>
            Bu sayfaya dönüp yenileyin ve <strong>Pano → Yeniden Hesapla</strong>&apos;ya basın.
          </li>
        </ol>
        <p className="mt-3 text-xs text-amber-700">
          Dosyalar güvenlidir; yanlışlıkla iki kez çalıştırmak sorun çıkarmaz. Verileriniz silinmez.
        </p>
      </YoneticiyeOzel>
    </div>
  )
}

// Hata tanıma saf yardımcıdır (src/lib/gocEksik.ts); eski içe aktarmalar için buradan da verilir.
export { isMissingRelationError } from '@/lib/gocEksik'
