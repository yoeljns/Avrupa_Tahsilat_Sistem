import { addDaysISO, isValidISODate } from '@/lib/engine/dates'

/**
 * uret.ts — Uydurma (sentetik) veri üreticisi. Yalnız TEST veritabanı içindir.
 *
 * SAF ve belirlenimci: aynı `bugun` için hep aynı sonucu verir; farklı bir günde
 * çalıştırılınca aynı kayıtlar (aynı fiş no, aynı işlem kodu, aynı tutar) yalnız
 * tarihleri kaydırılmış olarak üretilir. Bu yüzden yükleme yeniden çalıştırılabilir:
 * kayıtlar çoğalmaz, yerinde güncellenir.
 *
 * Üretilen şey DOSYA SATIRLARIDIR (bayi listesi, irsaliye dökümü, ödeme kitabı);
 * yükleyici bunları gerçek içe aktarma hattından geçirir (bkz. yukle.ts). Böylece
 * sınıflandırma, plan çözümü ve inceleme kuralları gerçek veride olduğu gibi işler.
 *
 * İçinde gerçek müşteri adı, kodu ya da tutarı YOKTUR: firmalar "Örnek Bayi NN",
 * kodlar "00 UNN" ("00" bir il kodu değildir), fişler "AVI0000…" serisindedir.
 */

export type Hucre = string | number | null

export interface TohumSecenekleri {
  /** Verinin "bugün"ü (YYYY-AA-GG). Bütün tarihler buna göre geriye doğru kurulur. */
  bugun: string
}

export type TohumProfil = 'duzenli' | 'gecikmeli' | 'sorunlu' | 'odemesiz' | 'alacakli'

export interface TohumFirma {
  sira: number
  kod: string
  ad: string
  profil: TohumProfil
  /** Bayi listesinde var mı? (Sonuncusu yoktur: irsaliyeden kendiliğinden oluşur.) */
  listede: boolean
}

export interface TohumIrsaliye {
  fisNo: string
  firma: number
  /** İrsaliye tarihi, bugünden kaç gün önce */
  ofset: number
  tarih: string
  belgeNo: string
  turu: string
  plan: string
  tutarKurus: number
  /** Üretici bu satırı neden koydu (testler ve özet için) */
  ozellik: 'olagan' | 'inceleme' | 'iade' | 'iptal' | 'devir' | 'kdv'
}

export interface TohumOdeme {
  islemKodu: string
  firma: number
  sayfa: 'PESIN' | 'VADELI'
  ofset: number
  tarih: string
  /** EUR kuruş; tamamlanmamış kayıtta null */
  eurKurus: number | null
  tur: 'olagan' | 'kdv' | 'kdv_eslesmeyen' | 'alc' | 'eksik' | 'fazla'
}

export interface TohumOzeti {
  firma: number
  bayiListesi: number
  irsaliye: number
  inceleme: number
  iade: number
  devir: number
  iptal: number
  odeme: number
  kdv: number
  alc: number
  eksik: number
}

export interface TohumVerisi {
  bugun: string
  firmalar: TohumFirma[]
  irsaliyeKayitlari: TohumIrsaliye[]
  odemeKayitlari: TohumOdeme[]
  /** 'Bayiler' sayfası (başlık satırı dahil) */
  bayiler: Hucre[][]
  /** 'Sayfa1' irsaliye dökümü (başlık satırı dahil; sütunlar irsaliyeParser düzeninde) */
  irsaliyeler: Hucre[][]
  /** Ödeme kitabının iki sayfası (başlık satırı dahil; 26 sütun) */
  odemeler: { pesin: Hucre[][]; vadeli: Hucre[][] }
  /** Yükleme sonrası iptal edilecek irsaliyeler */
  iptaller: Array<{ fisNo: string; sebep: string }>
  /** Yükleme sonrası "borca ekle" denecek iadeler */
  iadeOnaylari: string[]
  /** Sorumlu atanacak firma kodları (kalanlar sorumlusuz bırakılır) */
  sorumluAtanacak: string[]
  ozet: TohumOzeti
}

