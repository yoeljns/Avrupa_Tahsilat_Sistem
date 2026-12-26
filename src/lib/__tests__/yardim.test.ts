import { describe, expect, it } from 'vitest'
import { EN_COK_DENEME } from '@/lib/gunluk/kart'
import { ACIL_ETIKET, VARSAYILAN_ACIL_AYAR } from '@/lib/pano/acilTakip'
import { PDF_KARAKTERLERI, pdfMetni, pdfUret } from '@/lib/pdf/pdf'
import { butunMetinler, duzMetin, kalinParcala } from '@/lib/yardim/bloklar'
import { PROSEDUR } from '@/lib/yardim/icerik'
import { prosedurBelgesi } from '@/lib/yardim/prosedurPdf'
import { SAKLAMA_GUN } from '@/lib/yedek/depo'
import { EN_COK_ALICI, EN_COK_SAAT } from '@/lib/yedek/yonetim'

// İş Akış Prosedürü: içerik tek kaynaktır; PDF belgesi içeriğin TAMAMINI taşır.
// (Yardım sayfası aynı veriyi doğrudan çizer; tarayıcı sınaması uçtan uca testtedir.)

/** pdfmake belge ağacındaki bütün metinleri, kalın parçalar birleştirilmiş olarak toplar */
function belgeMetinleri(dugum: unknown, out: string[] = []): string[] {
  if (Array.isArray(dugum)) {
    for (const d of dugum) belgeMetinleri(d, out)
  } else if (dugum && typeof dugum === 'object') {
    const o = dugum as Record<string, unknown>
    if (typeof o.text === 'string') out.push(o.text)
    else if (Array.isArray(o.text)) out.push(o.text.map((p) => (typeof p === 'string' ? p : ((p as { text?: string }).text ?? ''))).join(''))
    for (const [k, v] of Object.entries(o)) if (k !== 'text') belgeMetinleri(v, out)
  }
  return out
}

