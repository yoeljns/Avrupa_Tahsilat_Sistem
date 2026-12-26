import { describe, expect, it } from 'vitest'
import { takmaAdOku, takmaAdYaz } from '@/lib/sorumlu/takmaAd'

describe('firma_eslestirme.json', () => {
  it('eski aracın biçimi ve düz biçim okunur; ad harf katlamalı aranır', () => {
    const r = takmaAdOku(
      JSON.stringify({ 'ÖRNEK KISA': { cariler_kod: '34 T01', cariler_unvan: 'ÖRNEK KISA BOYA LTD' }, 'Düz Ad': '06 Ö02', 'BAŞKA ALAN': { kod: ' 35 A01 ' } }),
    )
    expect(r.ok && Object.fromEntries(r.adlar)).toEqual({ 'ORNEK KISA': ['34 T01'], 'DUZ AD': ['06 Ö02'], 'BASKA ALAN': ['35 A01'] })
    expect(r.ok && r.atlanan).toBe(0)
  })

  it('harf katlamalı aynı ad iki kez geçiyorsa kodların hepsi tutulur; yazımı farklı aynı kod birdir', () => {
    const r = takmaAdOku(JSON.stringify({ 'ÇINAR': '34 T01', cinar: '34 T02', 'Çınar ': { kod: '34t01' }, 'ÖZ': '34 Ö02', oz: '34 O02' }))
    // Türkçe harf kodda anlamlıdır: 34 Ö02 ile 34 O02 iki ayrı koddur
    expect(r.ok && Object.fromEntries(r.adlar)).toEqual({ CINAR: ['34 T01', '34 T02'], OZ: ['34 Ö02', '34 O02'] })
  })

  it('kodu olmayan kayıt atlanır ve SAYILIR (sessizce değil)', () => {
    const r = takmaAdOku(JSON.stringify({ A1: { cariler_kod: '34 T01' }, A2: { cariler_kod: null }, A3: {}, A4: '', '...': '34 T02', A5: 12 }))
    expect(r.ok && r.adlar.size).toBe(1)
    expect(r.ok && r.atlanan).toBe(5)
  })

  it('dosya başındaki BOM okumayı bozmaz', () => {
    expect(takmaAdOku('\uFEFF{"AD":"34 T01"}').ok).toBe(true)
  })

  it('bozuk ya da boş dosya: açık ileti, çökme yok', () => {
    for (const metin of ['', '{', '[]', '["a"]', 'null', '12', '"x"', '{}', '{"AD": {"baska": 1}}']) {
      const r = takmaAdOku(metin)
      expect(r.ok, metin).toBe(false)
      expect(!r.ok && r.ileti).toContain('cariler_kod')
    }
  })

  it('yaz → oku gidiş dönüşü; sıra ada göre, çıktı kararlı', () => {
    const metin = takmaAdYaz([
      { ad: 'ZEYTİN', kod: '34 Z01', unvan: 'ZEYTİN LTD' },
      { ad: 'ÇINAR', kod: '34 Ç01', unvan: 'ÇINAR "A" LTD' },
      { ad: 'ADA', kod: '34 A01', unvan: 'ADA LTD' },
    ])
    expect(Object.keys(JSON.parse(metin))).toEqual(['ADA', 'ZEYTİN', 'ÇINAR'])
    const r = takmaAdOku(metin)
    expect(r.ok && Object.fromEntries(r.adlar)).toEqual({ ADA: ['34 A01'], CINAR: ['34 Ç01'], ZEYTIN: ['34 Z01'] })
  })

  it('yüklenen dosyanın kayıtları yeni dosyada aynen durur; aynı adın eskisi yenilenir', () => {
    const eski = { 'ADA': { cariler_kod: '34 A01', cariler_unvan: 'ADA LTD', guven: 0.9 }, 'ESKİ NOT': { cariler_kod: null }, 'Çınar': '34 Ç09' }
    const r = takmaAdOku(JSON.stringify(eski))
    if (!r.ok) throw new Error(r.ileti)
    const yeni = JSON.parse(takmaAdYaz([{ ad: 'ÇINAR', kod: '34 Ç01', unvan: 'ÇINAR LTD' }, { ad: 'BADEM', kod: '34 B01', unvan: 'BADEM LTD' }], r.ham))
    expect(yeni).toEqual({
      ADA: eski.ADA,
      BADEM: { cariler_kod: '34 B01', cariler_unvan: 'BADEM LTD' },
      'ESKİ NOT': eski['ESKİ NOT'],
      'ÇINAR': { cariler_kod: '34 Ç01', cariler_unvan: 'ÇINAR LTD' },
    })
    expect(Object.keys(yeni)).toEqual(['ADA', 'BADEM', 'ESKİ NOT', 'ÇINAR'])
  })
})
