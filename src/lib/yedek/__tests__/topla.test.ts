import { describe, expect, it } from 'vitest'
import { YEDEK_TABLOLARI, type YedekVerisi } from '../kapsam'
import { bitmemisAktarma } from '../topla'

// Yedek, bir içe aktarmanın ortasında mı okundu? (Bekleme ve yeniden okuma: yedekCalistir.int.test.ts)

type Parti = { id: string; kind?: string; status?: string; committed_at?: string | null }
const HESAP = '2026-12-26T09:00:00+00:00'

function veri(partiler: Parti[], irsaliye: (string | null)[] = [], odeme: (string | null)[] = []): YedekVerisi {
  const tablolar = Object.fromEntries(YEDEK_TABLOLARI.map((t) => [t.tablo, { sutunlar: ['id'], satirlar: [] as unknown[][] }])) as YedekVerisi
  tablolar.import_batches = {
    sutunlar: ['id', 'kind', 'status', 'committed_at'],
    satirlar: partiler.map((p) => [p.id, p.kind ?? 'irsaliye', p.status ?? 'committed', p.committed_at ?? null]),
  }
  tablolar.invoices = { sutunlar: ['id', 'last_import_batch_id'], satirlar: irsaliye.map((b, i) => [i, b]) }
  tablolar.payments = { sutunlar: ['last_import_batch_id', 'id'], satirlar: odeme.map((b, i) => [b, i]) }
  return tablolar
}
const TAMAM: Parti = { id: 'eski', committed_at: '2026-12-26T08:59:59+00:00' }

describe('bitmemisAktarma', () => {
  it('bütün aktarmalar bitmiş ve borçlar sonra hesaplanmışsa sorun yok', () => {
    expect(bitmemisAktarma(veri([TAMAM], ['eski', null], ['eski']), HESAP)).toBeNull()
    expect(bitmemisAktarma(veri([]), null)).toBeNull()
  })

  it('kaydı yazılmamış önizleme (vazgeçilmiş dahil) sorun değildir', () => {
    expect(bitmemisAktarma(veri([TAMAM, { id: 'yeni', status: 'preview' }, { id: 'vaz', status: 'discarded' }], ['eski']), HESAP)).toBeNull()
  })

  it.each([
    ['yalnız irsaliye', ['yeni', 'yeni', 'eski'], [], '(2 irsaliye)'],
    ['yalnız ödeme', ['eski'], ['yeni'], '(1 ödeme)'],
    ['ikisi', ['yeni'], ['yeni', 'yeni'], '(1 irsaliye, 2 ödeme)'],
  ])('kayıtları yazılmış ama tamamlanmamış aktarma: %s', (_ad, irsaliye, odeme, sayi) => {
    const uyari = bitmemisAktarma(veri([TAMAM, { id: 'yeni', status: 'preview' }], irsaliye, odeme), HESAP)
    expect(uyari).toContain(`tamamlanmamış bir içe aktarmanın kayıtlarını da taşıyor ${sayi};`)
    expect(uyari).toContain('"Şimdi yedek gönder"')
  })

  it('aktarma borç hesabından sonra bittiyse hesap eksiktir; bayi listesi hesabı eskitmez', () => {
    const sonra = '2026-12-26T09:00:01+00:00'
    expect(bitmemisAktarma(veri([{ id: 'a', kind: 'odemeler', committed_at: sonra }]), HESAP)).toContain('borç hesabı bitmemişti')
    expect(bitmemisAktarma(veri([{ id: 'a', committed_at: sonra }]), null)).toContain('Yeniden Hesapla')
    expect(bitmemisAktarma(veri([{ id: 'a', kind: 'bayiler', committed_at: sonra }]), HESAP)).toBeNull()
  })
})
