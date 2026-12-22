/**
 * zamanButcesi.ts — Eşzamanlı (CPU'ya bağlı) bir işi SÜRE SINIRIYLA çalıştırır.
 * YALNIZ SUNUCU (node:vm); tarayıcı paketine alınamaz.
 *
 * Neden: JavaScript tek iş parçacığında çalışır. Bitmeyen bir hesap (ör. "felaket geri
 * izleme"ye giren bir düzenli ifade) isteğin süresi dolana dek sunucu örneğini kilitler;
 * aynı örnekteki diğer istekler de bekler. `setTimeout` böyle bir işi kesemez — zaman
 * aşımı ancak iş bittikten sonra çalışabilir. V8'in betik zaman aşımı ise işi dışarıdan
 * keser (düzenli ifade motorunun içindeyken bile).
 *
 * İş, çağıranın kendi kapsamında çalışır (yeni bağlamda yalnız `f()` çağrısı vardır);
 * döndürdüğü değer ve fırlattığı hata olduğu gibi geçer. Kesilen işin `finally` blokları
 * ÇALIŞMAZ: yalnız yan etkisiz (saf) hesaplar için kullanın.
 */
import vm from 'node:vm'

/** İş, verilen sürede bitmedi (kesildi). */
export class SureAsimi extends Error {
  constructor(public readonly sureMs: number) {
    super(`İşlem ${sureMs} ms içinde bitmedi.`)
    this.name = 'SureAsimi'
  }
}

/** `is`'i en çok `sureMs` milisaniye çalıştırır; süre dolarsa keser ve SureAsimi fırlatır. */
export function sureliCalistir<T>(is: () => T, sureMs: number): T {
  try {
    return vm.runInNewContext('f()', { f: is }, { timeout: Math.max(1, Math.floor(sureMs)) }) as T
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw new SureAsimi(sureMs)
    throw e
  }
}
