-- ============================================================================
-- 0012_borclar.sql — BORÇLAR: tek tablo (iki taraf birlikte), gecikme dökümü ve
--                    "vadesi geçmiş" rakamlarında iki tarafın birlikte sayılması
--
--   * rpc_takvim: p_side NULL verilirse Konsinye ve Peşin tarafı BİRLİKTE döner
--     (hücre = firmanın o gündeki bütün borçları). Taraf verilen çağrı eskisi
--     gibidir. Yeni bilgiler yalnız YENİ anahtarlarla gelir:
--       ozet.taraflar        : süzgeçli görünümün taraf kırılımı (kalan, gecikmiş,
--                              yaşlandırma dilimleri)
--       ay_taraflar          : seçili ayın taraf kırılımı (borç, ödeme, kalan,
--                              gecikmiş) — ay_ozet ile AYNI ay penceresi ve satır
--                              kümesi; taraf verilmeyen çağrıda iki tarafın toplamı
--                              ay_ozet'tir
--       kategoriler_tum      : taraftan ve süzgeçten bağımsız kategori × taraf
--                              toplamları (süzgeç düğmeleri)
--       firma satırında      : once_gecikmis, sonra_gecikmis (seçili aydan önceki /
--                              sonraki vadelerin gecikmiş kısmı — ekran tahmin
--                              yürütmez), kalan_vadeli / kalan_pesin,
--                              gecikmis_vadeli / gecikmis_pesin
--   * rpc_gecikme_dokumu: gecikmiş borcun vade ayı × firma × taraf dökümü. Takvimdeki
--     her "gecikmiş" rakamı bu fonksiyonun bir süzgeciyle KURUŞU KURUŞUNA aynıdır.
--   * rpc_taksit_kalemleri: bir firmanın bir vade aralığındaki taksitleri (fiş no,
--     irsaliye tarihi, vade, kategori, borç, ödenen, kalan). Satır sınırlıdır;
--     toplamlar sınırdan bağımsız olarak TÜM satırlar üzerinden hesaplanır.
--   * rpc_pano_ozeti: yeni anahtar vade_tum — vade pencereleri (gecikmiş, 7 gün,
--     30 gün) Konsinye ve Peşin tarafı BİRLİKTE, taraf kırılımıyla. Eski "vade"
--     anahtarı (yalnız Konsinye tarafı) aynen durur.
--   * rpc_firma_listesi: firma satırında yeni anahtarlar gecikmis_tum (iki taraf
--     birlikte), gecikmis_pesin (bunun Peşin kısmı) ve ilk_vade_tum (taraf
--     ayırmadan ilk açık vade). Eski gecikmis / ilk_vade (yalnız Konsinye tarafı)
--     aynen durur.
--
--   Gecikmiş tanımı her yerde tektir: vade < bugün VE kalan > 0. "Bugün" çağıran
--   tarafından verilir (Türkiye günü). Koşul rpc_takvim, rpc_gecikme_dokumu ve
--   rpc_taksit_kalemleri'nde HARFİYEN aynı yazılır: "due_date < p_bugun and
--   kalan > 0" (kalan = remaining_eur_cents) — gecikmiş toplamlarının süzgecinde,
--   dökümün satır kümesinde ve "yalnız gecikmiş" kalem süzgecinde. Yaşlandırma
--   dilimleri aynı koşulun gün aralığına bölünmüş halidir ("kalan > 0 and
--   p_bugun - due_date between ..."). rpc_pano_ozeti ve rpc_firma_listesi de aynı
--   koşulu kullanır: satır kümeleri "kalan > 0" taksitlerdir, süzgeç "vade < bugün".
--
--   DEĞİŞMEZ: installments.remaining_eur_cents hiçbir zaman eksi değildir. Bunu
--   hesap motoru sağlar (src/lib/engine/reconcile.ts); veritabanında CHECK yoktur.
--   Değişmez geçerliyken "kalan > 0" koşulu hiçbir toplamı değiştirmez: eski
--   anahtarlar eski değerlerini verir. Bir gün eksi kalan yazılırsa (elle düzeltme
--   vb.) gecikmiş rakamları yine dökümle kuruşu kuruşuna aynı kalır. Koşul yalnız
--   GECİKMİŞ toplamlarını korur: kalan toplamları, gün hücreleri (gunler) ve
--   firmanın listeye girme koşulu net toplamdır; eksi kalan onları azaltır
--   (ekran ay içi gecikmişi gün hücrelerinden türetir).
--
--   rpc_takvim, rpc_gecikme_dokumu ve rpc_taksit_kalemleri AYNI satır kümesinden
--   okur: kalanı hesaplanmış taksitler (installments.remaining_eur_cents is not
--   null) + irsaliyenin etkin kategorisi. v_installments_scope ile aynı kümedir;
--   görünüm yerine tablolar okunur ki rakamlar rpc_takvim ile birebir tutsun (ve
--   0005'teki gibi hızlı olsun). rpc_pano_ozeti / rpc_firma_listesi'ndeki yeni
--   anahtarlar eski "vade" / "gecikmis" anahtarlarının okuduğu kümeden okur
--   (kalanı > 0 olan taksitler), yalnız taraf süzgeci yoktur. Taksitin firması
--   irsaliyesinin firmasıdır (içe aktarma bunu korur); bu yüzden iki küme aynı
--   gecikmişi verir.
--
--   SECURITY INVOKER (varsayılan): installments / invoices / firms üzerindeki RLS
--   çağıranın kimliğiyle uygulanır — pazarlamacı yalnız kendi firmalarını alır.
--
-- GERİ UYUM: imzalar aynıdır; hiçbir eski anahtarın anlamı ya da değeri değişmez,
-- yalnız YENİ anahtar eklenir. rpc_takvim'e taraf gönderen önceki sürüm aynı
-- anahtarları aynı değerlerle alır. rpc_pano_ozeti (son tanımı 0008) ve
-- rpc_firma_listesi (son tanımı 0005) aynı gövde ve aynı niteliklerle (SQL, STABLE,
-- SECURITY INVOKER, search_path = public, pg_temp) yeniden kurulur; hibeleri
-- değişmez. rpc_rapor_verisi (0010) Pano özetini içine aldığı için vade_tum
-- raporun "pano" bölümünde de görünür; başka hiçbir şey değişmez.
-- rpc_gecikme_dokumu ve rpc_taksit_kalemleri YENİ fonksiyondur. Tablo, kolon ya
-- da veri değişmez.
--
-- UYARI — GÖÇLER SIRAYLA ÇALIŞIR: "create or replace function" gövdeyi o dosyadaki
-- haliyle YENİDEN yazar. Bu göçten sonra ESKİ bir göç dosyasını tek başına yeniden
-- çalıştırmak (0005, 0006, 0007, 0008) rpc_takvim / rpc_pano_ozeti /
-- rpc_firma_listesi'nin eski gövdesini geri getirir; yeni anahtarlar kaybolur.
-- Göç dosyaları her zaman numara sırasıyla ve SON dosyaya kadar çalıştırılır.
--
-- GERİ ALMA (gerekirse, elle). Dosyaların TAMAMINI değil, yalnız adı geçen
-- "create or replace function ... $$;" deyimlerini yeniden çalıştırın (0005'in
-- tamamı, sonraki göçlerin değiştirdiği politika ve fonksiyonları da eski haline
-- döndürür):
--   1) 0008_duzeltmeler.sql içindeki rpc_takvim ve rpc_pano_ozeti tanımları
--   2) 0005_hiz_rls.sql içindeki rpc_firma_listesi tanımı
--   3) comment on function public.rpc_takvim(text, date, date, date, text[]) is null;
--      drop function if exists public.rpc_gecikme_dokumu(date, text, text[], uuid, date, date);
--      drop function if exists public.rpc_taksit_kalemleri(date, uuid, date, date, text, text[], boolean, integer);
--      notify pgrst, 'reload schema';
-- Hibeler "create or replace" ile korunur; yeniden vermek gerekmez.
-- Yeni uygulama sürümü yayındayken geri almayın (Borçlar sayfası bunlara bağlıdır).
--
-- SIRA: bu göç, onu kullanan uygulama sürümünden ÖNCE uygulanır.
-- 0011_guvenlik.sql'den SONRA çalıştırın. İdempotenttir.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Takvim: taraf isteğe bağlı
-- ---------------------------------------------------------------------------
create or replace function public.rpc_takvim(
  p_side text,
  p_ay_bas date,
  p_ay_son date,
  p_bugun date,
  p_kategoriler text[] default null)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  sonuc jsonb;
