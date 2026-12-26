import { describe, expect, it } from 'vitest'
import {
  BOS_SECIMLER,
  SATIR_DURUMLARI,
  eslestirmeKayitlari,
  firmaBul,
  firmaDizini,
  firmaYazisi,
  kisaAdAnahtari,
  kisaAdDerecesi,
  onizle,
  sorumluBul,
  sorumluYazisi,
  uzerineAnahtari,
  type Firma,
  type Hesap,
  type Secimler,
} from '@/lib/sorumlu/eslestir'
import type { KaynakSatiri } from '@/lib/sorumlu/liste'
import { BOS_TAKMA_ADLAR, type TakmaAdlar } from '@/lib/sorumlu/takmaAd'

// Bütün adlar ve hesaplar uydurmadır.
const f = (kod: string, ad: string, sorumlu: string | null = null): Firma => ({ id: `id-${kod}`, kod, ad, sorumlu })
const FIRMALAR: Firma[] = [
  f('34 T01', 'ÖRNEK BOYA SAN. VE TİC. LTD. ŞTİ.'),
  f('34 T02', 'ÖRNEKLER YAPI MARKET A.Ş.'),
  f('34 O02', 'ORMAN HIRDAVAT TİC. LTD. ŞTİ.'),
  f('34 Ö02', 'ÖZ KARDEŞ KİMYA SAN. LTD. ŞTİ.'),
  f('06 D01', 'DENEME OTO BOYA LTD. ŞTİ.'),
  f('06 D02', 'DENEME OTO YEDEK PARÇA LTD. ŞTİ.'),
  f('35 A01', 'A.B.C. TEKNİK MALZEME A.Ş.'),
  f('35 K01', 'YILDIZ YAPI LTD. ŞTİ.'),
  f('35 K02', 'YILDIZ YAPI A.Ş.'),
  f('16 M01', 'MERKEZ YILDIRIM TİCARET', 'eski@ornek.test'),
]
const DIZIN = firmaDizini(FIRMALAR)
const bul = (yazi: string, takma: TakmaAdlar = BOS_TAKMA_ADLAR) => firmaBul(yazi, DIZIN, takma)
const kod = (r: ReturnType<typeof bul>) => (r.tur === 'bulundu' ? `${r.yol}:${r.firma.kod}` : r.tur === 'secim' ? `${r.neden}?${r.adaylar.map((a) => a.kod).join(',')}` : `yok(${r.yakin.map((a) => a.kod).join(',')})`)

const h = (email: string, ad: string | null, rol = 'pazarlamaci', aktif = true): Hesap => ({ email, ad, rol, aktif })
const HESAPLAR: Hesap[] = [
  h('ali@ornek.test', 'Ali Yılmaz'),
  h('ayse@ornek.test', 'Ayşe Demir'),
  h('mehmet.kaya@ornek.test', 'Mehmet Kaya'),
  h('mehmet.tas@ornek.test', 'Mehmet Taş'),
  h('eski@ornek.test', 'Eski Çalışan', 'pazarlamaci', false),
  h('mudur@ornek.test', 'Genel Müdür', 'yonetici'),
]
const kim = (yazi: string) => {
  const r = sorumluBul(yazi, HESAPLAR)
  if (r.tur === 'bulundu') return `${r.yol}:${r.hesap.email}`
  if (r.tur === 'secim') return `?${r.adaylar.map((a) => a.email).join(',')}`
  return r.tur === 'yok' ? `yok:${r.neden}` : 'bos'
}

