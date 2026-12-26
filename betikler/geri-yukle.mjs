#!/usr/bin/env node
/**
 * geri-yukle.mjs — "Tam veri" yedeğini BOŞ bir veritabanına yükler (README → "Yedekten geri yükleme").
 *
 *   node betikler/geri-yukle.mjs "tam-veri_2026-12-26_1200.xlsx" "postgresql://…"
 *
 * Adres verilmezse GERI_YUKLE_URL ortam değişkeni okunur (şifre komut geçmişinde kalmaz).
 *
 * GÜVENLİK
 *  * Hedefte tek bir firma, irsaliye, ödeme … varsa HİÇBİR ŞEY yapmaz: çalışan bir veritabanının
 *    üzerine yazılamaz.
 *  * Her tablonun içeriği dosyadaki özetiyle karşılaştırılır: bozulmuş ya da elle değiştirilmiş dosya
 *    yüklenmez.
 *  * Tek işlemdir: her tablonun kayıt sayısı dosyadakiyle karşılaştırılır; biri tutmazsa ya da bir satır
 *    yazılamazsa veritabanı başlamadan önceki haliyle kalır.
 *  * Uzak sunucuya şifrelenmemiş bağlantı kurmaz (adreste sslmode yoksa şifre ve veri düz metin giderdi).
 *  * Dosyanın biçimi: src/lib/yedek/tamVeriKitabi.ts.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import pg from 'pg'
import * as XLSX from 'xlsx'

const UZUN_ISARETI = /^⟦uzun metin (\d+)⟧$/
const PARCA_SATIR = 500
const BASKA_KOPYA = 'Hiçbir şey yüklenmedi; dosyanın başka bir kopyasıyla ya da başka bir günün yedeğiyle deneyin.'

/** Tablonun içeriğinin özeti; dosyayı yazan src/lib/yedek/tamVeriKitabi.ts aynısını hesaplar */
function tabloOzeti(tablo, geriYukleme, sutunlar, satirlar) {
  const ozet = createHash('sha256').update(JSON.stringify([tablo, geriYukleme, sutunlar]))
  for (const s of satirlar) ozet.update(JSON.stringify(sutunlar.map((_, i) => (s[i] === undefined || s[i] === '' ? null : s[i]))))
  return ozet.digest('hex')
}

function kitabiAc(baytlar) {
  try {
    return XLSX.read(baytlar, { type: 'buffer', dense: true, raw: true })
  } catch {
    throw new Error(`Dosya açılamadı: bozulmuş ya da bir Excel dosyası değil. ${BASKA_KOPYA}`)
  }
}

/** Dosyayı okur ve denetler → [{ tablo, aciklama, geriYukleme, sutunlar, satirlar }] */
export function yedekOku(baytlar) {
  const wb = kitabiAc(baytlar)
  const satirlari = (ad) => {
    if (!wb.Sheets[ad]) throw new Error(`Dosyada "${ad}" sayfası yok: bu bir tam veri yedeği değil ya da değiştirilmiş.`)
    return XLSX.utils.sheet_to_json(wb.Sheets[ad], { header: 1, raw: true, blankrows: false })
  }
  const uzunlar = new Map()
  if (wb.Sheets['Uzun metinler']) {
    for (const [no, , metin] of satirlari('Uzun metinler').slice(1)) uzunlar.set(no, (uzunlar.get(no) ?? '') + (metin ?? ''))
  }
  const coz = (d) => {
    const m = typeof d === 'string' ? UZUN_ISARETI.exec(d) : null
    if (!m) return d
    if (!uzunlar.has(Number(m[1]))) throw new Error(`"Uzun metinler" sayfasında ${m[1]} numaralı metin yok. ${BASKA_KOPYA}`)
    return uzunlar.get(Number(m[1]))
  }
  const tablolar = satirlari('Tablolar')
    .slice(1)
    .map(([tablo, aciklama, kayit, geriYukleme, ozet]) => {
      const [sutunlar, ...satirlar] = satirlari(tablo)
      if (satirlar.length !== kayit) throw new Error(`"${tablo}" sayfasında ${satirlar.length} kayıt var, "Tablolar" sayfası ${kayit} diyor: dosya değiştirilmiş. ${BASKA_KOPYA}`)
      const cozulen = satirlar.map((s) => s.map(coz))
      if (tabloOzeti(tablo, geriYukleme, sutunlar, cozulen) !== ozet) throw new Error(`"${tablo}" sayfasının içeriği yedek alındığı günkü gibi değil: dosya bozulmuş ya da elle değiştirilmiş. ${BASKA_KOPYA}`)
      return { tablo, aciklama, geriYukleme, sutunlar, satirlar: cozulen }
    })
  const bilinen = new Set(['Bilgi', 'Tablolar', 'Uzun metinler', ...tablolar.map((t) => t.tablo)])
  const fazla = wb.SheetNames.filter((s) => !bilinen.has(s))
  if (fazla.length > 0) throw new Error(`"Tablolar" sayfasında ${fazla.map((s) => `"${s}"`).join(', ')} satırı yok: dosya değiştirilmiş. ${BASKA_KOPYA}`)
  return tablolar
}