begin
  -- NULL = iki taraf birlikte (0012). Tanınmayan değer eskisi gibi reddedilir.
  if p_side is not null and p_side not in ('PESIN', 'VADELI') then
    raise exception 'rpc_takvim: geçersiz taraf %', p_side using errcode = '22023';
  end if;

  with t0 as (
    select t.firm_id, t.side as taraf, t.due_date,
           t.amount_eur_cents as borc,
           t.remaining_eur_cents as kalan,
           t.amount_eur_cents - t.remaining_eur_cents as odeme,
           t.no_date_flag as tarihsiz,
           coalesce(i.sale_type_override, i.sale_type_auto) as kategori
    from public.installments t
    join public.invoices i on i.id = t.invoice_id
    where t.remaining_eur_cents is not null),
  -- taraf süzgeci (kategori düğmeleri bu kümeden hesaplanır: önceki davranış)
  t1 as (
    select * from t0 where p_side is null or t0.taraf = p_side),
  s as (
    select * from t1
    where p_kategoriler is null or cardinality(p_kategoriler) = 0 or t1.kategori = any (p_kategoriler)),
  -- Gecikmiş = vade < bugün VE kalan > 0: aşağıdaki HER gecikmiş toplamında aynı iki koşul
  -- (rpc_gecikme_dokumu ve rpc_taksit_kalemleri ile harfiyen aynı; bkz. dosya başı "DEĞİŞMEZ").
  fa as (
    select s.firm_id,
      sum(s.borc) as toplam_borc, sum(s.odeme) as toplam_odeme, sum(s.kalan) as toplam_kalan,
      coalesce(sum(s.kalan) filter (where s.due_date < p_ay_bas), 0) as once_kalan,
      coalesce(sum(s.kalan) filter (where s.due_date > p_ay_son), 0) as sonra_kalan,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0), 0) as gecikmis,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0 and s.due_date < p_ay_bas), 0) as once_gecikmis,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0 and s.due_date > p_ay_son), 0) as sonra_gecikmis,
      coalesce(sum(s.kalan) filter (where s.taraf = 'VADELI'), 0) as kalan_vadeli,
      coalesce(sum(s.kalan) filter (where s.taraf = 'PESIN'), 0) as kalan_pesin,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0 and s.taraf = 'VADELI'), 0) as gecikmis_vadeli,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0 and s.taraf = 'PESIN'), 0) as gecikmis_pesin,
      coalesce(bool_or(s.tarihsiz and s.kalan > 0), false) as tarihsiz
    from s group by s.firm_id),
  ga as (
    select s.firm_id, s.due_date, sum(s.borc) as borc, sum(s.odeme) as odeme, sum(s.kalan) as kalan
    from s where s.due_date between p_ay_bas and p_ay_son
    group by s.firm_id, s.due_date),
  gj as (
    select ga.firm_id, jsonb_object_agg(ga.due_date::text, jsonb_build_array(ga.borc, ga.odeme, ga.kalan)) as gunler
    from ga group by ga.firm_id),
  -- süzgeçli görünümün taraf kırılımı (özet şeridi ve yaşlandırma kartlarının alt satırı)
  ta as (
    select s.taraf,
      coalesce(sum(s.borc), 0) as borc,
      coalesce(sum(s.odeme), 0) as odenen,
      coalesce(sum(s.kalan), 0) as kalan,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0), 0) as gecikmis,
      coalesce(sum(s.kalan) filter (where s.due_date between p_bugun and p_bugun + 6), 0) as yakin_7,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and s.due_date >= p_bugun), 0) as yas_gelmemis,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 1 and 30), 0) as yas_1_30,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 31 and 60), 0) as yas_31_60,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 61 and 90), 0) as yas_61_90,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date > 90), 0) as yas_90p,
      count(distinct s.firm_id) filter (where s.kalan > 0) as firma
    from s group by s.taraf),
  -- seçili ayın taraf kırılımı: ay_ozet ile AYNI satır kümesi (ay penceresi + süzgeçler)
  ayt as (
    select s.taraf,
      coalesce(sum(s.borc), 0) as borc,
      coalesce(sum(s.odeme), 0) as odeme,
      coalesce(sum(s.kalan), 0) as kalan,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0), 0) as gecikmis
    from s where s.due_date between p_ay_bas and p_ay_son
    group by s.taraf)
  select jsonb_build_object(
    'run_id', (select v.run_id from public.v_current_run v),
    'ozet', (select jsonb_build_object(
        'toplam_borc', coalesce(sum(s.borc), 0),
        'toplam_odenen', coalesce(sum(s.odeme), 0),
        'toplam_kalan', coalesce(sum(s.kalan), 0),
        'gecikmis', coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0), 0),
        'yakin_7', coalesce(sum(s.kalan) filter (where s.due_date between p_bugun and p_bugun + 6), 0),
        'tarihsiz_adet', count(*) filter (where s.tarihsiz and s.kalan > 0),
        'yas_0_30', coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date <= 30), 0),
        'yas_31_60', coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 31 and 60), 0),
        'yas_61_90', coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 61 and 90), 0),
        'yas_90p', coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date > 90), 0),
        -- 0008: vadesi gelmemiş ayrı dilim; eski yas_0_30 (vadesi gelmemiş dahil) önceki sürüm için kalır
        'yas_gelmemis', coalesce(sum(s.kalan) filter (where s.kalan > 0 and s.due_date >= p_bugun), 0),
        'yas_1_30', coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 1 and 30), 0),
        -- 0012: taraf kırılımı — { "VADELI": {...}, "PESIN": {...} }; satırı olmayan taraf yer almaz
        'taraflar', coalesce((
          select jsonb_object_agg(ta.taraf, jsonb_build_object(
            'borc', ta.borc, 'odenen', ta.odenen, 'kalan', ta.kalan, 'gecikmis', ta.gecikmis, 'yakin_7', ta.yakin_7,
            'yas_gelmemis', ta.yas_gelmemis, 'yas_1_30', ta.yas_1_30, 'yas_31_60', ta.yas_31_60,
            'yas_61_90', ta.yas_61_90, 'yas_90p', ta.yas_90p, 'firma', ta.firma))
          from ta), '{}'::jsonb))
      from s),
    'ay_ozet', (select jsonb_build_object(
        'borc', coalesce(sum(s.borc), 0),
        'odeme', coalesce(sum(s.odeme), 0),
        'kalan', coalesce(sum(s.kalan), 0),
        'gecikmis', coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0), 0))
      from s where s.due_date between p_ay_bas and p_ay_son),
    -- 0012: seçili ayın taraf kırılımı — { "VADELI": {...}, "PESIN": {...} }; o ayda satırı olmayan
    -- taraf yer almaz (ozet.taraflar ile aynı kural). Taraf verilmeyen çağrıda toplamı ay_ozet'tir.
    'ay_taraflar', coalesce((
      select jsonb_object_agg(ayt.taraf, jsonb_build_object(
        'borc', ayt.borc, 'odeme', ayt.odeme, 'kalan', ayt.kalan, 'gecikmis', ayt.gecikmis))
      from ayt), '{}'::jsonb),
    'aylar', coalesce((
      select jsonb_agg(jsonb_build_object('ay', m.ay, 'borc', m.borc, 'kalan', m.kalan) order by m.ay)
      from (select to_char(s.due_date, 'YYYY-MM') as ay, sum(s.borc) as borc, sum(s.kalan) as kalan
            from s group by 1) m), '[]'::jsonb),
    'kategoriler', coalesce((
      select jsonb_agg(jsonb_build_object('kod', k.kategori, 'borc', k.borc, 'kalan', k.kalan,
                                          'gecikmis', k.gecikmis, 'firma', k.firma) order by k.kategori)
      from (select t1.kategori, sum(t1.borc) as borc, sum(t1.kalan) as kalan,
                   coalesce(sum(t1.kalan) filter (where t1.due_date < p_bugun and t1.kalan > 0), 0) as gecikmis,
                   count(distinct t1.firm_id) as firma
            from t1 group by t1.kategori) k), '[]'::jsonb),
    -- 0012: taraftan ve süzgeçten bağımsız (Tümü · Konsinye tarafı · Peşin tarafı · kategoriler)
    'kategoriler_tum', coalesce((
      select jsonb_agg(jsonb_build_object('kod', k.kategori, 'taraf', k.taraf, 'borc', k.borc, 'kalan', k.kalan,
                                          'gecikmis', k.gecikmis, 'firma', k.firma) order by k.kategori, k.taraf)
      from (select t0.kategori, t0.taraf, sum(t0.borc) as borc, sum(t0.kalan) as kalan,
                   coalesce(sum(t0.kalan) filter (where t0.due_date < p_bugun and t0.kalan > 0), 0) as gecikmis,
                   count(distinct t0.firm_id) as firma
            from t0 group by t0.kategori, t0.taraf) k), '[]'::jsonb),
    'firmalar', coalesce((
      select jsonb_agg(jsonb_build_object(
        'firm_id', fa.firm_id, 'kod', f.code_norm, 'ad', f.name,
        'sorumlu', nullif(upper(split_part(coalesce(f.pazarlamaci_email, ''), '@', 1)), ''),
        'toplam_borc', fa.toplam_borc, 'toplam_odeme', fa.toplam_odeme, 'toplam_kalan', fa.toplam_kalan,
        'once_kalan', fa.once_kalan, 'sonra_kalan', fa.sonra_kalan, 'gecikmis', fa.gecikmis,
        'once_gecikmis', fa.once_gecikmis, 'sonra_gecikmis', fa.sonra_gecikmis,
        'kalan_vadeli', fa.kalan_vadeli, 'kalan_pesin', fa.kalan_pesin,
        'gecikmis_vadeli', fa.gecikmis_vadeli, 'gecikmis_pesin', fa.gecikmis_pesin,
        'tarihsiz', fa.tarihsiz, 'gunler', coalesce(gj.gunler, '{}'::jsonb))
        order by f.code_norm)
      from fa
      join public.firms f on f.id = fa.firm_id
      left join gj on gj.firm_id = fa.firm_id
      where fa.toplam_kalan > 0 or gj.firm_id is not null), '[]'::jsonb),
    -- 0007: kategori etiketleri ve görünüm ayarları
    'kategori_meta', public.kategori_meta())
  into sonuc;

  return sonuc;