describe('firma eşleştirme', () => {
  it('1. kod: boşluk ve büyük / küçük harf önemsiz', () => {
    for (const s of ['34 T01', '34T01', ' 34  t01 ']) expect(kod(bul(s))).toBe('kod:34 T01')
  })

  it('1. kodda Türkçe harf ANLAMLIDIR: harfi tutan kendiliğinden, tutmayan sorulur', () => {
    expect(kod(bul('34 O02'))).toBe('kod:34 O02')
    expect(kod(bul('34 Ö02'))).toBe('kod:34 Ö02')
    expect(kod(bul('34 ö02'))).toBe('kod:34 Ö02')
    const yalnizO = firmaDizini([f('34 Ö02', 'ÖZ KARDEŞ')])
    expect(kod(firmaBul('34 O02', yalnizO, BOS_TAKMA_ADLAR))).toBe('benzer_kod?34 Ö02')
  })

  it('1. boşluk dışında aynı iki kod varsa sorulur (yanlışına atanmaz)', () => {
    const d = firmaDizini([f('34 T01', 'BİRİNCİ'), f('34T01', 'İKİNCİ')])
    expect(kod(firmaBul('34 T01', d, BOS_TAKMA_ADLAR))).toBe('benzer_kod?34 T01,34T01')
  })

  it('2. eşleştirme dosyası: kısa ad → kod', () => {
    const takma = new Map([['YILDIZ', ['35 K02']], ['34 O01', ['06 D01']], ['ORNEK BOYA', ['34 T02']]])
    expect(kod(bul('Yıldız', takma))).toBe('dosya:35 K02')
    // kod gibi görünen ad: dosyada varsa benzer kod sorulmaz (kullanıcı daha önce söylemiş)
    expect(kod(firmaBul('34 O01', firmaDizini([f('34 Ö01', 'BAŞKA'), f('06 D01', 'DENEME')]), takma))).toBe('dosya:06 D01')
    // dosya, unvandan bulunana yeğlenir; tam tutan kod ise dosyadan önce gelir
    expect(kod(bul('ÖRNEK BOYA', takma))).toBe('dosya:34 T02')
    expect(kod(bul('34 T01', new Map([['34 T01', ['34 T02']]])))).toBe('kod:34 T01')
  })

  it('2. dosyadaki kod sistemde yoksa ya da ad dosyada iki kodla geçiyorsa SORULUR', () => {
    expect(kod(bul('ORMAN', new Map([['ORMAN', ['99 X99']]])))).toBe('dosya?34 O02')
    expect(kod(bul('ÖRNEK BOYA', new Map([['ORNEK BOYA', ['99 X99']]])))).toBe('dosya?34 T01')
    expect(kod(bul('DENEME', new Map([['DENEME', ['99 X99']]])))).toBe('dosya?06 D01,06 D02')
    // dosyadaki kodun yalnız harf işareti farklıysa o firma da aday olur, başta
    expect(kod(bul('BAŞKA', new Map([['BASKA', ['35 Â01']]])))).toBe('dosya?35 A01')
    expect(kod(bul('ORMAN', new Map([['ORMAN', ['35 Â01']]])))).toBe('dosya?35 A01,34 O02')
    expect(kod(bul('ORMAN', new Map([['ORMAN', ['34 T01', '34 T02']]])))).toBe('dosya?34 T01,34 T02,34 O02')
    // hiçbir ipucu yoksa: eşleşmedi
    expect(kod(bul('BAŞKA', new Map([['BASKA', ['99 X99']]])))).toBe('yok()')
  })

  it('3. tam ad: harf katlamalı eşitlik; aynı adda iki firma sorulur', () => {
    expect(kod(bul('örnek boya san ve tic ltd şti'))).toBe('ad:34 T01')
    const ikiz = firmaDizini([f('01 A01', 'İKİZ LTD.'), f('01 A02', 'İKİZ LTD')])
    expect(kod(firmaBul('ikiz ltd', ikiz, BOS_TAKMA_ADLAR))).toBe('ayni_ad?01 A01,01 A02')
  })

  it('3. tam ad: yalnız unvan ekiyle ayrılan başka firma varsa tam tutan da sorulur, başta', () => {
    const d = firmaDizini([f('01 A01', 'ADA YAPI A.Ş.'), f('01 A02', 'ADA YAPI')])
    expect(kod(firmaBul('ADA YAPI', d, BOS_TAKMA_ADLAR))).toBe('ayni_ad?01 A02,01 A01')
    expect(kod(firmaBul('ADA YAPI AŞ', d, BOS_TAKMA_ADLAR))).toBe('ad:01 A01') // yazılan ek öteki firmada yok
    expect(kod(firmaBul('ADA YAPI ANONİM ŞİRKETİ', d, BOS_TAKMA_ADLAR))).toBe('unvan:01 A01')
  })

  it('4. unvan ekleri atılınca eşit ve benzeri yoksa kendiliğinden; benzeri varsa sorulur', () => {
    expect(kod(bul('ÖRNEK BOYA'))).toBe('unvan:34 T01')
    expect(kod(bul('A.B.C. Teknik Malzeme'))).toBe('unvan:35 A01')
    expect(kod(bul('ABC TEKNİK MALZEME'))).toBe('unvan:35 A01')
    // iki ayrı firma, tek fark unvan eki; ek de yazılmışsa hangisi olduğu bellidir
    expect(kod(bul('YILDIZ YAPI'))).toBe('ayni_ad?35 K01,35 K02')
    expect(kod(bul('YILDIZ YAPI LTD'))).toBe('unvan:35 K01')
    expect(kod(bul('Yıldız Yapı Limited Şirketi'))).toBe('unvan:35 K01')
    expect(kod(bul('YILDIZ YAPI A.Ş.'))).toBe('ad:35 K02')
    // gövdesi eşit olan var ama aynı sözcüklerle başlayan BAŞKA firma da var: eşit olan başta
    const d = firmaDizini([f('01 A01', 'ÇINAR YAPI MARKET LTD'), f('01 A02', 'ÇINAR YAPI LTD')])
    expect(kod(firmaBul('ÇINAR YAPI', d, BOS_TAKMA_ADLAR))).toBe('kisa_ad?01 A02,01 A01')
  })

  it('4. yazılan ek (SAN, PAZARLAMA …) atılıp başka firmaya KESİN denmez', () => {
    const d = firmaDizini([f('01 A01', 'ÖZ BOYA LTD. ŞTİ.'), f('01 A02', 'ÖZSAN BOYA LTD. ŞTİ.'), f('01 A03', 'KAYA TİCARET')])
    // 'ÖZ-SAN' bitişik yazılan firmadır: öneri olarak gelir, 'ÖZ BOYA' değil
    expect(kod(firmaBul('ÖZ-SAN BOYA', d, BOS_TAKMA_ADLAR))).toBe('kisa_ad:01 A02')
    expect(kod(firmaBul('ÖZ SAN BOYA', d, BOS_TAKMA_ADLAR))).toBe('kisa_ad:01 A02')
    // ekin karşılığı hiçbir firmada yoksa: eksiz adı tutan firma yalnız ADAYDIR
    expect(kod(firmaBul('KAYA PAZARLAMA', d, BOS_TAKMA_ADLAR))).toBe('ek_farkli?01 A03')
    expect(kod(firmaBul('ÖZ BOYA A.Ş.', d, BOS_TAKMA_ADLAR))).toBe('ek_farkli?01 A01')
    expect(kod(firmaBul('KAYA TİC.', d, BOS_TAKMA_ADLAR))).toBe('unvan:01 A03')
  })

  it('5. kısa ad unvanın başını tek firmada tutuyorsa öneri; bitişik yazım ve kısaltma dahil', () => {
    expect(kod(bul('ORMAN'))).toBe('kisa_ad:34 O02')
    expect(kod(bul('ÖZKARDEŞ'))).toBe('kisa_ad:34 Ö02')
    expect(kod(bul('ÖZ KARDEŞ'))).toBe('kisa_ad:34 Ö02')
    expect(kod(bul('ABC'))).toBe('kisa_ad:35 A01')
    expect(kod(bul('DENEME YEDEK'))).toBe('kisa_ad:06 D02')
    // tam sözcük, kısaltmaya yeğlenir: ÖRNEK → 'ÖRNEK BOYA' ('ÖRNEKLER YAPI' değil)
    expect(kod(bul('ÖRNEK'))).toBe('kisa_ad:34 T01')
    expect(kod(bul('ÖRNEKLER'))).toBe('kisa_ad:34 T02')
    expect(kod(bul('DENEME OTO YED.'))).toBe('kisa_ad:06 D02')
  })

  it('5. öneride, aynı yazıya daha zayıf uyan öteki firmalar da söylenir', () => {
    const benzer = (yazi: string, takma?: TakmaAdlar) => {
      const r = bul(yazi, takma)
      return r.tur === 'bulundu' ? r.benzerler.map((x) => x.kod) : null
    }
    expect(benzer('ÖRNEK')).toEqual(['34 T02']) // 'ÖRNEKLER' kısaltma olarak uyar
    expect(benzer('YILDIZ')).toBeNull()
    expect(benzer('ORMAN')).toEqual([])
    // kesin bulunanda başka aday aranmaz
    expect(benzer('34 T01')).toEqual([])
    expect(benzer('ÖRNEK', new Map([['ORNEK', ['34 T01']]]))).toEqual([])
  })

  it('6. birden çok aday ya da yalnız unvanın içinde geçen ad: SEÇİM, kendiliğinden değil', () => {
    expect(kod(bul('DENEME'))).toBe('kisa_ad?06 D01,06 D02')
    expect(kod(bul('DENEME OTO'))).toBe('kisa_ad?06 D01,06 D02')
    // unvanın içinde geçiyor: tek aday olsa da sorulur
    expect(kod(bul('YILDIRIM'))).toBe('icinde?16 M01')
    expect(kod(bul('KARDEŞ'))).toBe('icinde?34 Ö02')
  })

  it('7. eşleşmedi: ortak sözcüğü olanlar yakın öneri; harf benzerliğiyle tahmin YOK', () => {
    expect(kod(bul('BAŞKA BOYA'))).toBe('yok(06 D01,34 T01)')
    expect(kod(bul('ORNAK'))).toBe('yok()')
    expect(kod(bul('ORMEN HIRDAVAT'))).toBe('yok(34 O02)')
    for (const s of ['', '  ', '—', '...']) expect(kod(bul(s))).toBe('yok()')
  })

  it('yakın öneri en çok 8 firmadır', () => {
    const d = firmaDizini(Array.from({ length: 20 }, (_, i) => f(`01 A${String(i).padStart(2, '0')}`, `FİRMA${i} BOYA`)))
    const r = firmaBul('BİLİNMEYEN BOYA', d, BOS_TAKMA_ADLAR)
    expect(r.tur === 'yok' && r.yakin.length).toBe(8)
  })

  it('iki harfli kısaltma sözcük sayılmaz (AL ≠ ALTIN)', () => {
    expect(kisaAdDerecesi(['AL'], ['ALTIN', 'YAPI'])).toBe(0)
    expect(kisaAdDerecesi(['ALT'], ['ALTIN', 'YAPI'])).toBe(2)
    expect(kisaAdDerecesi(['ALTIN'], ['ALTIN', 'YAPI'])).toBe(1)
    expect(kisaAdDerecesi(['YAPI'], ['ALTIN', 'YAPI'])).toBe(3)
    expect(kisaAdDerecesi(['YAPI', 'ALTIN'], ['ALTIN', 'YAPI'])).toBe(0)
    expect(kisaAdDerecesi([], ['ALTIN'])).toBe(0)
  })
})

