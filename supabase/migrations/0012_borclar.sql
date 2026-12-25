-- ============================================================================
-- 0012_borclar.sql — BORÇLAR: tek tablo (iki taraf birlikte) ve gecikme dökümü
--
--   * rpc_takvim: p_side NULL verilirse Konsinye ve Peşin tarafı BİRLİKTE döner
--     (hücre = firmanın o gündeki bütün borçları). Taraf verilen çağrı eskisi
--     gibidir. Yeni bilgiler yalnız YENİ anahtarlarla gelir:
--       ozet.taraflar        : süzgeçli görünümün taraf kırılımı (kalan, gecikmiş,
--                              yaşlandırma dilimleri)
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
--
--   Gecikmiş tanımı her yerde tektir: vade < bugün VE kalan > 0. "Bugün" çağıran
--   tarafından verilir (Türkiye günü).
--
--   Üç fonksiyon da rpc_takvim ile AYNI satır kümesinden okur: kalanı hesaplanmış
--   taksitler (installments.remaining_eur_cents is not null) + irsaliyenin etkin
--   kategorisi. v_installments_scope ile aynı kümedir; görünüm yerine tablolar
--   okunur ki rakamlar rpc_takvim ile birebir tutsun (ve 0005'teki gibi hızlı olsun).
--
--   SECURITY INVOKER (varsayılan): installments / invoices / firms üzerindeki RLS
--   çağıranın kimliğiyle uygulanır — pazarlamacı yalnız kendi firmalarını alır.
--
-- GERİ UYUM: rpc_takvim'in imzası aynıdır; taraf gönderen önceki sürüm aynı
-- anahtarları aynı değerlerle alır (yalnız fazladan anahtar görür). Diğer ikisi
-- YENİ fonksiyondur. Tablo, kolon ya da veri değişmez.
--
-- GERİ ALMA (gerekirse, elle): 0008_duzeltmeler.sql içindeki rpc_takvim tanımını
-- yeniden çalıştırın; sonra
--   drop function if exists public.rpc_gecikme_dokumu(date, text, text[], uuid, date, date);
--   drop function if exists public.rpc_taksit_kalemleri(date, uuid, date, date, text, text[], boolean, integer);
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
  fa as (
    select s.firm_id,
      sum(s.borc) as toplam_borc, sum(s.odeme) as toplam_odeme, sum(s.kalan) as toplam_kalan,
      coalesce(sum(s.kalan) filter (where s.due_date < p_ay_bas), 0) as once_kalan,
      coalesce(sum(s.kalan) filter (where s.due_date > p_ay_son), 0) as sonra_kalan,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun), 0) as gecikmis,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.due_date < p_ay_bas), 0) as once_gecikmis,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.due_date > p_ay_son), 0) as sonra_gecikmis,
      coalesce(sum(s.kalan) filter (where s.taraf = 'VADELI'), 0) as kalan_vadeli,
      coalesce(sum(s.kalan) filter (where s.taraf = 'PESIN'), 0) as kalan_pesin,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.taraf = 'VADELI'), 0) as gecikmis_vadeli,
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun and s.taraf = 'PESIN'), 0) as gecikmis_pesin,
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
      coalesce(sum(s.kalan) filter (where s.due_date < p_bugun), 0) as gecikmis,
      coalesce(sum(s.kalan) filter (where s.due_date between p_bugun and p_bugun + 6), 0) as yakin_7,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and s.due_date >= p_bugun), 0) as yas_gelmemis,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 1 and 30), 0) as yas_1_30,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 31 and 60), 0) as yas_31_60,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date between 61 and 90), 0) as yas_61_90,
      coalesce(sum(s.kalan) filter (where s.kalan > 0 and p_bugun - s.due_date > 90), 0) as yas_90p,
      count(distinct s.firm_id) filter (where s.kalan > 0) as firma
    from s group by s.taraf)
  select jsonb_build_object(
    'run_id', (select v.run_id from public.v_current_run v),
    'ozet', (select jsonb_build_object(
        'toplam_borc', coalesce(sum(s.borc), 0),
        'toplam_odenen', coalesce(sum(s.odeme), 0),
        'toplam_kalan', coalesce(sum(s.kalan), 0),
        'gecikmis', coalesce(sum(s.kalan) filter (where s.due_date < p_bugun), 0),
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
        'gecikmis', coalesce(sum(s.kalan) filter (where s.due_date < p_bugun), 0))
      from s where s.due_date between p_ay_bas and p_ay_son),
    'aylar', coalesce((
      select jsonb_agg(jsonb_build_object('ay', m.ay, 'borc', m.borc, 'kalan', m.kalan) order by m.ay)
      from (select to_char(s.due_date, 'YYYY-MM') as ay, sum(s.borc) as borc, sum(s.kalan) as kalan
            from s group by 1) m), '[]'::jsonb),
    'kategoriler', coalesce((
      select jsonb_agg(jsonb_build_object('kod', k.kategori, 'borc', k.borc, 'kalan', k.kalan,
                                          'gecikmis', k.gecikmis, 'firma', k.firma) order by k.kategori)
      from (select t1.kategori, sum(t1.borc) as borc, sum(t1.kalan) as kalan,
                   coalesce(sum(t1.kalan) filter (where t1.due_date < p_bugun), 0) as gecikmis,
                   count(distinct t1.firm_id) as firma
            from t1 group by t1.kategori) k), '[]'::jsonb),
    -- 0012: taraftan ve süzgeçten bağımsız (Tümü · Konsinye tarafı · Peşin tarafı · kategoriler)
    'kategoriler_tum', coalesce((
      select jsonb_agg(jsonb_build_object('kod', k.kategori, 'taraf', k.taraf, 'borc', k.borc, 'kalan', k.kalan,
                                          'gecikmis', k.gecikmis, 'firma', k.firma) order by k.kategori, k.taraf)
      from (select t0.kategori, t0.taraf, sum(t0.borc) as borc, sum(t0.kalan) as kalan,
                   coalesce(sum(t0.kalan) filter (where t0.due_date < p_bugun), 0) as gecikmis,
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
    where t.remaining_eur_cents > 0
      and t.due_date < p_bugun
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
      and (not coalesce(p_yalniz_gecikmis, false) or (t.remaining_eur_cents > 0 and t.due_date < p_bugun))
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
        'gecikmis', coalesce(sum(s.kalan) filter (where s.due_date < p_bugun), 0))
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
-- 4) Hibeler — 0011'den beri yeni fonksiyonlar API rollerine KAPALI doğar
-- ---------------------------------------------------------------------------
revoke all on function public.rpc_takvim(text, date, date, date, text[]) from public, anon;
revoke all on function public.rpc_gecikme_dokumu(date, text, text[], uuid, date, date) from public, anon;
revoke all on function public.rpc_taksit_kalemleri(date, uuid, date, date, text, text[], boolean, integer) from public, anon;

grant execute on function public.rpc_takvim(text, date, date, date, text[]) to authenticated, service_role;
grant execute on function public.rpc_gecikme_dokumu(date, text, text[], uuid, date, date) to authenticated, service_role;
grant execute on function public.rpc_taksit_kalemleri(date, uuid, date, date, text, text[], boolean, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