end $$;

comment on function public.rpc_takvim(text, date, date, date, text[]) is
  'Borçlar takvimi: firma × vade günü (seçili ay), özet, yaşlandırma, süzgeç düğmeleri — tek turda. p_side NULL = iki taraf birlikte.';

-- ---------------------------------------------------------------------------
-- 2) Gecikme dökümü: vade ayı × firma × taraf
--    firmalar : [{id, kod, ad, sorumlu}] — sıra = dizideki konum
--    satirlar : [firma_sırası, 'YYYY-MM', taraf, gecikmiş tutar, taksit sayısı, en eski vade]
--    toplam   : satırların toplamı (kuruş); adet: taksit sayısı
--    Süzgeçler isteğe bağlıdır: taraf, kategoriler, tek firma, vade aralığı (uçlar dahil).
-- ---------------------------------------------------------------------------
create or replace function public.rpc_gecikme_dokumu(
  p_bugun date,
  p_side text default null,
  p_kategoriler text[] default null,
  p_firm_id uuid default null,
  p_vade_bas date default null,
  p_vade_son date default null)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  sonuc jsonb;
begin
  if p_bugun is null then
    raise exception 'rpc_gecikme_dokumu: bugün verilmedi' using errcode = '22023';
  end if;
  if p_side is not null and p_side not in ('PESIN', 'VADELI') then
    raise exception 'rpc_gecikme_dokumu: geçersiz taraf %', p_side using errcode = '22023';
  end if;

  with s as (
    select t.firm_id, t.side as taraf, t.due_date, t.remaining_eur_cents as kalan
    from public.installments t
    join public.invoices i on i.id = t.invoice_id
    where t.due_date < p_bugun and t.remaining_eur_cents > 0
      and (p_side is null or t.side = p_side)
      and (p_firm_id is null or t.firm_id = p_firm_id)
      and (p_vade_bas is null or t.due_date >= p_vade_bas)
      and (p_vade_son is null or t.due_date <= p_vade_son)
      and (p_kategoriler is null or cardinality(p_kategoriler) = 0
           or coalesce(i.sale_type_override, i.sale_type_auto) = any (p_kategoriler))),
  f as (
    select fr.id, fr.code_norm, fr.name,
           nullif(upper(split_part(coalesce(fr.pazarlamaci_email, ''), '@', 1)), '') as sorumlu,
           (row_number() over (order by fr.code_norm, fr.id) - 1)::int as sira
    from public.firms fr
    where fr.id in (select s.firm_id from s)),
  h as (
    select f.sira, to_char(s.due_date, 'YYYY-MM') as ay, s.taraf,
           sum(s.kalan) as tutar, count(*)::int as adet, min(s.due_date) as en_eski
    from s join f on f.id = s.firm_id
    group by f.sira, to_char(s.due_date, 'YYYY-MM'), s.taraf)
  select jsonb_build_object(
    'run_id', (select v.run_id from public.v_current_run v),
    'toplam', coalesce((select sum(s.kalan) from s), 0),
    'adet', (select count(*) from s),
    'firmalar', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'kod', f.code_norm, 'ad', f.name, 'sorumlu', f.sorumlu) order by f.sira)
      from f), '[]'::jsonb),
    'satirlar', coalesce((
      select jsonb_agg(jsonb_build_array(h.sira, h.ay, h.taraf, h.tutar, h.adet, h.en_eski) order by h.ay, h.sira, h.taraf)
      from h), '[]'::jsonb))
  into sonuc;

  return sonuc;
