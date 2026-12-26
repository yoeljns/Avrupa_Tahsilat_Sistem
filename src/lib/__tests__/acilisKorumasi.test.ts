import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACILIS_KORUMA_MS, acilisKorumasi, basiliEnter } from '@/lib/acilisKorumasi'

describe('pencere açılış koruması: tıklar', () => {
  it('süre, bir çift tıklamayı kapsar ama kullanıcıyı bekletmez', () => {
    expect(ACILIS_KORUMA_MS).toBeGreaterThanOrEqual(300)
    expect(ACILIS_KORUMA_MS).toBeLessThanOrEqual(600)
  })

  it('açılıştan hemen sonra gelen hiçbir tık işlenmez: fare / dokunuş (1), klavye (0), çift tık (2)', () => {
    for (const sayi of [0, 1, 2]) {
      const k = acilisKorumasi()
      k.acildi(1000)
      expect(k.tikGecerli(1000, sayi), `${sayi}: aynı an`).toBe(false)
      expect(k.tikGecerli(1080, sayi), `${sayi}: 80 ms sonra`).toBe(false)
      expect(k.tikGecerli(1000 + ACILIS_KORUMA_MS - 1, sayi), `${sayi}: sürenin son anı`).toBe(false)
    }
  })

  it('süre dolunca yeni tık işlenir', () => {
    for (const sayi of [0, 1]) {
      const k = acilisKorumasi()
      k.acildi(1000)
      expect(k.tikGecerli(1000 + ACILIS_KORUMA_MS, sayi)).toBe(true)
    }
  })

  it('pencereyi açan çoklu tıklamanın devamı, süreden sonra gelse de işlenmez', () => {
    // Çift tıklama aralığı sistem ayarıdır; yavaş ayarda ikinci tık 400 ms'yi aşabilir.
    const k = acilisKorumasi()
    k.acildi(1000)
    expect(k.tikGecerli(1700, 2)).toBe(false)
    expect(k.tikGecerli(2100, 3)).toBe(false)
    // yeni bir tıklama başlayınca çalışır; onun devamı da
    expect(k.tikGecerli(3000, 1)).toBe(true)
    expect(k.tikGecerli(3200, 2)).toBe(true)
  })

  it('erken gelen yeni tık yutulur ama sonrakileri kilitlemez', () => {
    const k = acilisKorumasi()
    k.acildi(1000)
    expect(k.tikGecerli(1350, 1)).toBe(false) // erken
    expect(k.tikGecerli(1500, 2)).toBe(true) // aynı yerde hemen yinelendi: tarayıcı 2 sayar
  })

  it('çizim sürerken yapılmış tık, ne kadar geç işlenirse işlensin yapıldığı ana göre sayılır', () => {
    const k = acilisKorumasi()
    k.acildi(1600) // pencere yavaş çizildi
    expect(k.tikGecerli(1150, 1)).toBe(false) // dokunuş, pencere daha açılmadan yapılmıştı
  })

  it('her açılış korumayı yeniden kurar', () => {
    const k = acilisKorumasi()
    k.acildi(1000)
    expect(k.tikGecerli(2000, 1)).toBe(true)
    k.acildi(5000)
    expect(k.tikGecerli(5100, 1)).toBe(false)
    k.acildi(8000)
    expect(k.tikGecerli(9000, 2)).toBe(false)
  })

  it('koruma kurulmadan (pencere hiç açılmadan) hiçbir tık engellenmez', () => {
    expect(acilisKorumasi().tikGecerli(0, 1)).toBe(true)
    expect(acilisKorumasi().tikGecerli(0, 2)).toBe(true)
  })
})

describe('pencere açılış koruması: basılı tutulan Enter', () => {
  it('yinelenen vuruş işlenmez; yeni basış, öbür tuşlar ve çok satırlı alan serbest', () => {
    expect(basiliEnter({ key: 'Enter', repeat: true }, 'BUTTON')).toBe(true)
    expect(basiliEnter({ key: 'Enter', repeat: true }, 'A')).toBe(true)
    expect(basiliEnter({ key: 'Enter', repeat: true }, 'INPUT')).toBe(true)
    expect(basiliEnter({ key: 'Enter', repeat: false }, 'BUTTON')).toBe(false)
    expect(basiliEnter({ key: 'Tab', repeat: true }, 'BUTTON')).toBe(false)
    expect(basiliEnter({ key: 'ArrowDown', repeat: true }, 'SELECT')).toBe(false)
    expect(basiliEnter({ key: 'Enter', repeat: true }, 'TEXTAREA')).toBe(false)
    expect(basiliEnter({ key: 'Enter', repeat: true }, 'textarea')).toBe(false)
  })
})

describe('pencere: kaynak', () => {
  const kaynak = readFileSync(join(__dirname, '..', '..', 'components', 'ui', 'Modal.tsx'), 'utf8')

  // Bağlantının TAMAMI aranır: koşul ters çevrilse, olay yutulmasa ya da çağrı silinse de kalır.
  it('koruma, pencerenin içindeki her düğmeden ÖNCE çalışır (yakalama aşaması) ve geçersiz olayı yutar', () => {
    expect(kaynak).toContain('koruma.acildi(performance.now())')
    // tıklamanın yapıldığı an: olayın kendi zaman damgası
    expect(kaynak).toMatch(/onClickCapture=\{\(e\) => \{\s*if \(!koruma\.tikGecerli\(e\.timeStamp, e\.detail\)\) yut\(e\)\s*\}\}/)
    expect(kaynak).toMatch(/onKeyDownCapture=\{\(e\) => \{\s*if \(basiliEnter\(e, \(e\.target as HTMLElement\)\.tagName\)\) yut\(e\)\s*\}\}/)
    expect(kaynak).toMatch(/const yut = \(e: React\.SyntheticEvent\) => \{\s*e\.preventDefault\(\)\s*e\.stopPropagation\(\)\s*\}/)
  })

  it('arka plan: yalnız tek tık kapatır, kapatılamayan pencereyi kapatmaz; basış odağı oynatmaz', () => {
    expect(kaynak).toMatch(/const arkaPlanTiki = \(e: React\.MouseEvent\) => \{\s*if \(e\.detail <= 1 && !kapatilamaz\) onKapat\(\)\s*\}/)
    expect(kaynak).toMatch(/bg-slate-900\/40" onMouseDown=\{\(e\) => e\.preventDefault\(\)\} onClick=\{arkaPlanTiki\}/)
  })

  it('pencere sayfanın en üst katmanında çizilir (açıldığı satırın saydamlığını ve katmanını almaz)', () => {
    expect(kaynak).toMatch(/import \{ createPortal \} from 'react-dom'/)
    expect(kaynak).toMatch(/return createPortal\(/)
    expect(kaynak).toMatch(/document\.body,\s*\)/)
  })
})
