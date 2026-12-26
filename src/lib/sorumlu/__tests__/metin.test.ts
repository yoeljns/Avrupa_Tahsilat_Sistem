import { describe, expect, it } from 'vitest'
import { adAnahtari, kodAnahtari, sozcukler, unvanGovdesi, unvanSozcukleri } from '@/lib/sorumlu/metin'

describe('ad karşılaştırması', () => {
  it('Türkçe harf, büyük / küçük harf, noktalama ve boşluk farkı aynı anahtarı verir', () => {
    for (const s of ['ÇAĞDAŞ BOYA', 'Çağdaş Boya', 'cagdas  boya', ' CAGDAS-BOYA. ', 'ÇAĞDAŞ/BOYA']) expect(adAnahtari(s)).toBe('CAGDAS BOYA')
    expect(adAnahtari('Işık İnşaat')).toBe('ISIK INSAAT')
    expect(adAnahtari('ışık inşaat')).toBe('ISIK INSAAT')
    // birleşen işaretle yazılmış harf (başka programdan kopyalanan metin)
    expect(adAnahtari('ÇAĞDAŞ'.normalize('NFD'))).toBe('CAGDAS')
    // şapkalı harf
    expect(adAnahtari('KÂMİL')).toBe('KAMIL')
  })

  it('art arda tek harfler birleşir: A.B.C. = ABC, A.Ş. = AŞ', () => {
    expect(sozcukler('A.B.C. Yapı A.Ş.')).toEqual(['ABC', 'YAPI', 'AS'])
    expect(sozcukler('ABC YAPI AŞ')).toEqual(['ABC', 'YAPI', 'AS'])
    expect(sozcukler('M. ALİ')).toEqual(['M', 'ALI'])
  })

  it('boş ve yalnız noktalama: anahtar boş', () => {
    for (const s of ['', '   ', '—', '...', '-']) expect(adAnahtari(s)).toBe('')
  })
})

describe('kod karşılaştırması', () => {
  it('boşluk ve büyük / küçük harf önemsiz; Türkçe harf KORUNUR', () => {
    expect(kodAnahtari(' 34  t01 ')).toBe('34T01')
    expect(kodAnahtari('34T01')).toBe('34T01')
    expect(kodAnahtari('34 ö02')).toBe('34Ö02')
    expect(kodAnahtari('34 O02')).not.toBe(kodAnahtari('34 Ö02'))
    expect(kodAnahtari('54 Ç03')).not.toBe(kodAnahtari('54 C03'))
  })
})

describe('unvan gövdesi', () => {
  it('ayırt etmeyen ekler atılır; ilk sözcük her zaman kalır', () => {
    expect(unvanGovdesi('ÇAĞDAŞ BOYA SAN. VE TİC. LTD. ŞTİ.')).toEqual(['CAGDAS', 'BOYA'])
    expect(unvanGovdesi('ÇAĞDAŞ BOYA SANAYİ VE TİCARET LİMİTED ŞİRKETİ')).toEqual(['CAGDAS', 'BOYA'])
    expect(unvanGovdesi('Çağdaş Boya A.Ş.')).toEqual(['CAGDAS', 'BOYA'])
    expect(unvanGovdesi('SAN BOYA TİC.')).toEqual(['SAN', 'BOYA'])
    expect(unvanGovdesi('AS YAPI MARKET')).toEqual(['AS', 'YAPI', 'MARKET'])
  })

  it('bütün sözcükler: ekler atılmaz, tek yazıma çevrilir (SANAYİ = SAN., LİMİTED ŞİRKETİ = LTD. ŞTİ.)', () => {
    for (const s of ['ÇAĞDAŞ BOYA SAN. VE TİC. LTD. ŞTİ.', 'Çağdaş Boya Sanayi ve Ticaret Limited Şirketi', 'çağdaş boya sanayii ticareti ltd']) {
      expect(unvanSozcukleri(s), s).toEqual(['CAGDAS', 'BOYA', 'SAN', 'TIC', 'LTD'])
    }
    expect(unvanSozcukleri('ADA A.Ş.')).toEqual(unvanSozcukleri('ADA ANONİM ŞİRKETİ'))
    expect(unvanSozcukleri('ADA İTHALAT İHRACAT PAZARLAMA')).toEqual(['ADA', 'ITH', 'IHR', 'PAZ'])
    // ilk sözcük ek değildir: 'SANAYİ BOYA' ile 'SAN BOYA' ayrı adlardır
    expect(unvanSozcukleri('SANAYİ BOYA')).toEqual(['SANAYI', 'BOYA'])
    expect(unvanSozcukleri('VE YAPI')).toEqual(['VE', 'YAPI'])
    expect(unvanSozcukleri('...')).toEqual([])
  })

  it('işi anlatan sözcük (BOYA, YAPI, OTO) ek değildir: firmaları ayırır', () => {
    expect(unvanGovdesi('ÇAĞDAŞ OTO LTD')).not.toEqual(unvanGovdesi('ÇAĞDAŞ BOYA LTD'))
  })
})
