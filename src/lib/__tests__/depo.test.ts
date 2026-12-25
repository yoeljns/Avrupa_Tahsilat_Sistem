/**
 * Depo herkese açıktır: müşteri verisi taşıyabilecek dosyalar (Excel tabloları, eski
 * ödeme aracının dosyaları, ekran görüntüleri) depoya girmez. Bu test İZLENEN dosyaları
 * (git dizini: `git add` edilmiş olanlar dahil) ve .gitignore'u denetler.
 * Git yoksa (ör. arşivden açılmış kopya) dosya taraması atlanır.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const DEPO = join(__dirname, '..', '..', '..')

const YASAK_UZANTI = /\.(xlsx|xlsm|xls|csv)$/i
const YASAK_AD = new Set(['firma_eslestirme.json', 'migrate_old_to_new.py'])
/** Görsel yalnız uygulamanın kendi varlıkları olarak (simge vb.) bu klasörlerde bulunabilir. */
const GORSEL = /\.(png|jpe?g|gif|webp|bmp|heic)$/i
const GORSEL_IZINLI = [/^public\//, /^src\/app\//]

function izlenenler(): string[] | null {
  try {
    return execFileSync('git', ['ls-files', '-z'], { cwd: DEPO, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
      .split('\0')
      .filter(Boolean)
  } catch {
    return null
  }
}

describe('depo: müşteri verisi girmez', () => {
  it('.gitignore tablo dosyalarını, çalışma klasörünü ve eski aracın dosyalarını dışarıda tutar', () => {
    const satirlar = new Set(
      readFileSync(join(DEPO, '.gitignore'), 'utf8')
        .split('\n')
        .map((s) => s.trim()),
    )
    for (const kalip of ['/calisma/', '*.xlsx', '*.xlsm', '*.xls', '*.XLSX', '*.XLSM', '*.XLS', '*.csv', 'firma_eslestirme.json', 'migrate_old_to_new.py', '.env*']) {
      expect(satirlar.has(kalip), kalip).toBe(true)
    }
  })

  const dosyalar = izlenenler()

  it.skipIf(dosyalar === null)('izlenen dosyalar arasında tablo, eski araç dosyası ya da ekran görüntüsü yok', () => {
    const liste = dosyalar ?? []
    expect(liste.length).toBeGreaterThan(100)
    expect(liste.filter((d) => YASAK_UZANTI.test(d))).toEqual([])
    expect(liste.filter((d) => YASAK_AD.has(basename(d)))).toEqual([])
    expect(liste.filter((d) => GORSEL.test(d) && !GORSEL_IZINLI.some((k) => k.test(d)))).toEqual([])
    expect(liste.filter((d) => /(^|\/)\.env(\.|$)/.test(d))).toEqual([])
  })
})
