#!/usr/bin/env node
/**
 * İrsaliye uyarısının sesini üretir: public/uyari.wav (iki notalı zil, iki kez; ~2 sn).
 * Dosya baştan sona burada hesaplanır; dışarıdan alınmış ses yoktur. Kullanım: node betikler/uyari-sesi.mjs
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const HIZ = 16000
/** Baştaki sessizlik: ses "hazırlanırken" (src/lib/gunluk/ses.ts) çalınıp durdurulur, duyulmamalıdır */
const SESSIZ = 0.3
const NOTALAR = [
  { an: 0, frekans: 880 },
  { an: 0.18, frekans: 1174.66 },
  { an: 0.8, frekans: 880 },
  { an: 0.98, frekans: 1174.66 },
]
const SURE = SESSIZ + 1.9

const ornekler = new Int16Array(Math.round(SURE * HIZ))
for (let i = 0; i < ornekler.length; i++) {
  const t = i / HIZ - SESSIZ
  let deger = 0
  for (const n of NOTALAR) {
    const x = t - n.an
    if (x < 0) continue
    // Ani başlangıç "tık" sesi çıkarır: 5 ms'de yükselir, sonra söner
    const zarf = Math.min(1, x / 0.005) * Math.exp(-x * 5)
    deger += zarf * (Math.sin(2 * Math.PI * n.frekans * x) + 0.25 * Math.sin(4 * Math.PI * n.frekans * x))
  }
  const kapanis = Math.min(1, (SURE - i / HIZ) / 0.05)
  ornekler[i] = Math.round(Math.max(-1, Math.min(1, deger * 0.4 * kapanis)) * 32767)
}

const veri = Buffer.from(ornekler.buffer)
const baslik = Buffer.alloc(44)
baslik.write('RIFF', 0)
baslik.writeUInt32LE(36 + veri.length, 4)
baslik.write('WAVEfmt ', 8)
baslik.writeUInt32LE(16, 16)
baslik.writeUInt16LE(1, 20) // PCM
baslik.writeUInt16LE(1, 22) // tek kanal
baslik.writeUInt32LE(HIZ, 24)
baslik.writeUInt32LE(HIZ * 2, 28)
baslik.writeUInt16LE(2, 32)
baslik.writeUInt16LE(16, 34)
baslik.write('data', 36)
baslik.writeUInt32LE(veri.length, 40)
writeFileSync(fileURLToPath(new URL('../public/uyari.wav', import.meta.url)), Buffer.concat([baslik, veri]))