end $$;

comment on function public.rpc_gecikme_dokumu(date, text, text[], uuid, date, date) is
  'Gecikmiş borcun (vade < bugün, kalan > 0) vade ayı × firma × taraf dökümü; takvimdeki gecikmiş rakamlarıyla aynı taban.';

-- ---------------------------------------------------------------------------
-- 3) Taksit kalemleri: bir firmanın bir vade aralığındaki taksitleri
--    kalemler : vade, fiş no, taksit sırasına göre; en çok p_sinir satır (1–2000)
--    toplam   : süzgece uyan TÜM satırlar üzerinden (sınırdan bağımsız)
--    kesildi  : süzgece uyan satır sayısı sınırı aşıyorsa true
--    firma    : görünmüyorsa (yok ya da yetki dışı) null; kalemler de boş gelir
-- ---------------------------------------------------------------------------
create or replace function public.rpc_taksit_kalemleri(
  p_bugun date,
  p_firm_id uuid,
  p_vade_bas date default null,
  p_vade_son date default null,
  p_side text default null,
  p_kategoriler text[] default null,
  p_yalniz_gecikmis boolean default false,
  p_sinir integer default 500)
returns jsonb
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  sonuc jsonb;
  v_sinir integer := least(greatest(coalesce(p_sinir, 500), 1), 2000);