describe('sorumlu eşleştirme', () => {
  it('e-posta, tam ad ve e-postanın @ öncesi kesindir', () => {
    expect(kim('ALI@Ornek.test')).toBe('eposta:ali@ornek.test')
    expect(kim('ali yılmaz')).toBe('ad:ali@ornek.test')
    expect(kim('ALİ')).toBe('ad:ali@ornek.test')
    expect(kim('ALI')).toBe('ad:ali@ornek.test')
    // hesabın adı başka yazılmışsa da e-postanın @ öncesi tutar (uygulamanın kendi Excel'indeki yazım)
    expect(sorumluBul('MEHMET.KAYA', [h('mehmet.kaya@ornek.test', 'M. Kaya')])).toMatchObject({ tur: 'bulundu', yol: 'ad' })
    expect(sorumluBul('MEHMET.KAYA', [h('mehmet.kaya@ornek.test', null)])).toMatchObject({ tur: 'bulundu', yol: 'ad' })
  })

  it('biri adıyla, öteki e-postasıyla tutan iki hesap: kesin değil, sorulur', () => {
    const iki = [h('can@ornek.test', 'Can Er'), h('c.demir@ornek.test', 'Can')]
    expect(sorumluBul('CAN', iki)).toEqual({ tur: 'secim', adaylar: iki })
    expect(sorumluBul('CAN', [iki[0], { ...iki[1], aktif: false }])).toMatchObject({ tur: 'bulundu', hesap: { email: 'can@ornek.test' } })
  })

  it('kısaltma kesin DEĞİLDİR: tek aday olsa da kullanıcı seçer', () => {
    expect(kim('AYŞE D.')).toBe('?ayse@ornek.test')
    expect(kim('MEHMET')).toBe('?mehmet.kaya@ornek.test,mehmet.tas@ornek.test')
    expect(kim('M. TAŞ')).toBe('?mehmet.tas@ornek.test')
  })

  it('pasif hesap ve başka rol bilinmeyen sorumludur, nedeniyle', () => {
    expect(kim('Eski Çalışan')).toBe('yok:pasif')
    expect(kim('eski@ornek.test')).toBe('yok:pasif')
    expect(kim('ESK')).toBe('yok:pasif')
    expect(kim('Genel Müdür')).toBe('yok:rol')
    expect(kim('mudur@ornek.test')).toBe('yok:rol')
    expect(kim('HASAN')).toBe('yok:hesap_yok')
    expect(kim('hasan@ornek.test')).toBe('yok:hesap_yok')
  })

  it('boş ya da yalnız işaret olan hücre: sorumlu yazılmamış', () => {
    for (const s of ['', '  ', '-', '—', '...', '"', '@']) expect(kim(s), s).toBe('bos')
  })

  it('aynı adda iki aktif hesap: seçim; biri pasifse aktif olan kesindir', () => {
    const iki = [h('can1@ornek.test', 'Can Er'), h('can2@ornek.test', 'Can Er')]
    expect(sorumluBul('CAN ER', iki)).toMatchObject({ tur: 'secim' })
    expect(sorumluBul('CAN ER', [iki[0], { ...iki[1], aktif: false }])).toMatchObject({ tur: 'bulundu', hesap: { email: 'can1@ornek.test' } })
  })
})

