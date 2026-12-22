/**
 * istemciIp.ts — İsteği gönderen adres (giriş denemesi sınırı için). Saf fonksiyon.
 *
 * Vercel `x-real-ip` ve `x-forwarded-for` başlıklarını KENDİSİ yazar; istemcinin
 * gönderdiği değer ezilir. Bu yüzden canlıda bu başlıklar güvenilirdir.
 *
 * IPv6'da tek bir bağlantıya /64 blok verilir (2^64 adres). Adres olduğu gibi
 * sayılsaydı saldırgan her denemede adres değiştirip sınırı aşardı; bu yüzden
 * IPv6 adresleri /64 ön ekine indirgenir.
 */

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function ipv4Mu(s: string): boolean {
  const m = IPV4.exec(s)
  return m !== null && m.slice(1).every((p) => Number(p) <= 255)
}

/** IPv6 adresini sekiz gruba açar; geçersizse null. */
function ipv6Gruplari(ham: string): string[] | null {
  let s = ham
  // sondaki gömülü IPv4 (::ffff:1.2.3.4) → iki onaltılık grup
  const sonIki = s.lastIndexOf(':')
  const kuyruk = s.slice(sonIki + 1)
  if (kuyruk.includes('.')) {
    if (!ipv4Mu(kuyruk)) return null
    const [a, b, c, d] = kuyruk.split('.').map(Number)
    s = s.slice(0, sonIki + 1) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16)
  }
  if (!/^[0-9a-f:]+$/.test(s)) return null
  const cift = s.split('::')
  if (cift.length > 2) return null
  const bas = cift[0] ? cift[0].split(':') : []
  const son = cift.length === 2 && cift[1] ? cift[1].split(':') : []
  const eksik = 8 - bas.length - son.length
  if (cift.length === 1 ? bas.length !== 8 : eksik < 1) return null
  const hepsi = [...bas, ...Array<string>(cift.length === 2 ? eksik : 0).fill('0'), ...son]
  if (hepsi.length !== 8 || hepsi.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null
  return hepsi.map((g) => parseInt(g, 16).toString(16))
}

/** Ham başlık değerini sayım anahtarına çevirir; tanınmayan değer '' (bilinmiyor). */
export function ipNormalle(ham: string | null | undefined): string {
  let s = (ham ?? '').trim().toLowerCase()
  if (!s || s.length > 100) return ''
  const koseli = /^\[([^\]]+)\](?::\d{1,5})?$/.exec(s) // [::1]:443
  if (koseli) s = koseli[1]
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$/.test(s)) s = s.slice(0, s.lastIndexOf(':')) // 1.2.3.4:443
  const bolge = s.indexOf('%') // fe80::1%eth0
  if (bolge >= 0) s = s.slice(0, bolge)

  if (ipv4Mu(s)) return s.split('.').map(Number).join('.')
  if (!s.includes(':')) return ''
  const g = ipv6Gruplari(s)
  if (!g) return ''
  // IPv4-eşlemeli adres (::ffff:a.b.c.d) → IPv4
  if (g.slice(0, 5).every((x) => x === '0') && g[5] === 'ffff') {
    const [yuksek, dusuk] = [parseInt(g[6], 16), parseInt(g[7], 16)]
    return `${yuksek >> 8}.${yuksek & 255}.${dusuk >> 8}.${dusuk & 255}`
  }
  return g.slice(0, 4).join(':') + '::/64'
}

export function istemciIp(basliklar: { get(ad: string): string | null }): string {
  const gercek = ipNormalle(basliklar.get('x-real-ip'))
  if (gercek) return gercek
  return ipNormalle((basliklar.get('x-forwarded-for') ?? '').split(',')[0])
}