begin
  if p_bugun is null or p_firm_id is null then
    raise exception 'rpc_taksit_kalemleri: bugün ve firma zorunludur' using errcode = '22023';
  end if;
  if p_side is not null and p_side not in ('PESIN', 'VADELI') then
    raise exception 'rpc_taksit_kalemleri: geçersiz taraf %', p_side using errcode = '22023';
  end if;

  with s as (
    select t.invoice_id, t.seq, t.side as taraf, t.due_date,
           t.amount_eur_cents as borc,
           t.remaining_eur_cents as kalan,
           t.amount_eur_cents - t.remaining_eur_cents as odeme,
           t.no_date_flag as tarihsiz,
           coalesce(i.sale_type_override, i.sale_type_auto) as kategori,
           i.fis_no, i.invoice_date
    from public.installments t
    join public.invoices i on i.id = t.invoice_id
    where t.firm_id = p_firm_id
      and t.remaining_eur_cents is not null
      and (p_side is null or t.side = p_side)
      and (p_vade_bas is null or t.due_date >= p_vade_bas)
      and (p_vade_son is null or t.due_date <= p_vade_son)
      and (not coalesce(p_yalniz_gecikmis, false) or (t.due_date < p_bugun and t.remaining_eur_cents > 0))
      and (p_kategoriler is null or cardinality(p_kategoriler) = 0
           or coalesce(i.sale_type_override, i.sale_type_auto) = any (p_kategoriler))),
  sirali as (
    select s.*, row_number() over (order by s.due_date, s.fis_no, s.seq, s.invoice_id) as no
    from s)
  select jsonb_build_object(
    'run_id', (select v.run_id from public.v_current_run v),
    'firma', (select jsonb_build_object('id', fr.id, 'kod', fr.code_norm, 'ad', fr.name)
              from public.firms fr where fr.id = p_firm_id),
    'toplam', (select jsonb_build_object(
        'adet', count(*),
        'borc', coalesce(sum(s.borc), 0),
        'odeme', coalesce(sum(s.odeme), 0),
        'kalan', coalesce(sum(s.kalan), 0),
        'gecikmis', coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.kalan > 0), 0))
      from s),
    'sinir', v_sinir,
    'kesildi', (select count(*) > v_sinir from s),
    'kalemler', coalesce((
      select jsonb_agg(jsonb_build_object(
        'invoice_id', x.invoice_id, 'seq', x.seq, 'fis_no', x.fis_no, 'irsaliye_tarihi', x.invoice_date,
        'vade', x.due_date, 'taraf', x.taraf, 'kategori', x.kategori,
        'borc', x.borc, 'odeme', x.odeme, 'kalan', x.kalan, 'tarihsiz', x.tarihsiz) order by x.no)
      from sirali x where x.no <= v_sinir), '[]'::jsonb))
  into sonuc;

  return sonuc;