describe('önizleme', () => {
  const satir = (firma: string, sorumlu: string, i = 0): KaynakSatiri => ({ satirNo: i + 1, firma, sorumlu })
  const liste = (...satirlar: Array<[string, string]>) => satirlar.map(([a, b], i) => satir(a, b, i))
  const calistir = (l: KaynakSatiri[], secimler: Partial<Secimler> = {}, dizin = DIZIN) => onizle(l, dizin, HESAPLAR, BOS_TAKMA_ADLAR, { ...BOS_SECIMLER, ...secimler })
  const durumlar = (l: KaynakSatiri[], secimler: Partial<Secimler> = {}, dizin = DIZIN) => calistir(l, secimler, dizin).satirlar.map((s) => s.durum)
  /** Ekrandaki "kontrol ettim" kutusu: o anda görünen kısa ad eşleşmelerinin hepsi */
  const kontrolEttim = (l: KaynakSatiri[], secimler: Partial<Secimler> = {}): Partial<Secimler> => ({ ...secimler, kisaAdOnayi: new Set(calistir(l, secimler).kisaAdlar) })
  /** 16 M01 satırındaki "Üzerine yaz: ESKI → ALI" kutusu */
  const USTUNE_ALI = new Set([uzerineAnahtari('id-16 M01', 'eski@ornek.test', 'ali@ornek.test')])

  it('şartnamedeki dört senaryo: tam eşleşme, belirsiz kısa ad, eşleşmeyen ad, bilinmeyen sorumlu', () => {
    const o = calistir(liste(['34 T01', 'ALİ'], ['DENEME', 'ALİ'], ['BAŞKA', 'ALİ'], ['34 T02', 'HASAN']))
    expect(o.satirlar.map((s) => s.durum)).toEqual(['atanacak', 'firma_secimi', 'firma_yok', 'sorumlu_yok'])
    expect(o.atamalar).toEqual([{ firmId: 'id-34 T01', email: 'ali@ornek.test', eski: null }])
  })

  it('her kaynak satırı tam bir durumda sayılır (karışık liste)', () => {
    const l = liste(['34 T01', 'ALİ'], ['34 T01', 'ALİ'], ['DENEME', 'ALİ'], ['?', 'ALİ'], ['34 T02', ''], ['34 O02', 'MEHMET'], ['16 M01', 'ALİ'], ['35 A01', 'ALİ'], ['35 A01', 'ayse@ornek.test'], ['06 D01', 'HASAN'])
    const o = calistir(l)
    expect(o.satirlar).toHaveLength(l.length)
    expect(SATIR_DURUMLARI.reduce((t, d) => t + o.sayilar[d], 0)).toBe(l.length)
    expect(o.sayilar).toEqual({ atanacak: 1, uzerine: 1, firma_secimi: 1, sorumlu_secimi: 1, celiski: 2, firma_yok: 1, sorumlu_yok: 1, sorumlu_bos: 1, zaten: 0, yinelenen: 1, cikarildi: 0 })
  })

  it('kısa addan eşleşen satır “kontrol ettim” denmeden atanmaz', () => {
    const l = liste(['ORMAN', 'ALİ'], ['34 T01', 'ALİ'])
    const once = calistir(l)
    expect(once).toMatchObject({ kisaAdlar: [kisaAdAnahtari('id-34 O02', 'orman')], kisaAdOnayli: false })
    expect(once.atamalar.map((a) => a.firmId)).toEqual(['id-34 T01'])
    const sonra = calistir(l, kontrolEttim(l))
    expect(sonra.kisaAdOnayli).toBe(true)
    expect(sonra.atamalar.map((a) => a.firmId)).toEqual(['id-34 O02', 'id-34 T01'])
  })

  it('“kontrol ettim” dendikten sonra yeni bir kısa ad eşleşmesi çıkarsa onay düşer', () => {
    const l = liste(['ORMAN', 'ALİ'], ['ABC', 'SAHA'], ['34 T01', 'ALİ'])
    const onay = kontrolEttim(l) // ABC satırının hesabı daha seçilmemiş: ekranda yalnız ORMAN vardı
    expect(calistir(l, onay).atamalar.map((a) => a.firmId)).toEqual(['id-34 O02', 'id-34 T01'])
    const hesapSecildi = { ...onay, sorumlu: { SAHA: 'ayse@ornek.test' } }
    expect(calistir(l, hesapSecildi)).toMatchObject({ kisaAdOnayli: false, kisaAdlar: [expect.anything(), expect.anything()] })
    expect(calistir(l, hesapSecildi).atamalar.map((a) => a.firmId)).toEqual(['id-34 T01'])
    expect(calistir(l, kontrolEttim(l, hesapSecildi)).atamalar).toHaveLength(3)
    // yazılan ad aynı kalsa da başka firmaya uyar olduysa (firma listesi yenilendi) yine bakılır
    const yeniDizin = firmaDizini(FIRMALAR.map((x) => (x.kod === '34 O02' ? { ...x, id: 'id-yeni' } : x)))
    expect(calistir(liste(['ORMAN', 'ALİ']), onay, yeniDizin)).toMatchObject({ kisaAdOnayli: false, atamalar: [] })
  })

  it('kullanıcının seçimi kesin sayılır; sorumlu adı için seçim aynı adı taşıyan bütün satırlara uygulanır', () => {
    const l = liste(['DENEME', 'MEHMET'], ['34 T01', 'MEHMET'])
    const o = calistir(l, { firma: { [firmaYazisi('deneme')]: 'id-06 D02' }, sorumlu: { [sorumluYazisi('Mehmet')]: 'mehmet.tas@ornek.test' } })
    expect(o.atamalar).toEqual([
      { firmId: 'id-06 D02', email: 'mehmet.tas@ornek.test', eski: null },
      { firmId: 'id-34 T01', email: 'mehmet.tas@ornek.test', eski: null },
    ])
    expect(o.kisaAdlar).toEqual([])
  })

  it('aynı ad listede iki kez geçiyorsa her satır AYRI seçilir ve ayrı çıkarılır (aynı adlı iki firma)', () => {
    const l = liste(['YILDIZ YAPI', 'ALİ'], ['34 T01', 'ALİ'], ['YILDIZ YAPI', 'ALİ'], ['yıldız yapı', 'AYŞE DEMİR'])
    const anahtarlar = calistir(l).satirlar.map((s) => s.anahtar)
    expect(new Set(anahtarlar).size).toBe(4)
    const biri = calistir(l, { firma: { [anahtarlar[0]]: 'id-35 K01' } })
    expect(biri.satirlar.map((s) => s.durum)).toEqual(['atanacak', 'atanacak', 'firma_secimi', 'firma_secimi'])
    const o = calistir(l, { firma: { [anahtarlar[0]]: 'id-35 K01', [anahtarlar[3]]: 'id-35 K02' }, cikarilan: new Set([anahtarlar[2]]) })
    expect(o.satirlar.map((s) => s.durum)).toEqual(['atanacak', 'atanacak', 'cikarildi', 'atanacak'])
    expect(o.atamalar.map((a) => `${a.firmId} ${a.email}`)).toEqual(['id-35 K01 ali@ornek.test', 'id-34 T01 ali@ornek.test', 'id-35 K02 ayse@ornek.test'])
  })

  it('araya satır eklenince verilmiş kararlar kaybolmaz (anahtar satır numarası değildir)', () => {
    const l = liste(['DENEME', 'ALİ'], ['YILDIZ YAPI', 'ALİ'], ['YILDIZ YAPI', 'AYŞE DEMİR'])
    const [deneme, , ikinci] = calistir(l).satirlar.map((s) => s.anahtar)
    const secimler = { firma: { [deneme]: 'id-06 D01', [ikinci]: 'id-35 K02' } }
    const uzun = liste(['34 T02', 'ALİ'], ['DENEME', 'ALİ'], ['YILDIZ YAPI', 'ALİ'], ['YILDIZ YAPI', 'AYŞE DEMİR'])
    expect(durumlar(uzun, secimler)).toEqual(['atanacak', 'atanacak', 'firma_secimi', 'atanacak'])
  })

  it('geçersiz seçim (silinmiş firma, pasif hesap) yok sayılır', () => {
    expect(durumlar(liste(['DENEME', 'ALİ']), { firma: { DENEME: 'yok' } })).toEqual(['firma_secimi'])
    expect(durumlar(liste(['34 T01', 'HASAN']), { sorumlu: { HASAN: 'eski@ornek.test' } })).toEqual(['sorumlu_yok'])
  })

  it('başkasına atanmış firma satırında onay verilmeden değişmez; eski değer birlikte gönderilir', () => {
    const l = liste(['16 M01', 'ALİ'])
    expect(durumlar(l)).toEqual(['uzerine'])
    expect(calistir(l).atamalar).toEqual([])
    expect(calistir(l, { uzerineYaz: USTUNE_ALI }).atamalar).toEqual([{ firmId: 'id-16 M01', email: 'ali@ornek.test', eski: 'eski@ornek.test' }])
  })

  it('üzerine yazma onayı hedefe VE şimdiki sorumluya bağlıdır: biri değişirse onay düşer', () => {
    const l = liste(['16 M01', 'SAHA'])
    expect(calistir(l, { sorumlu: { SAHA: 'ali@ornek.test' }, uzerineYaz: USTUNE_ALI }).atamalar).toHaveLength(1)
    expect(calistir(l, { sorumlu: { SAHA: 'ayse@ornek.test' }, uzerineYaz: USTUNE_ALI }).atamalar).toEqual([])
    // bu sırada biri firmayı AYŞE'ye atadı, ekran yenilendi: "ESKİ → ALİ" onayı "AYŞE → ALİ" onayı değildir
    const yenilenen = firmaDizini(FIRMALAR.map((x) => (x.kod === '16 M01' ? { ...x, sorumlu: 'ayse@ornek.test' } : x)))
    expect(calistir(l, { sorumlu: { SAHA: 'ali@ornek.test' }, uzerineYaz: USTUNE_ALI }, yenilenen)).toMatchObject({ sayilar: { uzerine: 1 }, atamalar: [] })
  })

  it('kullanıcının çıkardığı satır atanmaz ve ayrı sayılır; aynı firmanın öteki satırını etkilemez', () => {
    const l = liste(['ORMAN', 'ALİ'], ['34 O02', 'AYŞE DEMİR'], ['HİÇBİRİ', 'ALİ'])
    expect(durumlar(l)).toEqual(['celiski', 'celiski', 'firma_yok'])
    const o = calistir(l, { cikarilan: new Set([firmaYazisi('orman'), firmaYazisi('HİÇBİRİ')]) })
    expect(o.satirlar.map((s) => s.durum)).toEqual(['cikarildi', 'atanacak', 'cikarildi'])
    expect(o.atamalar).toEqual([{ firmId: 'id-34 O02', email: 'ayse@ornek.test', eski: null }])
    expect(o.sayilar.cikarildi).toBe(2)
  })

  it('kısa addan bulunan ve başkasına atanmış firma: iki onay da gerekir', () => {
    const l = liste(['MERKEZ', 'ALİ'])
    expect(calistir(l, { uzerineYaz: USTUNE_ALI }).atamalar).toEqual([])
    expect(calistir(l, kontrolEttim(l)).atamalar).toEqual([])
    expect(calistir(l, kontrolEttim(l, { uzerineYaz: USTUNE_ALI })).atamalar).toHaveLength(1)
  })

  it('aynı liste ikinci kez: hepsi “zaten atanmış”, atama 0', () => {
    const l = liste(['34 T01', 'ALİ'], ['ORMAN', 'AYŞE DEMİR'])
    const ilk = calistir(l, kontrolEttim(l))
    const yeni = new Map(ilk.atamalar.map((a) => [a.firmId, a.email]))
    const dizin = firmaDizini(FIRMALAR.map((x) => ({ ...x, sorumlu: yeni.get(x.id) ?? x.sorumlu })))
    const ikinci = calistir(l, {}, dizin)
    expect(ikinci.satirlar.map((s) => s.durum)).toEqual(['zaten', 'zaten'])
    expect(ikinci.atamalar).toEqual([])
  })

  it('aynı firma iki kez, aynı sorumlu: biri atanır, öteki “yinelenen”; kesin eşleşen satır yeğlenir', () => {
    const o = calistir(liste(['ORMAN', 'ALİ'], ['34 O02', 'ALİ']))
    expect(o.satirlar.map((s) => s.durum)).toEqual(['yinelenen', 'atanacak'])
    // kesin eşleşen, kısa ad onayını beklemez
    expect(o.atamalar).toHaveLength(1)
  })

  it('kısa ad önerisi “zaten atanmış” ya da “yinelenen” çıksa da bakılacaklar arasındadır; çelişen ve çıkarılan değil', () => {
    // 'ÖRNEK' ile 'ORMAN' tahmindir: yanlışsa asıl firma listede hiç görünmeden sorumlusuz kalırdı
    const dizin = firmaDizini(FIRMALAR.map((x) => (x.kod === '34 T01' ? { ...x, sorumlu: 'ali@ornek.test' } : x)))
    const o = calistir(liste(['ÖRNEK', 'ALİ'], ['ORMAN', 'ALİ'], ['34 O02', 'ALİ'], ['MERKEZ', 'ALİ'], ['ABC', 'ALİ'], ['35 A01', 'AYŞE DEMİR'], ['ÖZKARDEŞ', 'ALİ']), { cikarilan: new Set([firmaYazisi('özkardeş')]) }, dizin)
    expect(o.satirlar.map((s) => `${s.durum}${s.kisaAddan ? '*' : ''}`)).toEqual(['zaten*', 'yinelenen*', 'atanacak', 'uzerine*', 'celiski*', 'celiski', 'cikarildi*'])
    expect(o.kisaAdlar).toEqual([kisaAdAnahtari('id-34 T01', 'ÖRNEK'), kisaAdAnahtari('id-34 O02', 'ORMAN'), kisaAdAnahtari('id-16 M01', 'MERKEZ')])
  })

  it('aynı firma iki kez, farklı sorumlu: çelişki; kullanıcı seçene kadar hiçbiri atanmaz', () => {
    const l = liste(['34 T01', 'ALİ'], ['ÖRNEK BOYA', 'AYŞE DEMİR'], ['34 T01', 'ALİ'])
    expect(durumlar(l)).toEqual(['celiski', 'celiski', 'celiski'])
    expect(calistir(l).atamalar).toEqual([])
    const o = calistir(l, { celiski: { 'id-34 T01': 'ayse@ornek.test' } })
    expect(o.satirlar.map((s) => s.durum)).toEqual(['yinelenen', 'atanacak', 'yinelenen'])
    expect(o.atamalar).toEqual([{ firmId: 'id-34 T01', email: 'ayse@ornek.test', eski: null }])
    // listede olmayan bir sorumlu seçilmiş görünüyorsa (liste değişti) seçim yok sayılır
    expect(durumlar(l, { celiski: { 'id-34 T01': 'mehmet.kaya@ornek.test' } })).toEqual(['celiski', 'celiski', 'celiski'])
  })

  it('bir firma için en çok bir atama çıkar', () => {
    const l = liste(['34 T01', 'ALİ'], ['ÖRNEK BOYA', 'ALİ'], ['ÖRNEK', 'ALİ'], ['34T01', 'ALİ'])
    const o = calistir(l, kontrolEttim(l))
    expect(o.atamalar).toHaveLength(1)
    expect(o.sayilar).toMatchObject({ atanacak: 1, yinelenen: 3 })
  })

  it('eşleştirme dosyasına yalnız bakılmış eşleşmeler yazılır', () => {
    const l = liste(['34 T01', 'ALİ'], ['ÖRNEK BOYA', 'ALİ'], ['ORMAN', 'ALİ'], ['DENEME', 'HASAN'], ['ABC', ''], ['Başka', 'ALİ'], ['ÖZKARDEŞ', 'ALİ'])
    const yazilan = (s: Partial<Secimler>) => eslestirmeKayitlari(calistir(l, s).satirlar, { ...BOS_SECIMLER, ...s }).map((k) => `${k.ad}=${k.kod}`)
    // kod zaten koddur; kısa ad önerisi bakılmadan yazılmaz (sonraki listede kesin sayılırdı)
    expect(yazilan({})).toEqual(['ÖRNEK BOYA=34 T01'])
    const secilen = kontrolEttim(l, { firma: { [firmaYazisi('deneme')]: 'id-06 D01' }, cikarilan: new Set([firmaYazisi('ÖZKARDEŞ')]) })
    // ABC'nin sorumlusu yazılmamış: önizlemede bakılacaklar arasında değildi
    expect(yazilan(secilen)).toEqual(['ÖRNEK BOYA=34 T01', 'ORMAN=34 O02', 'DENEME=06 D01'])
    expect(eslestirmeKayitlari(calistir(l).satirlar, BOS_SECIMLER)[0]).toEqual({ ad: 'ÖRNEK BOYA', kod: '34 T01', unvan: FIRMALAR[0].ad })
    // listeden çıkarılan satır, kesin eşleşmiş olsa da yazılmaz
    expect(yazilan({ cikarilan: new Set([firmaYazisi('ÖRNEK BOYA')]) })).toEqual([])
  })

  it('iki ayrı firmaya çıkan ad eşleştirme dosyasına yazılmaz: dosya ada tek kod tutar', () => {
    const l = liste(['YILDIZ YAPI', 'ALİ'], ['Yıldız Yapı', 'AYŞE DEMİR'], ['DENEME', 'ALİ'], ['deneme', 'ALİ'])
    const a = calistir(l).satirlar.map((s) => s.anahtar)
    const secimler = { ...BOS_SECIMLER, firma: { [a[0]]: 'id-35 K01', [a[1]]: 'id-35 K02', [a[2]]: 'id-06 D01', [a[3]]: 'id-06 D01' } }
    expect(eslestirmeKayitlari(calistir(l, secimler).satirlar, secimler)).toEqual([{ ad: 'DENEME', kod: '06 D01', unvan: 'DENEME OTO BOYA LTD. ŞTİ.' }])
  })

  it('boş liste', () => {
    expect(calistir([])).toMatchObject({ satirlar: [], atamalar: [], kisaAdlar: [] })
  })
})