export const TOHUM_FIRMA_SAYISI = 36
export const TOHUM_AD_ONEKI = 'Örnek Bayi'
export const TOHUM_KOD_ONEKI = '00 U'
export const TOHUM_FIS_ONEKI = 'AVI0000'
export const TOHUM_ISLEM_ONEKI = 'ISL-ORNEK-'
export const TOHUM_ALC_ONEKI = 'ALC-ORNEK-'
export const TOHUM_KULLANICI = 'Örnek Kullanıcı'

export const ODEME_BASLIKLARI = [
  'İŞLEM KODU',
  'İŞLEM TARİHİ',
  'FİRMA KODU',
  'FİRMA',
  'GELEN TL',
  'DÖVİZ EURO',
  'KUR',
  'TOPLAM TL',
  'FARK',
  'ÖDEME ŞEKLİ',
  'AÇIKLAMA',
  'ALACAKLI DURUMU',
  'ALACAKLI TL',
  'ALACAKLI EURO',
  'ALACAKLI İŞLEMİ',
  'KDV 1/5 DURUMU',
  'KDV FATURA REFERANSI',
  'KDV FATURA TOPLAMI EURO',
  'KDV 1/5 ÖN ÖDEME EURO',
  'KDV KALAN BORÇ EURO',
  'KDV TAKSİT SAYISI',
  'KDV TAKSİT BAŞI EURO',
  'KAYIT DURUMU',
  'EKSİK ALANLAR',
  'İŞLEYEN',
  'İŞLEM ZAMANI',
] as const

const SATIS = '(08) Toptan Satış İrsaliyesi'
const IADE = '(03) Toptan Satış İade İrsaliyesi'

const EKLER = ['Hırdavat', 'Yapı Market', 'Nalburiye', 'İnşaat Malzemeleri', 'Elektrik', 'Boya ve Yapı']
const SEHIRLER = ['İstanbul', 'Ankara', 'İzmir', 'Bursa', 'Antalya', 'Konya', 'Adana', 'Kayseri']
const ACIKLAMALAR = ['Havale', 'EFT', 'Çek tahsilatı', 'Kredi kartı', 'Nakit']

/** Firma başına irsaliyelerin bugünden uzaklığı (gün); ±10 gün oynatılır. */
const TEMEL_OFSETLER = [280, 245, 210, 175, 140, 105, 70, 35, 6]

const iki = (n: number) => String(n).padStart(2, '0')

/** Tohumlu sözde rastgele sayı üreteci (mulberry32): her çalıştırmada aynı dizi. */
function rastgele(tohum: number): () => number {
  let a = tohum >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** [alt, ust] aralığında tam sayı */
const tam = (r: () => number, alt: number, ust: number) => alt + Math.floor(r() * (ust - alt + 1))

const GUN_MS = 86_400_000
const EXCEL_SIFIR = Date.UTC(1899, 11, 30)

/** YYYY-AA-GG → Excel tarih seri numarası (dosyalarda tarih böyle durur). */
export function excelSeriNo(iso: string): number {
  const [y, m, d] = iso.split('-').map((s) => parseInt(s, 10))
  return Math.round((Date.UTC(y, m - 1, d) - EXCEL_SIFIR) / GUN_MS)
}

function trTarih(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}.${m}.${y}`
}

/** 123456 → '1.234,56' (irsaliye dökümündeki dövizli tutar yazımı) */
export function eurMetni(kurus: number): string {
  const tamKisim = Math.trunc(kurus / 100)
  const binlik = String(tamKisim).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${binlik},${iki(kurus % 100)}`
}

/** Kur, on binde bir cinsinden tam sayı (52,0000 → 520000); geçmişe doğru düşer. */
const kur10000 = (ofset: number) => 520_000 - Math.max(0, ofset) * 150
/** EUR kuruş × kur → TL kuruş (tam sayı aritmetiği) */
const tlKurus = (eurKurus: number, kur: number) => Math.round((eurKurus * kur) / 10_000)

