/**
 * API uçlarının kaynak taraması: her işleyicinin (GET / POST / PUT / PATCH / DELETE) İLK
 * deyimi oturum ve rol denetimidir — `const session = await apiSession([...])`.
 * Denetimi başka yoldan yapan uçlar aşağıdaki açık listededir; listeye yeni uç eklemek
 * bilinçli bir karardır (gerekçesiyle). Yeni eklenen her uç bu testten geçmek zorundadır.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const API = join(__dirname, '..', '..', 'app', 'api')
const YONTEMLER = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])

/** apiSession ile başlamayan uçlar ve neden başlamadıkları. */
const MUAF: Record<string, string> = {
  'saglik/route.ts': 'herkese açık durum ucu; ayrıntı yalnız gizli anahtarla',
  'auth/login/route.ts': 'oturum burada açılır; deneme sınırı ve sabit süreli yanıt kendi içinde',
  'auth/logout/route.ts': 'oturumu kapatır; oturumu olmayan da çağırabilir',
  'auth/password/route.ts': 'geçici şifreli (henüz tam oturumu olmayan) kullanıcı da çağırır; oturumDurumu ile denetler',
  'setup/route.ts': 'ilk kurulum: henüz kullanıcı yok; kurulum anahtarı + deneme sınırı',
  'cron/gece-hesabi/route.ts': 'zamanlayıcı çağırır; CRON_SECRET ile denetler',
  'cron/gunluk-isler/route.ts': 'zamanlayıcı çağırır; CRON_SECRET zorunludur (anahtarsız kipi yoktur)',
}

function rotaDosyalari(dizin: string): string[] {
  return readdirSync(dizin, { withFileTypes: true }).flatMap((g) => {
    const yol = join(dizin, g.name)
    if (g.isDirectory()) return rotaDosyalari(yol)
    return g.name === 'route.ts' ? [yol] : []
  })
}

interface Isleyici {
  dosya: string
  yontem: string
  /** ilk deyimin metni (tek satıra indirilmiş) */
  ilk: string
  /** ilk deyim `const x = await apiSession(...)` ise argüman metinleri; değilse null */
  apiSessionArgumanlari: string[] | null
}

function isleyiciler(dosyaYolu: string): Isleyici[] {
  const kaynak = readFileSync(dosyaYolu, 'utf8')
  const sf = ts.createSourceFile(dosyaYolu, kaynak, ts.ScriptTarget.Latest, true)
  const dosya = relative(API, dosyaYolu).split(sep).join('/')
  const sonuc: Isleyici[] = []

  const ekle = (yontem: string, govde: ts.ConciseBody | undefined) => {
    if (!govde || !ts.isBlock(govde)) {
      sonuc.push({ dosya, yontem, ilk: '(gövde yok)', apiSessionArgumanlari: null })
      return
    }
    const ilkDeyim = govde.statements[0]
    let argumanlar: string[] | null = null
    if (ilkDeyim && ts.isVariableStatement(ilkDeyim)) {
      const bildirim = ilkDeyim.declarationList.declarations[0]
      const deger = bildirim?.initializer
      if (deger && ts.isAwaitExpression(deger) && ts.isCallExpression(deger.expression)) {
        const cagri = deger.expression
        if (ts.isIdentifier(cagri.expression) && cagri.expression.text === 'apiSession') {
          argumanlar = cagri.arguments.map((a) => a.getText(sf))
        }
      }
    }
    sonuc.push({ dosya, yontem, ilk: (ilkDeyim?.getText(sf) ?? '(boş gövde)').replace(/\s+/g, ' ').slice(0, 120), apiSessionArgumanlari: argumanlar })
  }

  for (const d of sf.statements) {
    const disaAcik = ts.canHaveModifiers(d) && (ts.getModifiers(d) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (!disaAcik) continue
    if (ts.isFunctionDeclaration(d) && d.name && YONTEMLER.has(d.name.text)) ekle(d.name.text, d.body)
    if (ts.isVariableStatement(d)) {
      for (const b of d.declarationList.declarations) {
        if (!ts.isIdentifier(b.name) || !YONTEMLER.has(b.name.text)) continue
        const deger = b.initializer
        if (deger && (ts.isArrowFunction(deger) || ts.isFunctionExpression(deger))) ekle(b.name.text, deger.body)
        else sonuc.push({ dosya, yontem: b.name.text, ilk: '(işlev değil: başka yerden aktarılmış işleyici)', apiSessionArgumanlari: null })
      }
    }
    // `export { GET } from '…'` / `export * from '…'`: işleyici başka dosyada, denetlenemez
    if (ts.isExportDeclaration(d)) sonuc.push({ dosya, yontem: '(yeniden dışa aktarım)', ilk: d.getText(sf).slice(0, 120), apiSessionArgumanlari: null })
  }
  return sonuc
}

const TUMU = rotaDosyalari(API).flatMap(isleyiciler)

describe('API uçları: ilk satır yetki denetimi', () => {
  it('tarama uçları buluyor', () => {
    expect(TUMU.length).toBeGreaterThan(25)
    expect(new Set(TUMU.map((u) => u.dosya)).size).toBe(rotaDosyalari(API).length) // işleyicisi bulunamayan dosya yok
  })

  it('muaf olmayan her işleyicinin ilk deyimi apiSession çağrısıdır', () => {
    const eksik = TUMU.filter((u) => !(u.dosya in MUAF) && u.apiSessionArgumanlari === null).map((u) => `${u.yontem} ${u.dosya} → ${u.ilk}`)
    expect(eksik).toEqual([])
  })

  it('durum değiştiren işleyiciler rolü açıkça sayar (rolsüz apiSession() yalnız okumada)', () => {
    const rolsuz = TUMU.filter((u) => !(u.dosya in MUAF) && u.yontem !== 'GET' && u.yontem !== 'HEAD')
      .filter((u) => !u.apiSessionArgumanlari || !/^\[\s*'[a-z_]+'/.test(u.apiSessionArgumanlari[0] ?? ''))
      .map((u) => `${u.yontem} ${u.dosya} → ${u.ilk}`)
    expect(rolsuz).toEqual([])
  })

  it('muaf listesi güncel: her girdinin dosyası var ve gerçekten apiSession ile başlamıyor', () => {
    const dosyalar = new Set(TUMU.map((u) => u.dosya))
    for (const dosya of Object.keys(MUAF)) {
      expect(dosyalar.has(dosya), `${dosya} artık yok: listeden çıkarın`).toBe(true)
      const bas = TUMU.filter((u) => u.dosya === dosya)
      expect(
        bas.some((u) => u.apiSessionArgumanlari === null),
        `${dosya} artık apiSession ile başlıyor: listeden çıkarın`,
      ).toBe(true)
    }
  })
})
