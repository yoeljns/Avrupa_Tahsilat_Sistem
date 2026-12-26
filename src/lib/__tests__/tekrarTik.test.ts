import { describe, expect, it } from 'vitest'
import { TEKRAR_SURESI_MS, tekrarTikKorumasi, type Tik } from '@/lib/tekrarTik'

// Çift tıklamanın ikinci tıkı, altına kayan satıra düşmesin (bkz. ListedenAta).

const tik = (t: number, ek: Partial<Tik> = {}): Tik => ({ timeStamp: t, detail: 1, clientX: 100, clientY: 200, target: null, ...ek })
/** Sırayla gelen tıkların hangileri yok sayılır */
const yokSayilan = (...tiklar: Tik[]) => tiklar.map(tekrarTikKorumasi())

describe('çift tıklamanın ikinci tıkı', () => {
  it('fare: aynı yerde ikinci tık (detail 2) sayılmaz; çift tıklama aralığı uzun ayarlanmış olsa da', () => {
    expect(yokSayilan(tik(0), tik(200, { detail: 2 }))).toEqual([false, true])
    expect(yokSayilan(tik(0), tik(TEKRAR_SURESI_MS + 300, { detail: 2 }))).toEqual([false, true])
  })

  it('dokunmatik: detail hep 1 olsa da aynı yere hızlı ikinci dokunuş sayılmaz', () => {
    expect(yokSayilan(tik(0), tik(TEKRAR_SURESI_MS - 1, { clientX: 105, clientY: 205 }))).toEqual([false, true])
    // işletim sistemlerinin çift tıklama aralığı (yarım saniye) kapsanır
    expect(yokSayilan(tik(0), tik(499))).toEqual([false, true])
    // art arda dört hızlı dokunuş: yalnız ilki
    expect(yokSayilan(tik(0), tik(300), tik(600), tik(900))).toEqual([false, true, true, true])
  })

  it('ayrı kararlar sayılır: başka yere hızlı tık, ya da aynı yere süre dolunca', () => {
    expect(yokSayilan(tik(0), tik(100, { clientY: 240 }))).toEqual([false, false])
    expect(yokSayilan(tik(0), tik(TEKRAR_SURESI_MS))).toEqual([false, false])
  })

  it('klavye (detail 0) hiçbir zaman yok sayılmaz ve sırayı bozmaz', () => {
    expect(yokSayilan(tik(0, { detail: 0 }), tik(10, { detail: 0 }), tik(20, { detail: 0 }))).toEqual([false, false, false])
    expect(yokSayilan(tik(0), tik(50, { detail: 0 }), tik(100))).toEqual([false, false, true])
  })

  it('etikete tıklanınca kutuya giden türetilmiş tık (Firefox: aynı yer, detail 1) işaretlemeyi engellemez', () => {
    const kutu = { closest: () => null } as unknown as EventTarget
    const yazi = { closest: () => ({ control: kutu }) } as unknown as EventTarget
    expect(yokSayilan(tik(0, { target: yazi }), tik(0.2, { target: kutu }))).toEqual([false, false])
    // etikete ÇİFT tıklama: ikincisi yine yok sayılır (kutu bir kez değişir)
    expect(yokSayilan(tik(0, { target: yazi }), tik(0.2, { target: kutu }), tik(180, { target: yazi, detail: 2 }))).toEqual([false, false, true])
    // düğmeden sonra altına kayan kutuya düşen ikinci tık türetilmiş değildir
    const dugme = { closest: () => null } as unknown as EventTarget
    expect(yokSayilan(tik(0, { target: dugme }), tik(150, { target: kutu }))).toEqual([false, true])
    // kutusu olmayan etikette türetilmiş tık olmaz: ikinci tık ikinci tıktır
    const kutusuz = { closest: () => ({ control: null }) } as unknown as EventTarget
    expect(yokSayilan(tik(0, { target: kutusuz }), tik(150))).toEqual([false, true])
  })
})