export const tohumFirmaKodu = (sira: number) => `${TOHUM_KOD_ONEKI}${iki(sira)}`
export const tohumFirmaAdi = (sira: number) => `${TOHUM_AD_ONEKI} ${iki(sira)} ${EKLER[(sira - 1) % EKLER.length]}`
export const tohumFisNo = (sira: number) => `${TOHUM_FIS_ONEKI}${String(sira).padStart(9, '0')}`

function profilSec(sira: number): TohumProfil {
  if ([7, 19, 31].includes(sira)) return 'odemesiz'
  if ([13, 25, 29].includes(sira)) return 'alacakli'
  if ([4, 10, 16, 22, 28, 32, 34, 35].includes(sira)) return 'sorunlu'
  return sira % 3 === 0 ? 'gecikmeli' : 'duzenli'
}

type Tip = 'KONSINYE' | 'KONSINYE_PESIN' | 'PESIN'

/** Elle yerleştirilen özel satırlar: anahtar "firma:sıra" */
const INCELEMELIK: Record<string, { belgeNo?: string; plan?: string }> = {
  '2:4': { belgeNo: '48213' }, // yalnız rakam → öneri: peşin
  '9:6': { belgeNo: 'REVIZE 0012' }, // başka irsaliyeye atıf → öneri: konsinye
  '15:3': { belgeNo: '' }, // boş belge no
  '21:7': { belgeNo: 'NUMUNE' }, // tanınmayan metin
  '27:5': { plan: 'ÖZEL ANLAŞMA' }, // çözülemeyen ödeme planı
}
const IADELER = ['5:8', '12:5', '18:7', '30:4']
const IADE_ONAYLANAN = '12:5'
const IPTALLER: Record<string, string> = {
  '3:2': 'Mükerrer kesilmiş irsaliye (örnek)',
  '20:6': 'Sevkiyat yapılmadı (örnek)',
  '33:9': 'Yanlış firmaya kesilmiş (örnek)',
}
/** KDV 1/5 ön ödemesi yapılacak firmalar (her birinin uygun ilk konsinye irsaliyesi) */
const KDV_FIRMALARI = [1, 6, 8, 14, 18, 20, 24, 26]
const EKSIK_FIRMALARI = [3, 9, 15, 21, 27]
const ALC_FIRMALARI = [13, 25, 29, 2]

interface Yukumluluk {
  firma: number
  pesinMi: boolean
  /** İrsaliye tarihi, bugünden kaç gün önce (ödeme bundan önceye düşmez) */
  irsaliyeOfset: number
  /** Vade, bugünden kaç gün önce (eksi = ileride) */
  vadeOfset: number
  /** Vade tam mı biliniyor (gün sayılı / tarihli plan), yoksa yaklaşık mı (ay listeli plan) */
  kesin: boolean
  tutar: number
}

interface Parca {
  firma: number
  ofset: number
  tutar: number
  pesinMi: boolean
}

