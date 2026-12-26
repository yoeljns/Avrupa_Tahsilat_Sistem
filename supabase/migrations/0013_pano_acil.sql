-- ============================================================================
-- 0013_pano_acil.sql — PANO: "Acil takip" verisi ve Borçlar'da karşılığı
--
--   * rpc_pano_ozeti: iki yeni anahtar
--       acil        : { ayar, gorunen_firma, firmalar[] } — gecikmişi ya da bugün dahil
--                     7 günde vadesi olan her firma için ham tutarlar: gecikmis (taraf
--                     kırılımıyla), gecikme_yuku, en_eski, gun7, toplam_kalan, son_odeme
--       sorumlusuz  : { firma, borclu } — sorumlusu olmayan firma sayısı ve bunlardan
--                     açık borcu olanlar; yalnız yönetim rollerine (diğerlerine null)
--   * rpc_takvim: firma satırında gecikme_yuku, yakin_7, son_odeme; üstte acil_ayar.
--     Pano'daki "Tümünü Borçlar'da gör" aynı sırayı ve süzgeci Borçlar'da kurabilsin diye.
--
--   TANIMLAR (iki fonksiyonda aynıdır)
--     gecikmis      : Σ kalan — vade < bugün VE kalan > 0 (gecikme dökümünün koşulu)
--     gecikme_yuku  : Σ kalan × (bugün − vade), aynı koşul; birimi kuruş × gün
--     gun7, yakin_7 : Σ kalan — vade bugün … bugün + 6 gün
--     son_odeme     : firmanın borcuna İŞLENMİŞ son ödemenin günü, güncel hesabın
--                     tahsislerinden (PDF rapordaki "Son tahsilat" da böyle seçer, 0010). ALC,
--                     tamamlanmamış, EUR'suz, eşleşmemiş KDV, hiçbir borcu azaltmamış ve
--                     tarihi okunamamış ödeme sayılmaz. Firma düzeyidir: rpc_takvim'de taraf,
--                     kategori ve ay süzgecinden etkilenmez.
--                     Gün, kaydın UTC günüdür: içe aktarma dosyadaki tarih ve saati olduğu
--                     gibi UTC etiketiyle yazar (excelSerialToTimestamp). Türkiye saatine
--                     çevirmek, saati 21:00 ve sonrası olan ödemeyi ertesi güne kaydırırdı.
--     Süzgeçsiz rpc_takvim satırı ile acil.firmalar satırı aynı rakamları verir.
--
--   HANGİ firmanın "acil" olduğuna burada karar verilmez: ölçütler, alt sınır, ilk N, sıra
--   ve rozetler saf bir modüldedir (src/lib/pano/acilTakip.ts). Eşikler app_settings'teki
--   isteğe bağlı 'pano_acil' kaydından okunur; bu göç o kaydı AÇMAZ (yoksa varsayılanlar
--   geçerlidir) ve değerini denetlemez, yalnız taşır.
--
--   SECURITY INVOKER (varsayılan): firms / installments / invoices / allocations / payments
--   üzerindeki RLS çağıranın kimliğiyle uygulanır — pazarlamacı yalnız kendi firmalarını alır.
--
-- GERİ UYUM: imzalar aynıdır; hiçbir eski anahtarın anlamı ya da değeri değişmez, yalnız YENİ
-- anahtar eklenir. İki gövde de 0012_borclar.sql'deki tanımın AYNISIDIR; eklenen yerler "0013"
-- ile işaretlidir. rpc_rapor_verisi (0010) Pano özetini içine aldığı için yeni anahtarlar
-- raporun "pano" bölümünde de görünür. Yeni fonksiyon, tablo, kolon ya da hibe yoktur.
--
-- UYARI — GÖÇLER SIRAYLA ÇALIŞIR: "create or replace function" gövdeyi o dosyadaki haliyle
-- YENİDEN yazar. Eski bir dosya tek başına yeniden çalıştırılırsa ondan sonraki BÜTÜN dosyalar
-- sırayla, SON dosyaya kadar yeniden çalıştırılmalıdır; yalnız bu dosya yetmez (0005, 0006, 0007,
-- 0008 ve 0012 "Acil takip"in anahtarlarını da siler).
--
-- GERİ ALMA (gerekirse, elle): 0012_borclar.sql içindeki rpc_takvim ve rpc_pano_ozeti
-- "create or replace function ... $$;" deyimlerini yeniden çalıştırın, ardından
--   notify pgrst, 'reload schema';
-- Hibeler ve açıklamalar korunur. Yeni uygulama sürümü bu anahtarlar olmadan da açılır
-- ("Acil takip" yerine yönetime kısa bir not gösterir).
--
-- SIRA: bu göç, onu kullanan uygulama sürümünden ÖNCE uygulanır.
-- 0012_borclar.sql'den SONRA çalıştırın. İdempotenttir.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Pano özeti: "acil" ve "sorumlusuz"
-- ---------------------------------------------------------------------------
create or replace function public.rpc_pano_ozeti(p_bugun date)
returns jsonb
language sql stable
set search_path = public, pg_temp
as $$
  with r as (select (select v.run_id from public.v_current_run v) as run_id),
  -- 0013: firma başına ham tutarlar. Satır kümesi rpc_takvim'in süzgeçsiz kümesidir; her koşul oradaki
  -- (ve gecikme dökümündeki) ile harfiyen aynıdır: gecikmiş = vade < bugün VE kalan > 0.
  ac as (
    select t.firm_id,
      coalesce(sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun and t.remaining_eur_cents > 0), 0) as gecikmis,
      coalesce(sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun and t.remaining_eur_cents > 0 and t.side = 'VADELI'), 0) as gecikmis_vadeli,
      coalesce(sum(t.remaining_eur_cents) filter (where t.due_date < p_bugun and t.remaining_eur_cents > 0 and t.side = 'PESIN'), 0) as gecikmis_pesin,
      coalesce(sum(t.remaining_eur_cents * (p_bugun - t.due_date)) filter (where t.due_date < p_bugun and t.remaining_eur_cents > 0), 0) as gecikme_yuku,
      min(t.due_date) filter (where t.due_date < p_bugun and t.remaining_eur_cents > 0) as en_eski,
      coalesce(sum(t.remaining_eur_cents) filter (where t.due_date between p_bugun and p_bugun + 6), 0) as gun7,
      sum(t.remaining_eur_cents) as toplam_kalan
    from public.installments t
    join public.invoices i on i.id = t.invoice_id
    where t.remaining_eur_cents is not null
    group by t.firm_id),
  -- 0013: firmanın borcuna işlenmiş son ödemenin günü (neden UTC: dosya başındaki "son_odeme")
  so as (
    select a.firm_id, max((p.islem_tarihi at time zone 'UTC')::date) as son_odeme
    from public.allocations a
    join public.payments p on p.id = a.payment_id
    where a.run_id = (select v.run_id from public.v_current_run v)
    group by a.firm_id)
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
             where t.remaining_eur_cents > 0),
    -- 0013: "Acil takip" — gecikmişi ya da bugün dahil 7 günde vadesi olan firmalar, ham tutarlarıyla.
    --   Eşik, ilk N, sıra ve rozet UYGULAMADADIR (src/lib/pano/acilTakip.ts); ayar olduğu gibi taşınır.
    --   gorunen_firma: çağıranın gördüğü firma sayısı (pazarlamacıya hiç firma atanmamışsa 0).
    'acil', jsonb_build_object(
      'ayar', (select a.value from public.app_settings a where a.key = 'pano_acil'),
      'gorunen_firma', (select count(*) from public.firms),
      'firmalar', coalesce((
        select jsonb_agg(jsonb_build_object(
          'firm_id', ac.firm_id, 'kod', f.code_norm, 'ad', f.name,
          'sorumlu', nullif(upper(split_part(coalesce(f.pazarlamaci_email, ''), '@', 1)), ''),
          'gecikmis', ac.gecikmis, 'gecikmis_vadeli', ac.gecikmis_vadeli, 'gecikmis_pesin', ac.gecikmis_pesin,
          'gecikme_yuku', ac.gecikme_yuku, 'en_eski', ac.en_eski, 'gun7', ac.gun7,
          'toplam_kalan', ac.toplam_kalan, 'son_odeme', so.son_odeme)
          order by f.code_norm)
        from ac
        join public.firms f on f.id = ac.firm_id
        left join so on so.firm_id = ac.firm_id
        where ac.gecikmis > 0 or ac.gun7 > 0), '[]'::jsonb)),
    -- 0013: sorumlusu olmayan firmalar (rpc_yonetim_ozeti.firmalar.sorumlusuz ile aynı koşul) ve
    --   bunlardan açık borcu olanlar. Yalnız yönetim rollerine; diğerlerine null.
    'sorumlusuz', case when public.is_staff() then (
      select jsonb_build_object(
        'firma', count(*),
        'borclu', count(*) filter (where exists (
          select 1 from public.installments t where t.firm_id = f.id and t.remaining_eur_cents > 0)))
      from public.firms f
      where coalesce(btrim(f.pazarlamaci_email), '') = '') end)
  from r