const ad = (s) => `"${String(s).replaceAll('"', '""')}"`

/** Hedef tablonun sütunları ve birincil anahtarı */
async function hedefTablo(db, tablo) {
  const { rows } = await db.query(
    `select a.attname as ad, a.attnotnull as zorunlu, a.attidentity <> '' as kimlik, t.typcategory as tur,
            a.atttypid in ('json'::regtype, 'jsonb'::regtype) as json,
            exists (select 1 from pg_index i where i.indrelid = c.oid and i.indisprimary and a.attnum = any (i.indkey)) as anahtar
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     join pg_type t on t.oid = a.atttypid
     where n.nspname = 'public' and c.relkind = 'r' and c.relname = $1`,
    [tablo],
  )
  if (rows.length === 0) throw new Error(`Hedef veritabanında "${tablo}" tablosu yok: önce supabase/migrations altındaki bütün göçleri sırayla çalıştırın.`)
  return new Map(rows.map((r) => [r.ad, r]))
}

async function tabloYukle(db, { tablo, geriYukleme, sutunlar, satirlar }) {
  const hedef = await hedefTablo(db, tablo)
  const eksik = sutunlar.filter((s) => !hedef.has(s))
  if (eksik.length > 0) throw new Error(`"${tablo}" tablosunda ${eksik.join(', ')} sütunu yok: yedek daha yeni bir sürümden; bütün göçleri çalıştırın.`)
  const h = sutunlar.map((s) => hedef.get(s))
  const anahtar = h.filter((s) => s.anahtar).map((s) => s.ad)

  // jsonb: hücre yoksa NULL, "null" yazıyorsa JSON null'dır. Boş bırakılamayan yazı sütununda hücrenin
  // olmaması boş yazıdır (dosya başka bir programla kaydedildiyse boş yazılı hücreler düşer).
  const ifadeler = h.map((s) => (s.json ? `x.r -> '${s.ad.replaceAll("'", "''")}'` : s.zorunlu && s.tur === 'S' ? `coalesce(p.${ad(s.ad)}, '')` : `p.${ad(s.ad)}`))
  const guncelle = sutunlar.filter((s) => !anahtar.includes(s)).map((s) => `${ad(s)} = excluded.${ad(s)}`)
  const cakisma = geriYukleme === 'ekle' ? '' : `on conflict (${anahtar.map(ad).join(', ')}) do update set ${guncelle.length > 0 ? guncelle.join(', ') : `${ad(anahtar[0])} = excluded.${ad(anahtar[0])}`}`
  const sql = `insert into public.${ad(tablo)} (${sutunlar.map(ad).join(', ')}) overriding system value
    select ${ifadeler.join(', ')}
    from jsonb_array_elements($1::jsonb) as x(r) cross join lateral jsonb_populate_record(null::public.${ad(tablo)}, x.r) as p ${cakisma}`

  const nesneler = satirlar.map((satir) => {
    const n = {}
    h.forEach((s, i) => {
      const d = satir[i]
      if (d === undefined || d === null) return
      n[s.ad] = s.json || s.tur === 'A' ? JSON.parse(d) : d
    })
    return n
  })
  if (geriYukleme === 'degistir') {
    // Göçlerin eklediği, yedekte olmayan satırlar (ör. yöneticinin sildiği tanıma kuralı)
    await db.query(`delete from public.${ad(tablo)} t where not exists (select 1 from jsonb_array_elements($1::jsonb) as x(r)
      where ${anahtar.map((a) => `x.r ->> '${a}' = t.${ad(a)}::text`).join(' and ')})`, [JSON.stringify(nesneler.map((n) => Object.fromEntries(anahtar.map((a) => [a, String(n[a])]))))])
  }
  for (let i = 0; i < nesneler.length; i += PARCA_SATIR) await db.query(sql, [JSON.stringify(nesneler.slice(i, i + PARCA_SATIR))])

  // Sıra sayacı, yüklenen en büyük numaradan sonra sürsün
  for (const s of h.filter((x) => x.kimlik)) {
    await db.query(`select setval(pg_get_serial_sequence($1, $2), greatest((select max(${ad(s.ad)}) from public.${ad(tablo)}), 1))`, [`public.${ad(tablo)}`, s.ad])
  }
}

const say = async (db, tablo) => (await db.query(`select count(*)::int as n from public.${ad(tablo)}`)).rows[0].n