export function tohumUret(sec: TohumSecenekleri): TohumVerisi {
  const bugun = sec.bugun
  if (!isValidISODate(bugun)) throw new Error(`Geçersiz tarih: ${bugun}`)
  const gun = (ofset: number) => addDaysISO(bugun, -ofset)

  // ---- Firmalar ----
  const firmalar: TohumFirma[] = []
  for (let i = 1; i <= TOHUM_FIRMA_SAYISI; i++) {
    firmalar.push({ sira: i, kod: tohumFirmaKodu(i), ad: tohumFirmaAdi(i), profil: profilSec(i), listede: i < TOHUM_FIRMA_SAYISI })
  }
  const bayiler: Hucre[][] = [['logo_kodu', 'bayi_adi', 'segment', 'borc_durumu', 'sehir', 'telefon']]
  for (const f of firmalar) {
    if (!f.listede) continue
    bayiler.push([f.kod, f.ad, ['A', 'B', 'C'][(f.sira - 1) % 3], '', SEHIRLER[(f.sira - 1) % SEHIRLER.length], `0 (000) 000 00 ${iki(f.sira)}`])
  }

  // ---- İrsaliyeler ----
  // Rastgele çekimlerin SAYISI takvime bağlı değildir: farklı günde aynı kayıtlar çıkar.
  const rI = rastgele(20261)
  const taslak: Array<Omit<TohumIrsaliye, 'fisNo'> & { anahtar: string; tip: Tip | null; taksit: number; planTuru: 'ay' | 'gun' | 'tarih' | 'yok'; planGun: number }> = []

  for (const f of firmalar) {
    const carpan10 = f.sira <= 6 ? 30 : f.sira <= 18 ? 15 : 10
    for (let j = 1; j <= TEMEL_OFSETLER.length; j++) {
      const anahtar = `${f.sira}:${j}`
      const ofset = Math.max(2, TEMEL_OFSETLER[j - 1] + tam(rI, -10, 10))
      const tarih = gun(ofset)
      const cekim = rI()
      let tip: Tip | null = cekim < 0.5 ? 'KONSINYE' : cekim < 0.65 ? 'KONSINYE_PESIN' : 'PESIN'
      const tutarKurus = Math.round(((30_000 + tam(rI, 0, 570_000)) * carpan10) / 10)

      // Plan: her tip için sabit sayıda çekim yapılır (takvimden bağımsız)
      const gg = [5, 15, 25][tam(rI, 0, 2)]
      const taksitSayisi = tam(rI, 2, 4)
      const bicim = rI()
      const gunSayisi = [30, 45, 60, 90][tam(rI, 0, 3)]
      const tarihGun = tam(rI, 20, 75)
      const siparis = tam(rI, 10_000, 99_999)

      let belgeNo: string
      let plan = ''
      let taksit = 1
      let planTuru: 'ay' | 'gun' | 'tarih' | 'yok' = 'yok'
      let planGun = 0

      if (tip === 'KONSINYE') {
        belgeNo = bicim < 0.7 ? 'KONSİNYE' : `KONSİNYE ${siparis}`
        if (bicim < 0.5) {
          // '05 / 3-4-5' — ay listesi
          const ay = parseInt(tarih.slice(5, 7), 10)
          const aylar = Array.from({ length: taksitSayisi }, (_, k) => ((ay + k) % 12) + 1)
          plan = `${iki(gg)} / ${aylar.join('-')}`
          taksit = taksitSayisi
          planTuru = 'ay'
        } else if (bicim < 0.65) {
          // '05/ 4--7' — ay aralığı
          const ay = parseInt(tarih.slice(5, 7), 10)
          const ilk = (ay % 12) + 1
          const son = ((ay + taksitSayisi - 1) % 12) + 1
          plan = `${iki(gg)}/ ${ilk}--${son}`
          taksit = taksitSayisi
          planTuru = 'ay'
        } else if (bicim < 0.8) {
          plan = `.${gunSayisi}`
          planTuru = 'gun'
          planGun = gunSayisi
        } else if (bicim < 0.95) {
          plan = trTarih(addDaysISO(tarih, tarihGun))
          planTuru = 'tarih'
          planGun = tarihGun
        }
        // kalan %5: plan boş ("tarih girilmedi")
      } else if (tip === 'KONSINYE_PESIN') {
        belgeNo = 'KONSİNYE PEŞİN'
        if (bicim < 0.4) plan = 'NAKİT'
        else if (bicim < 0.7) {
          plan = '.15'
          planTuru = 'gun'
          planGun = 15
        }
      } else {
        belgeNo = `+${siparis}`
        plan = bicim < 0.8 ? 'NAKİT' : ''
      }

      let turu = SATIS
      let ozellik: TohumIrsaliye['ozellik'] = 'olagan'
      const ozel = INCELEMELIK[anahtar]
      if (ozel) {
        ozellik = 'inceleme'
        if (ozel.belgeNo !== undefined) {
          belgeNo = ozel.belgeNo
          tip = null // sınıflandırılmaz: borca girmez
        }
        if (ozel.plan !== undefined) {
          belgeNo = 'KONSİNYE'
          tip = 'KONSINYE'
          plan = ozel.plan
          taksit = 1
          planTuru = 'yok'
          planGun = 0
        }
      } else if (IADELER.includes(anahtar)) {
        ozellik = 'iade'
        turu = IADE
        belgeNo = 'KONSİNYE'
        tip = null // iade kendiliğinden borca girmez
      } else if (IPTALLER[anahtar]) {
        ozellik = 'iptal'
      }

      taslak.push({ anahtar, firma: f.sira, ofset, tarih, belgeNo, turu, plan, tutarKurus, ozellik, tip, taksit, planTuru, planGun })
    }
  }

  // Fiş numaraları eskiden yeniye sırayla (gerçek numaralandırma gibi)
  taslak.sort((a, b) => b.ofset - a.ofset || a.firma - b.firma)
  const irsaliyeKayitlari: TohumIrsaliye[] = []
  const fisNoByAnahtar = new Map<string, string>()
  taslak.forEach((t, idx) => {
    const fisNo = tohumFisNo(idx + 1)
    fisNoByAnahtar.set(t.anahtar, fisNo)
    irsaliyeKayitlari.push({ fisNo, firma: t.firma, ofset: t.ofset, tarih: t.tarih, belgeNo: t.belgeNo, turu: t.turu, plan: t.plan, tutarKurus: t.tutarKurus, ozellik: t.ozellik })
  })

  // KDV 1/5: her seçili firmanın ay planlı, yeterince eski ilk konsinye irsaliyesi
  const kdvKayitlari: Array<{ firma: number; fisNo: string; ofset: number; toplam: number; onOdeme: number; taksit: number }> = []
  for (const sira of KDV_FIRMALARI) {
    const t = taslak.find((x) => x.firma === sira && x.ozellik === 'olagan' && x.tip === 'KONSINYE' && x.planTuru === 'ay' && x.ofset > 90)
    if (!t) continue
    const onOdeme = Math.floor(t.tutarKurus / 5)
    kdvKayitlari.push({ firma: sira, fisNo: fisNoByAnahtar.get(t.anahtar)!, ofset: t.ofset, toplam: t.tutarKurus, onOdeme, taksit: t.taksit })
    const kayit = irsaliyeKayitlari.find((k) => k.fisNo === fisNoByAnahtar.get(t.anahtar))
    if (kayit) kayit.ozellik = 'kdv'
    t.ozellik = 'kdv'
  }
  const kdvByFisNo = new Map(kdvKayitlari.map((k) => [k.fisNo, k]))

  // Devir satırları (31.12): takip dışı kalır; önceki yılın son günü
  const devirYili = parseInt(bugun.slice(0, 4), 10) - 1
  const devirTarihi = `${devirYili}-12-31`
  const devirOfseti = Math.round((Date.parse(`${bugun}T00:00:00Z`) - Date.parse(`${devirTarihi}T00:00:00Z`)) / GUN_MS)
  for (const [n, sira] of [[1, 8], [2, 22]] as const) {
    irsaliyeKayitlari.push({
      fisNo: tohumFisNo(900 + n),
      firma: sira,
      ofset: devirOfseti,
      tarih: devirTarihi,
      belgeNo: 'KONSİNYE',
      turu: SATIS,
      plan: '',
      tutarKurus: 250_000 * n,
      ozellik: 'devir',
    })
  }

  const firmaBySira = new Map(firmalar.map((f) => [f.sira, f]))
  // Sütun yerleri irsaliyeParser'ın beklediği düzendir (1: F, 4: tarih, 5: fiş no … 12: dövizli tutar).
  // İlk sütun her satırda doludur: sayfa aralığı A sütunundan başlar, sütunlar kaymaz.
  const irsaliyeler: Hucre[][] = [['Sıra', 'F', 'Ambar', 'Durum', 'Tarih', 'Fiş No', 'Belge No', 'Türü', 'Müşteri Kodu', 'Müşteri Unvanı', 'Ödeme Planı', 'Tutar', 'Dövizli Tutar']]
  for (const k of irsaliyeKayitlari) {
    const f = firmaBySira.get(k.firma)!
    irsaliyeler.push([
      irsaliyeler.length,
      '',
      null,
      null,
      excelSeriNo(k.tarih),
      k.fisNo,
      k.belgeNo,
      k.turu,
      f.kod,
      f.ad,
      k.plan,
      // devir satırının tarihi takvime bağlıdır; TL karşılığı günden güne değişmesin diye sabit kur
      tlKurus(k.tutarKurus, kur10000(k.ozellik === 'devir' ? 300 : k.ofset)) / 100,
      eurMetni(k.tutarKurus),
    ])
  }

  // ---- Yükümlülükler (borca giren irsaliyelerin taksitleri; yaklaşık vadelerle) ----
  const yukumlulukler: Yukumluluk[] = []
  for (const t of taslak) {
    if (t.tip === null || t.ozellik === 'iptal') continue
    const kdv = kdvByFisNo.get(fisNoByAnahtar.get(t.anahtar)!)
    const borc = t.tutarKurus - (kdv ? kdv.onOdeme : 0)
    const ortak = { firma: t.firma, pesinMi: t.tip === 'PESIN', irsaliyeOfset: t.ofset }
    if (t.planTuru === 'ay') {
      const pay = Math.floor(borc / t.taksit)
      for (let k = 1; k <= t.taksit; k++) {
        yukumlulukler.push({ ...ortak, vadeOfset: t.ofset - 30 * k, kesin: false, tutar: k < t.taksit ? pay : borc - pay * (t.taksit - 1) })
      }
    } else {
      yukumlulukler.push({ ...ortak, vadeOfset: t.ofset - t.planGun, kesin: true, tutar: borc })
    }
  }

  // ---- Ödemeler: firmanın ödeme alışkanlığına göre ----
  const rO = rastgele(20262)
  const parcalar: Parca[] = []
  for (const y of yukumlulukler) {
    const profil = firmaBySira.get(y.firma)!.profil
    // Her yükümlülük için sabit sayıda çekim
    const u = rO()
    const erken = tam(rO, 0, 5)
    const gec = y.kesin ? tam(rO, 8, 45) : tam(rO, 15, 60)
    const cokGec = tam(rO, 10, 35)
    // Düzenli ödeyen: gün sayılı planda vadeden birkaç gün önce, ay planında bir ay önceden
    // (irsaliye tarihinden öncesine düşmez)
    const zamaninda = Math.min(y.irsaliyeOfset, y.kesin ? y.vadeOfset + Math.min(erken, 3) : y.vadeOfset + 30 - erken)

    if (profil === 'duzenli') {
      if (zamaninda >= 0) parcalar.push({ firma: y.firma, ofset: zamaninda, tutar: y.tutar, pesinMi: y.pesinMi })
    } else if (profil === 'alacakli') {
      // Vadesi gelmemişleri de önceden öder: toplam ödeme borcu aşar
      parcalar.push({ firma: y.firma, ofset: zamaninda >= 0 ? zamaninda : 1 + (erken % 3), tutar: y.tutar, pesinMi: y.pesinMi })
    } else if (profil === 'gecikmeli') {
      const ofset = y.vadeOfset - gec
      if (ofset >= 0 && u < 0.85) {
        parcalar.push({ firma: y.firma, ofset, tutar: u < 0.7 ? y.tutar : Math.floor(y.tutar / 2), pesinMi: y.pesinMi })
      }
    } else if (profil === 'sorunlu') {
      // Yalnız eski borçlarının bir kısmını ödemiş; son ödemesi aylar önce
      if (y.vadeOfset > 120 && u < 0.6) parcalar.push({ firma: y.firma, ofset: y.vadeOfset - cokGec, tutar: y.tutar, pesinMi: y.pesinMi })
    }
  }

  // Aynı firmanın aynı günkü ödemeleri tek kayıt
  const gruplar = new Map<string, Parca>()
  for (const p of parcalar) {
    const anahtar = `${p.firma}:${p.ofset}`
    const g = gruplar.get(anahtar)
    if (g) {
      g.tutar += p.tutar
      g.pesinMi = g.pesinMi && p.pesinMi
    } else {
      gruplar.set(anahtar, { ...p })
    }
  }
  const siraliGruplar = Array.from(gruplar.values()).sort((a, b) => b.ofset - a.ofset || a.firma - b.firma)

  const odemeKayitlari: TohumOdeme[] = []
  const pesin: Hucre[][] = [[...ODEME_BASLIKLARI]]
  const vadeli: Hucre[][] = [[...ODEME_BASLIKLARI]]

  const satirEkle = (o: {
    kod: string
    firma: number
    sayfa: 'PESIN' | 'VADELI'
    ofset: number
    eurKurus: number | null
    tur: TohumOdeme['tur']
    aciklama: string
    odemeSekli?: string
    /** Tamamlanmamış kayıtta bilinen tek değer */
    yalnizTlKurus?: number
    kdv?: { ref: string; toplam: number; onOdeme: number; taksit: number }
    alacak?: boolean
  }) => {
    const f = firmaBySira.get(o.firma)!
    const tarih = gun(o.ofset)
    const kur = kur10000(o.ofset)
    const tl = o.eurKurus !== null ? tlKurus(o.eurKurus, kur) : (o.yalnizTlKurus ?? null)
    const tamam = o.eurKurus !== null
    const kalan = o.kdv ? o.kdv.toplam - o.kdv.onOdeme : null
    const satir: Hucre[] = [
      o.kod,
      excelSeriNo(tarih),
      f.kod,
      f.ad,
      tl !== null ? tl / 100 : null,
      o.eurKurus !== null ? o.eurKurus / 100 : null,
      tamam ? kur / 10_000 : null,
      tl !== null ? tl / 100 : null,
      tamam ? 0 : null,
      o.odemeSekli ?? (o.sayfa === 'PESIN' ? 'PEŞİN' : 'VADELİ'),
      o.aciklama,
      o.alacak ? 'VAR' : '',
      o.alacak && tl !== null ? tl / 100 : null,
      o.alacak && o.eurKurus !== null ? o.eurKurus / 100 : null,
      o.alacak ? 'MAHSUP EDİLDİ' : '',
      o.kdv ? 'EVET' : 'HAYIR',
      o.kdv ? o.kdv.ref : '',
      o.kdv ? o.kdv.toplam / 100 : null,
      o.kdv ? o.kdv.onOdeme / 100 : null,
      kalan !== null ? kalan / 100 : null,
      o.kdv ? o.kdv.taksit : null,
      o.kdv && kalan !== null ? Math.floor(kalan / o.kdv.taksit) / 100 : null,
      tamam ? 'TAMAMLANDI' : 'EKSİK',
      tamam ? '' : 'KUR, DÖVİZ EURO',
      TOHUM_KULLANICI,
      `${trTarih(tarih)} 10:${iki(o.firma)}`,
    ]
    ;(o.sayfa === 'PESIN' ? pesin : vadeli).push(satir)
    odemeKayitlari.push({ islemKodu: o.kod, firma: o.firma, sayfa: o.sayfa, ofset: o.ofset, tarih, eurKurus: o.eurKurus, tur: o.tur })
  }

  siraliGruplar.forEach((g, idx) => {
    satirEkle({
      kod: `${TOHUM_ISLEM_ONEKI}${String(idx + 1).padStart(4, '0')}`,
      firma: g.firma,
      sayfa: g.pesinMi ? 'PESIN' : 'VADELI',
      ofset: g.ofset,
      eurKurus: g.tutar,
      tur: 'olagan',
      aciklama: ACIKLAMALAR[(g.firma + g.ofset) % ACIKLAMALAR.length],
    })
  })

  // KDV 1/5 ön ödemeleri: irsaliyeden iki gün sonra; referans = fiş numarasının son 4 hanesi
  kdvKayitlari.forEach((k, idx) => {
    const ref = k.fisNo.slice(-4)
    satirEkle({
      kod: `${TOHUM_ISLEM_ONEKI}K${String(idx + 1).padStart(3, '0')}`,
      firma: k.firma,
      sayfa: 'VADELI',
      ofset: k.ofset - 2,
      eurKurus: k.onOdeme,
      tur: 'kdv',
      aciklama: `${ref}-5TE1`,
      kdv: { ref, toplam: k.toplam, onOdeme: k.onOdeme, taksit: k.taksit },
    })
  })
  // İrsaliyesi bulunmayan bir KDV kaydı (inceleme örneği)
  satirEkle({
    kod: `${TOHUM_ISLEM_ONEKI}K099`,
    firma: 9,
    sayfa: 'VADELI',
    ofset: 40,
    eurKurus: 45_000,
    tur: 'kdv_eslesmeyen',
    aciklama: '9999-5TE1',
    kdv: { ref: '9999', toplam: 225_000, onOdeme: 45_000, taksit: 3 },
  })

  // Borcundan fazla ödeyen firmalar (alacaklı görünürler)
  for (const f of firmalar) {
    if (f.profil !== 'alacakli') continue
    satirEkle({
      kod: `${TOHUM_ISLEM_ONEKI}F${iki(f.sira)}`,
      firma: f.sira,
      sayfa: 'VADELI',
      ofset: 20,
      eurKurus: 150_000 + f.sira * 5_000,
      tur: 'fazla',
      aciklama: 'Fazla ödeme (örnek)',
    })
  }

  // Alacak mahsubu kayıtları (hesaba girmez)
  ALC_FIRMALARI.forEach((sira, idx) => {
    satirEkle({
      kod: `${TOHUM_ALC_ONEKI}${String(idx + 1).padStart(4, '0')}`,
      firma: sira,
      sayfa: 'VADELI',
      ofset: 10 + idx,
      eurKurus: 40_000 + idx * 12_500,
      tur: 'alc',
      aciklama: 'Alacak mahsubu (örnek)',
      odemeSekli: 'ALACAKLI',
      alacak: true,
    })
  })

  // Tamamlanmamış kayıtlar: kur girilmemiş, EUR karşılığı yok (hesaba girmez)
  EKSIK_FIRMALARI.forEach((sira, idx) => {
    satirEkle({
      kod: `${TOHUM_ISLEM_ONEKI}E${String(idx + 1).padStart(3, '0')}`,
      firma: sira,
      sayfa: idx % 2 === 0 ? 'PESIN' : 'VADELI',
      ofset: 12 + idx * 3,
      eurKurus: null,
      tur: 'eksik',
      aciklama: 'Kur bekleniyor (örnek)',
      yalnizTlKurus: 2_500_000 + idx * 750_000,
    })
  })

  const iptaller = Object.entries(IPTALLER).map(([anahtar, sebep]) => ({ fisNo: fisNoByAnahtar.get(anahtar)!, sebep }))
  const iadeOnaylari = [fisNoByAnahtar.get(IADE_ONAYLANAN)!]
  // İlk yarı sorumluya bağlanır; ikinci yarı "sorumlusuz" kalır (toplu atama denemeleri için)
  const sorumluAtanacak = firmalar.filter((f) => f.sira <= TOHUM_FIRMA_SAYISI / 2).map((f) => f.kod)

  const say = (o: TohumIrsaliye['ozellik']) => irsaliyeKayitlari.filter((k) => k.ozellik === o).length
  const sayOdeme = (t: TohumOdeme['tur']) => odemeKayitlari.filter((k) => k.tur === t).length

  return {
    bugun,
    firmalar,
    irsaliyeKayitlari,
    odemeKayitlari,
    bayiler,
    irsaliyeler,
    odemeler: { pesin, vadeli },
    iptaller,
    iadeOnaylari,
    sorumluAtanacak,
    ozet: {
      firma: firmalar.length,
      bayiListesi: bayiler.length - 1,
      irsaliye: irsaliyeKayitlari.length,
      inceleme: say('inceleme'),
      iade: say('iade'),
      devir: say('devir'),
      iptal: iptaller.length,
      odeme: odemeKayitlari.length,
      kdv: sayOdeme('kdv') + sayOdeme('kdv_eslesmeyen'),
      alc: sayOdeme('alc'),
      eksik: sayOdeme('eksik'),
    },
  }
}