describe('içerik yapısı', () => {
  it('**kalın** işareti parçalara ayrılır; eşleşmeyen işaret düz metin kalır', () => {
    expect(kalinParcala('Önce **Önizle**, sonra **Onayla ve Aktar**.')).toEqual([
      { metin: 'Önce ', kalin: false },
      { metin: 'Önizle', kalin: true },
      { metin: ', sonra ', kalin: false },
      { metin: 'Onayla ve Aktar', kalin: true },
      { metin: '.', kalin: false },
    ])
    expect(kalinParcala('düz metin')).toEqual([{ metin: 'düz metin', kalin: false }])
    expect(kalinParcala('tek ** işaret')).toEqual([{ metin: 'tek ** işaret', kalin: false }])
    expect(duzMetin('**Pano:** açık borç')).toBe('Pano: açık borç')
  })

  it('bölümler: benzersiz ve adrese uygun kimlikler; her bölüm dolu; tablolar tutarlı', () => {
    const kimlikler = PROSEDUR.bolumler.map((b) => b.id)
    expect(new Set(kimlikler).size).toBe(kimlikler.length)
    expect(kimlikler).toEqual(['amac', 'roller', 'is-akisi', 'hesap', 'ekranlar', 'yedek', 'durumlar', 'sozluk'])
    for (const b of PROSEDUR.bolumler) {
      expect(b.id, b.id).toMatch(/^[a-z][a-z0-9-]*$/)
      expect(b.bloklar.length, b.id).toBeGreaterThan(0)
      for (const k of b.bloklar) {
        if (k.tur === 'tablo') {
          expect(k.satirlar.length, `${b.id}: boş tablo`).toBeGreaterThan(0)
          for (const r of k.satirlar) expect(r.length, `${b.id}: ${r[0]}`).toBe(k.basliklar.length)
          if (k.genislikler) expect(k.genislikler.length, b.id).toBe(k.basliklar.length)
        }
        if (k.tur === 'adimlar' || k.tur === 'liste') expect(k.ogeler.length, b.id).toBeGreaterThan(0)
        if (k.tur === 'kutu') expect(k.satirlar.length, b.id).toBeGreaterThan(0)
      }
    }
    expect(PROSEDUR.guncelleme).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('hiçbir metinde eşleşmemiş ** işareti ya da boş metin yok', () => {
    for (const m of butunMetinler(PROSEDUR)) {
      expect(m.trim().length, 'boş metin').toBeGreaterThan(0)
      expect(m, m.slice(0, 60)).not.toContain('**')
    }
  })

  it('uygulamadaki adlarla aynı: inceleme sekmeleri ve içe aktarma düğmeleri prosedürde geçer', () => {
    const hepsi = butunMetinler(PROSEDUR).join('\n')
    for (const ad of ['Sınıflandırma', 'Plan Çözülemedi', 'Diğer Uyarılar', 'İadeler', 'Çakışmalar', '31/12 Hariçler', 'Tarih Girilmedi', 'Ödeme Tutarı']) {
      expect(hepsi, ad).toContain(ad)
    }
    // Pano → Acil takip ve Borçlar'daki karşılıkları: ekrandaki adlar
    for (const ad of [...Object.values(ACIL_ETIKET).filter((a) => a !== 'Tümü'), 'Acil takip', 'Tümünü Borçlar\'da gör', 'Ödemesiz (30 gün)']) {
      expect(hepsi.toLocaleLowerCase('tr'), ad).toContain(ad.toLocaleLowerCase('tr'))
    }
    for (const ad of ['Önizle', 'Onayla ve Aktar', 'Vazgeç', 'Kontrol edildi', 'Seçilenleri Onayla', 'Sorumlu ata', 'Listeden ata', 'Üzerine yaz', 'Listeden çıkar', 'Eşleştirmeyi indir', 'Zaten atanmış', 'Yeniden Hesapla', 'Kapanan ayları göster', 'Bu iadeyi borca ekle']) {
      expect(hepsi, ad).toContain(ad)
    }
    // Yedek ve hatırlatmalar: ayar ekranı, Pano kartı ve uyarı penceresi
    for (const ad of ['Yedek ve hatırlatmalar', 'Şimdi yedek gönder', 'Son yedekler', 'Yalnız saklandı', 'Gönderildi', 'Uyarıyı şimdi dene', 'Ayrıca e-postayla hatırlat', 'Günlük işler', 'Yedek ayarlarına git', 'İrsaliye dosyasını yükleme zamanı', 'Şimdi yükle', 'Yapılıyor']) {
      expect(hepsi, ad).toContain(ad)
    }
  })
})

describe('Acil takip: yazılan eşikler koddaki varsayılanlardır', () => {
  it('ilk 5 firma, 30 gün, 1.000 €', () => {
    expect(VARSAYILAN_ACIL_AYAR).toEqual({ n: 5, odemesizGun: 30, altSinirKurus: 100_000 })
    const hepsi = butunMetinler(PROSEDUR)
    const tanim = hepsi.find((m) => m.startsWith('Pano\'daki liste. Dört ölçütten'))
    expect(tanim).toContain('gecikmiş borcu en yüksek 5 firma')
    expect(tanim).toContain('gecikme yükü en yüksek 5 firma')
    expect(tanim).toContain('7 günde vadesi gelen tutarı en yüksek 5 firma')
    expect(tanim).toContain('1.000 €\'nun altında')
    expect(hepsi.some((m) => m.startsWith('Gecikmiş borcu 1.000 € ve üstünde olup son 30 günde tahsilatı olmayan'))).toBe(true)
  })
})

describe('Yedek ve hatırlatmalar: yazılan sayılar koddakilerdir', () => {
  it('saklama süresi, deneme, saat ve alıcı sınırı; uyarı ekranının "Yardım" bağlantısı bölümü bulur', () => {
    const metin = butunMetinler({ ...PROSEDUR, bolumler: PROSEDUR.bolumler.filter((b) => b.id === 'yedek') }).join('\n')
    expect(metin).toContain(`${SAKLAMA_GUN} gün boyunca`)
    expect(metin).toContain(`en çok ${EN_COK_DENEME - 1} kez yeniden dener`)
    expect(metin).toContain(`günde en çok ${EN_COK_SAAT} saat`)
    expect(metin).toContain(`en çok ${EN_COK_ALICI} alıcı`)
    for (const ad of ['RESEND_API_KEY', 'YEDEK_GONDEREN', 'CRON_SECRET']) expect(metin).toContain(ad)
  })
})

describe('PDF belgesi', () => {
  it('içeriğin bütün metinleri belge ağacında var (sayfa ile PDF ayrışamaz)', () => {
    const agac = new Set(belgeMetinleri(prosedurBelgesi(PROSEDUR, '11.11.2026 12:00').content))
    // PDF'te ok işareti › olarak yazılır; karşılaştırma aynı dönüşümle yapılır
    const eksik = butunMetinler(PROSEDUR)
      .map(pdfMetni)
      .filter((m) => !agac.has(m) && ![...agac].some((a) => a.endsWith(m)))
    expect(eksik).toEqual([])
  })

  it('belgedeki bütün karakterler yazı tipinde var (eksik işaret boş kutu basılır)', () => {
    const metinler = belgeMetinleri(prosedurBelgesi(PROSEDUR, '11.11.2026 12:00').content)
    expect(metinler.length).toBeGreaterThan(100)
    for (const m of metinler) expect(m, m.slice(0, 80)).toMatch(PDF_KARAKTERLERI)
    expect(pdfMetni('Yönetim → Bayiler ✓')).toBe('Yönetim › Bayiler +')
  })

  it('PDF üretilir: içindekiler ve her bölüm ayrı sayfada', async () => {
    const pdf = await pdfUret(prosedurBelgesi(PROSEDUR, '11.11.2026 12:00'))
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const sayfa = (pdf.toString('latin1').match(/\/Type \/Page\n/g) ?? []).length
    expect(sayfa).toBeGreaterThanOrEqual(PROSEDUR.bolumler.length)
    expect(sayfa).toBeLessThanOrEqual(16)
  })
})