/** Yedeği yükler; her tablonun sayısını karşılaştırır. Dönen: [{ tablo, aciklama, dosyada, veritabaninda }] */
export async function geriYukle(db, tablolar) {
  const yuklenecek = tablolar.filter((t) => t.geriYukleme !== 'bilgi')
  await db.query('begin')
  try {
    for (const t of yuklenecek.filter((x) => x.geriYukleme === 'ekle')) {
      await hedefTablo(db, t.tablo)
      const n = await say(db, t.tablo)
      if (n > 0) throw new Error(`Hedef veritabanı boş değil: "${t.tablo}" tablosunda ${n} kayıt var. Hiçbir şey değiştirilmedi.`)
    }
    const sonuc = []
    for (const t of yuklenecek) {
      await tabloYukle(db, t)
      const n = await say(db, t.tablo)
      // "guncelle": hedefin kendi satırları (ör. veritabanı etiketi) kalır, sayı fazla olabilir
      if (t.geriYukleme === 'guncelle' ? n < t.satirlar.length : n !== t.satirlar.length) {
        throw new Error(`"${t.tablo}": dosyada ${t.satirlar.length}, veritabanında ${n} kayıt. Hiçbir şey değiştirilmedi.`)
      }
      sonuc.push({ tablo: t.tablo, aciklama: t.aciklama, dosyada: t.satirlar.length, veritabaninda: n })
    }
    await db.query('commit')
    return sonuc
  } catch (e) {
    // Bağlantı koptuysa geri alma isteği de gidemez (sunucu işlemi kendisi geri alır): asıl neden örtülmesin
    await db.query('rollback').catch(() => {})
    throw e
  }
}

/** Adres uzak bir sunucuyu şifrelenmemiş bağlantıyla mı gösteriyor? (pg.Client'ın kendi okuduğu host ve ssl) */
export function sifresizUzakMi({ host, ssl }) {
  return !ssl && !!host && !host.startsWith('/') && !['localhost', '127.0.0.1', '::1'].includes(host)
}

const SERTIFIKA_IPUCU = 'Adresin sonunda ?sslmode=verify-full&sslrootcert=<Supabase\'den indirilen sertifika dosyası> olmalı (README → "Yedekten geri yükleme").'
const ULASILAMADI = 'Veritabanı sunucusuna ulaşılamadı. Adresi Supabase → Connect → Session pooler satırından yeniden kopyalayın ve internet bağlantısını denetleyin.'
const KOPTU =
  'Veritabanı bağlantısı yarıda koptu. Yükleme tek işlemdir, yarım kayıt kalmaz: komutu yeniden çalıştırın. "Boş değil" derse ilk yükleme tamamlanmış demektir.'
const IPUCU = {
  ERR_INVALID_URL: 'Bağlantı adresi okunamadı. Şifredeki # ? & / % gibi işaretler yüzde koduyla yazılmalı (ör. # yerine %23).',
  SELF_SIGNED_CERT_IN_CHAIN: `Sunucunun sertifikası doğrulanamadı. ${SERTIFIKA_IPUCU}`,
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: `Sunucunun sertifikası doğrulanamadı. ${SERTIFIKA_IPUCU}`,
  ERR_TLS_CERT_ALTNAME_INVALID: 'Sunucunun sertifikası bu adrese ait değil; bağlanılmadı. Adresi Supabase → Connect ekranından yeniden kopyalayın.',
  '28P01': 'Veritabanı şifresi kabul edilmedi. Şifre, Supabase → Database Settings bölümündeki veritabanı şifresidir; # ? & / % gibi işaretleri yüzde koduyla yazın.',
  '57P01': KOPTU,
  ECONNRESET: KOPTU,
  EPIPE: KOPTU,
  ENOTFOUND: ULASILAMADI,
  ECONNREFUSED: ULASILAMADI,
  ETIMEDOUT: ULASILAMADI,
}
/** Kullanıcıya yazılacak ileti. Bağlantı adresi (şifre) hiçbir zaman yazılmaz. */
function hataIletisi(e) {
  if (e.code === 'ENOENT') return `Dosya bulunamadı: ${e.path}`
  if (/^Connection terminated/.test(e.message)) return KOPTU
  return IPUCU[e.code] ?? e.message
}

async function calistir() {
  const [dosya, adres = process.env.GERI_YUKLE_URL] = process.argv.slice(2)
  if (!dosya || !adres) {
    console.error('Kullanım: node betikler/geri-yukle.mjs <tam-veri.xlsx> <postgresql://…>   (adres yerine GERI_YUKLE_URL de olur)')
    process.exit(2)
  }
  const tablolar = yedekOku(readFileSync(dosya))
  const db = new pg.Client({ connectionString: adres })
  // Dinleyen olmazsa kopan bağlantı süreci hata dökümüyle düşürür; nedeni bekleyen sorgu zaten bildirir
  db.on('error', () => {})
  if (sifresizUzakMi(db)) throw new Error(`Bu adresle bağlantı şifrelenmez; hiçbir şey gönderilmedi. ${SERTIFIKA_IPUCU}`)
  await db.connect()
  try {
    for (const s of await geriYukle(db, tablolar)) console.log(`${s.aciklama.padEnd(36)} ${String(s.dosyada).padStart(7)} → ${String(s.veritabaninda).padStart(7)}`)
    const bilgi = tablolar.filter((t) => t.geriYukleme === 'bilgi').map((t) => `${t.aciklama}: ${t.satirlar.length}`)
    console.log(`\nTamam. Sırada: hesapları yeniden açın (${bilgi.join(', ')}), sonra Yönetim → Genel Bakış → "Yeniden Hesapla".`)
  } finally {
    await db.end().catch(() => {})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  calistir().catch((e) => {
    console.error(hataIletisi(e))
    process.exit(1)
  })
}