end $$;

comment on function public.rpc_taksit_kalemleri(date, uuid, date, date, text, text[], boolean, integer) is
  'Bir firmanın bir vade aralığındaki taksit kalemleri (fiş no, vade, kategori, borç, ödenen, kalan); toplamlar satır sınırından bağımsız.';

-- ---------------------------------------------------------------------------
-- 4) Pano özeti: vade pencereleri iki taraf birlikte (yeni anahtar vade_tum)
--    Gövde 0008_duzeltmeler.sql'deki tanımın AYNISIDIR; yalnız sona vade_tum
--    eklenmiştir. Nitelikler de aynıdır (SQL, STABLE, SECURITY INVOKER,
--    search_path) — "create or replace" yazılmayan niteliği varsayılana döndürür.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_pano_ozeti(p_bugun date)
returns jsonb
language sql stable
set search_path = public, pg_temp
as $$
  with r as (select (select v.run_id from public.v_current_run v) as run_id)
  select jsonb_build_object(
    'run_id', r.run_id,
    'kosu', (select jsonb_build_object(
               'started_at', k.started_at, 'finished_at', k.finished_at,
               'triggered_by', k.triggered_by, 'trigger_kind', k.trigger_kind, 'stats', k.stats)
             from public.recon_runs k where k.id = r.run_id),
    'bakiye', (select jsonb_build_object(
                 'pesin_acik', coalesce(sum(b.pesin_open_eur_cents), 0),
                 'vadeli_acik', coalesce(sum(b.vadeli_open_eur_cents), 0),
                 'alacak', coalesce(sum(b.credit_eur_cents), 0),
                 'toplam_borc', coalesce(sum(b.total_debt_eur_cents), 0),
                 'toplam_odenen', coalesce(sum(b.total_paid_eur_cents), 0),
                 'borclu_firma', count(*) filter (where b.pesin_open_eur_cents + b.vadeli_open_eur_cents > 0))
               from public.firm_balances b where b.run_id = r.run_id),
    'vade', (select jsonb_build_object(
               'gecikmis', coalesce(sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun), 0),
               -- 0008: bugün dahil 7 / 30 gün (takvimle aynı tanım; eskiden 8 / 31 gündü)
               'gun7', coalesce(sum(t.remaining_eur_cents) filter (where t.due_date between p_bugun and p_bugun + 6), 0),
               'gun30', coalesce(sum(t.remaining_eur_cents) filter (where t.due_date between p_bugun and p_bugun + 29), 0))
             from public.installments t
             where t.side = 'VADELI' and t.remaining_eur_cents > 0),
    'inceleme', (select jsonb_build_object('adet', count(*), 'tutar', coalesce(sum(v.amount_eur_cents), 0))
                 from public.v_invoices_effective v
                 where v.needs_review and not v.is_31_12 and not v.is_cancelled
                   and not coalesce(v.excluded_override, v.is_excluded_firm)),
    -- 0007: kategori başına açık borç ve gecikmiş (bugüne göre)
    'kategoriler', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kod', k.kod, 'ad', k.ad, 'kisa_ad', k.kisa_ad, 'renk', k.renk, 'taraf', k.taraf,
        'sira', k.sira, 'aktif', k.aktif, 'panoda_kart', k.panoda_kart,
        'acik', coalesce(a.acik, 0), 'gecikmis', coalesce(a.gecikmis, 0), 'firma', coalesce(a.firma, 0))
        order by k.sira, k.kod)
      from public.sale_categories k
      left join (
        select coalesce(i.sale_type_override, i.sale_type_auto) as kod,
               sum(t.remaining_eur_cents) as acik,
               coalesce(sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun), 0) as gecikmis,
               count(distinct t.firm_id) as firma
        from public.installments t
        join public.invoices i on i.id = t.invoice_id
        where t.remaining_eur_cents > 0
        group by 1) a on a.kod = k.kod
      where k.taraf is not null), '[]'::jsonb),
    -- 0012: vade pencereleri İKİ TARAF birlikte (Konsinye + Peşin) ve taraf kırılımı.
    --   Pencereler 'vade' ile aynıdır (bugün dahil 7 / 30 gün); satır kümesi de aynıdır,
    --   yalnız taraf süzgeci yoktur. Gecikmiş = vade < bugün VE kalan > 0.
    --   taraflar.VADELI = 'vade'; her rakam = taraflar.VADELI + taraflar.PESIN.
    --   İki taraf da HER ZAMAN yer alır (taksiti yoksa sıfırlarla).
    'vade_tum', (select jsonb_build_object(
               'gecikmis', coalesce(sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun), 0),
               'gun7', coalesce(sum(t.remaining_eur_cents) filter (where t.due_date between p_bugun and p_bugun + 6), 0),
               'gun30', coalesce(sum(t.remaining_eur_cents) filter (where t.due_date between p_bugun and p_bugun + 29), 0),
               'taraflar', jsonb_build_object(
                 'VADELI', jsonb_build_object(
                   'gecikmis', coalesce(sum(t.remaining_eur_cents) filter (where t.side = 'VADELI' and t.due_date < p_bugun), 0),
                   'gun7', coalesce(sum(t.remaining_eur_cents) filter (where t.side = 'VADELI' and t.due_date between p_bugun and p_bugun + 6), 0),
                   'gun30', coalesce(sum(t.remaining_eur_cents) filter (where t.side = 'VADELI' and t.due_date between p_bugun and p_bugun + 29), 0)),
                 'PESIN', jsonb_build_object(
                   'gecikmis', coalesce(sum(t.remaining_eur_cents) filter (where t.side = 'PESIN' and t.due_date < p_bugun), 0),
                   'gun7', coalesce(sum(t.remaining_eur_cents) filter (where t.side = 'PESIN' and t.due_date between p_bugun and p_bugun + 6), 0),
                   'gun30', coalesce(sum(t.remaining_eur_cents) filter (where t.side = 'PESIN' and t.due_date between p_bugun and p_bugun + 29), 0))))
             from public.installments t
             where t.remaining_eur_cents > 0))
  from r