$$;

-- ---------------------------------------------------------------------------
-- 2) Takvim: firma satırında gecikme yükü, 7 günlük vade ve son ödeme; üstte ayar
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
      coalesce(bool_or(s.tarihsiz and s.kalan > 0), false) as tarihsiz,
      -- 0013: gecikme yükü = Σ kalan × gecikme günü (koşul "gecikmis" ile harfiyen aynı) ve
      -- bugün dahil 7 günde vadesi gelen (koşul ozet.yakin_7 ile aynı)
      coalesce(sum(s.kalan * (p_bugun - s.due_date)) filter (where s.due_date < p_bugun and s.kalan > 0), 0) as gecikme_yuku,
      coalesce(sum(s.kalan) filter (where s.due_date between p_bugun and p_bugun + 6), 0) as yakin_7
    from s group by s.firm_id),
  -- 0013: firmanın borcuna işlenmiş son ödemenin günü (neden UTC: dosya başındaki "son_odeme").
  -- FİRMA düzeyidir: taraf, kategori ve ay süzgecinden bağımsızdır.
  so as (
    select a.firm_id, max((p.islem_tarihi at time zone 'UTC')::date) as son_odeme
    from public.allocations a
    join public.payments p on p.id = a.payment_id
    where a.run_id = (select v.run_id from public.v_current_run v)
    group by a.firm_id),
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
        'tarihsiz', fa.tarihsiz, 'gunler', coalesce(gj.gunler, '{}'::jsonb),
        -- 0013
        'gecikme_yuku', fa.gecikme_yuku, 'yakin_7', fa.yakin_7, 'son_odeme', so.son_odeme)
        order by f.code_norm)
      from fa
      join public.firms f on f.id = fa.firm_id
      left join gj on gj.firm_id = fa.firm_id
      left join so on so.firm_id = fa.firm_id
      where fa.toplam_kalan > 0 or gj.firm_id is not null), '[]'::jsonb),
    -- 0007: kategori etiketleri ve görünüm ayarları
    'kategori_meta', public.kategori_meta(),
    -- 0013: "Acil takip" ayarı — kayıt olduğu gibi (yoksa null); okuyan: src/lib/pano/acilTakip.ts
    'acil_ayar', (select a.value from public.app_settings a where a.key = 'pano_acil'))
  into sonuc;

  return sonuc;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Hibeler — "create or replace" ile korunur; önceki göçlerdeki gibi yeniden yazılır
-- ---------------------------------------------------------------------------
revoke all on function public.rpc_takvim(text, date, date, date, text[]) from public, anon;
revoke all on function public.rpc_pano_ozeti(date) from public, anon;

grant execute on function public.rpc_takvim(text, date, date, date, text[]) to authenticated, service_role;
grant execute on function public.rpc_pano_ozeti(date) to authenticated, service_role;

notify pgrst, 'reload schema';
