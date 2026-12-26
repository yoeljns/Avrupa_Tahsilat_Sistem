import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from 'pg'
import { describe, expect, it } from 'vitest'
import { sifresizUzakMi } from '../../../../betikler/geri-yukle.mjs'
import { YEDEK_TABLOLARI } from '../kapsam'
import { tamVeriKitabi } from '../tamVeriKitabi'

// Geri yükleme betiğinin adres denetimi: uzak sunucuya düz metinle bağlanılmaz, yanlış adreste ne yapılacağı
// yazar. Yüklemenin kendisi: src/lib/__tests__/yedekVeri.int.test.ts.

const UZAK = 'postgresql://postgres.abc:gizli@aws-0-eu-central-1.pooler.supabase.com:5432/postgres'
const BETIK = join(process.cwd(), 'betikler/geri-yukle.mjs')

describe('geri yükleme adresi', () => {
  const klasor = mkdtempSync(join(tmpdir(), 'geri-yukle-'))
  const uzakMi = (adres: string) => sifresizUzakMi(new Client({ connectionString: adres }))

  it('uzak sunucu ancak şifreli bağlantıyla; kendi bilgisayarındaki veritabanı serbest', () => {
    const sertifika = join(klasor, 'ca.crt')
    writeFileSync(sertifika, 'deneme')
    expect(uzakMi(UZAK)).toBe(true)
    expect(uzakMi(`${UZAK}?sslmode=disable`)).toBe(true)
    expect(uzakMi(`${UZAK}?sslmode=verify-full&sslrootcert=${sertifika}`)).toBe(false)
    for (const yerel of ['postgresql://postgres@localhost:5432/deneme', 'postgresql://postgres@127.0.0.1/deneme', 'postgresql://postgres@/deneme?host=/var/run/postgresql']) {
      expect(uzakMi(yerel), yerel).toBe(false)
    }
  })

  it('betik bağlanmadan durur ve ne eksik olduğunu yazar; adres ve şifre iletide geçmez', () => {
    const dosya = join(klasor, 'yedek.xlsx')
    const bos = Object.fromEntries(YEDEK_TABLOLARI.map((t) => [t.tablo, { sutunlar: ['id'], satirlar: [] }]))
    writeFileSync(dosya, tamVeriKitabi(bos, { alindi: '' }))
    const hata = (adres: string, yedek = dosya): string => {
      try {
        execFileSync(process.execPath, [BETIK, yedek], { env: { ...process.env, GERI_YUKLE_URL: adres }, stdio: 'pipe' })
      } catch (e) {
        return String((e as { stderr: Buffer }).stderr)
      }
      return ''
    }
    expect(hata(UZAK)).toContain('hiçbir şey gönderilmedi')
    expect(hata(UZAK)).toContain('sslmode=verify-full')
    expect(hata('postgresql://postgres:a#b@ornek:5432/postgres')).toContain('yüzde koduyla')
    expect(hata('postgresql://postgres:a@127.0.0.1:1/postgres')).toContain('ulaşılamadı')
    expect(hata(UZAK, 'olmayan.xlsx')).toContain('Dosya bulunamadı: olmayan.xlsx')
    expect(hata(`${UZAK}?sslmode=verify-full&sslrootcert=olmayan.crt`)).toContain('Dosya bulunamadı: olmayan.crt')
    for (const ileti of [hata(UZAK), hata('postgresql://postgres:gizli#x@ornek:5432/postgres')]) expect(ileti).not.toContain('gizli')
  })
})