$$;

-- ---------------------------------------------------------------------------
-- 5) Firma listesi: gecikmiş ve ilk vade iki taraf birlikte (yeni anahtarlar)
--    Gövde 0005_hiz_rls.sql'deki tanımın AYNISIDIR; yalnız "vt" ve üç yeni anahtar
--    eklenmiştir (gecikmis_tum, gecikmis_pesin, ilk_vade_tum). Nitelikler aynıdır.
--    gecikmis_tum − gecikmis_pesin = gecikmis (Konsinye tarafı).
-- ---------------------------------------------------------------------------
create or replace function public.rpc_firma_listesi(p_bugun date)
returns jsonb
language sql stable
set search_path = public, pg_temp
as $$
  with r as (select (select v.run_id from public.v_current_run v) as run_id),
  vd as (
    select t.firm_id,
      sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun) as gecikmis,
      min(t.due_date) as ilk_vade
    from public.installments t
    where t.side = 'VADELI' and t.remaining_eur_cents > 0
    group by t.firm_id),
  -- 0012: "vd" ile aynı küme, taraf süzgeci olmadan (Konsinye + Peşin).
  -- Gecikmiş = vade < bugün VE kalan > 0.
  vt as (
    select t.firm_id,
      sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun) as gecikmis_tum,
      sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun and t.side = 'PESIN') as gecikmis_pesin,
      min(t.due_date) as ilk_vade_tum
    from public.installments t
    where t.remaining_eur_cents > 0
    group by t.firm_id)
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id,
      'kod', f.code_norm,
      'ad', f.name,
      'sehir', f.city,
      'sorumlu', nullif(split_part(coalesce(f.pazarlamaci_email, ''), '@', 1), ''),
      'oto', f.is_auto_created,
      'pesin', coalesce(b.pesin_open_eur_cents, 0),
      'vadeli', coalesce(b.vadeli_open_eur_cents, 0),
      'alacak', coalesce(b.credit_eur_cents, 0),
      'gecikmis', coalesce(vd.gecikmis, 0),
      'ilk_vade', vd.ilk_vade,
      -- 0012: iki taraf birlikte gecikmiş, bunun Peşin kısmı ve taraf ayırmadan ilk açık vade
      'gecikmis_tum', coalesce(vt.gecikmis_tum, 0),
      'gecikmis_pesin', coalesce(vt.gecikmis_pesin, 0),
      'ilk_vade_tum', vt.ilk_vade_tum)
    order by f.code_norm), '[]'::jsonb)
  from public.firms f
  cross join r
  left join public.firm_balances b on b.run_id = r.run_id and b.firm_id = f.id
  left join vd on vd.firm_id = f.id
  left join vt on vt.firm_id = f.id
  where not exists (
    select 1 from public.excluded_firm_codes e
    where public.fold_tr(e.code_norm) = public.fold_tr(f.code_norm))
