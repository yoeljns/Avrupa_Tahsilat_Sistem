import { randomBytes } from 'node:crypto'

/**
 * Okunaklı geçici şifre: Tahsilat-XXXX-XXXX (karışan karakterler yok: 0/O, 1/I).
 * 32 simgelik alfabe 256'yı tam böldüğü için seçim yansızdır (40 bit rastgelelik).
 * Geçici şifreyle giren kullanıcı ilk girişte şifresini değiştirmek zorundadır.
 */
export function geciciSifre(): string {
  const alfabe = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const sec = (n: number) =>
    Array.from(randomBytes(n))
      .map((b) => alfabe[b % alfabe.length])
      .join('')
  return `Tahsilat-${sec(4)}-${sec(4)}`
}