$$;

-- ---------------------------------------------------------------------------
-- 6) Hibeler — 0011'den beri yeni fonksiyonlar API rollerine KAPALI doğar.
--    Yeniden kurulan fonksiyonların hibeleri "create or replace" ile korunur;
--    aynı hibeler önceki göçlerdeki gibi (0005 / 0007 / 0008) yeniden yazılır.
-- ---------------------------------------------------------------------------
revoke all on function public.rpc_takvim(text, date, date, date, text[]) from public, anon;
revoke all on function public.rpc_gecikme_dokumu(date, text, text[], uuid, date, date) from public, anon;
revoke all on function public.rpc_taksit_kalemleri(date, uuid, date, date, text, text[], boolean, integer) from public, anon;
revoke all on function public.rpc_pano_ozeti(date) from public, anon;
revoke all on function public.rpc_firma_listesi(date) from public, anon;

grant execute on function public.rpc_takvim(text, date, date, date, text[]) to authenticated, service_role;
grant execute on function public.rpc_gecikme_dokumu(date, text, text[], uuid, date, date) to authenticated, service_role;
grant execute on function public.rpc_taksit_kalemleri(date, uuid, date, date, text, text[], boolean, integer) to authenticated, service_role;
grant execute on function public.rpc_pano_ozeti(date) to authenticated, service_role;
grant execute on function public.rpc_firma_listesi(date) to authenticated, service_role;

notify pgrst, 'reload schema';
