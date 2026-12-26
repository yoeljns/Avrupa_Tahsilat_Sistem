-- ============================================================================
-- 0015_yedek_uyari.sql — GÜNLÜK YEDEK VE İRSALİYE YÜKLEME UYARISI
--
-- Günde birkaç dilim (varsayılan 12:00 ve 18:30, Türkiye saati). Her dilimde sistem yedek alır;
-- uyarıyı alan rollerin ekranında irsaliye dosyası yüklenene kadar bir pencere açılır.
--
-- Tablolar
--   * gunluk_ayar      : tek satır; dilimler, günler, bekleme süresi, ses, roller, yedek alıcıları.
--                        Alıcı adresleri içerir → yalnız YÖNETİCİ okur. (app_settings her etkin
--                        hesaba açıktır; adresler bu yüzden orada durmaz.)
--   * yedekler         : her yedeğin durumu (dilim başına TEK satır; elle alınanlarda dilim NULL).
--                        Alıcı adresi yazmaz, yalnız sayısı. Hata nedenini taşır → yalnız YÖNETİCİ okur.
--   * uyari_yanitlari  : pencerede kim, ne zaman, hangi düğmeye bastı (bekleme süresi bundan hesaplanır).
--   * storage.buckets  : "yedekler" kovası (özel). storage şeması olmayan yerel veritabanında atlanır.
--
-- Fonksiyonlar
--   * rpc_gunluk_isler(p_gun)     : yönetim rolleri okur (Pano kartı ve uyarı penceresi). Adres dönmez.
--   * rpc_yedek_yonetimi()        : yalnız yönetici okur (Yönetim → "Yedek ve hatırlatmalar" ekranı).
--   * rpc_yedek_alamayanlar(adresler) : yalnız servis; kapalı hesapların ve pazarlamacıların adresleri.
--   * rpc_gunluk_ayar_yaz(…)      : yalnız servis; ayar + denetim kaydı TEK işlemde.
--   * rpc_yedek_alicisi_cikar(…)  : yalnız servis; hesabı kapatılan / rolü düşen kişiyi alıcılardan çıkarır.
--   * rpc_yedek_al(…)             : yalnız servis; yedeği atomik alır (aynı dilimi ya da elle yedeği iki çağrı alamaz).
--   * rpc_yedek_verisi(tablolar)  : yalnız servis; istenen tabloların tek anlık görüntüsü.
--
-- GERİ UYUM: var olan hiçbir tablo, kolon ya da fonksiyon değişmez; önceki uygulama sürümü bu göçten
-- sonra da çalışır. Var olan bir tabloya tek dokunuş: audit_log'a ek bir politika ("audit_log_alicilar";
-- yedek alıcılarının değişiklik kaydını yalnız yönetici okur). Öteki kayıtları görenler değişmez.
--
-- GERİ ALMA (gerekirse, elle; ayarlar ve yedek geçmişi silinir, kovadaki dosyalar kalır. Politika en
-- sona yazıldı: kaldırılınca eski alıcı adresleri denetim kaydında Tahsilat Yöneticisine de görünür):
--   drop function if exists public.rpc_gunluk_isler(date);
--   drop function if exists public.rpc_yedek_yonetimi();
--   drop function if exists public.rpc_gunluk_ayar_yaz(jsonb, timestamptz, uuid, text);
--   drop function if exists public.rpc_yedek_alicisi_cikar(text, uuid, text, text);
--   drop function if exists public.rpc_yedek_alamayanlar(text[]);
--   drop function if exists public.rpc_yedek_al(date, text, int, int, text);
--   drop function if exists public.rpc_yedek_verisi(text[]);
--   drop table if exists public.uyari_yanitlari, public.yedekler, public.gunluk_ayar;
--   drop policy if exists audit_log_alicilar on public.audit_log;
--   notify pgrst, 'reload schema';
--
-- SIRA: bu göç, onu kullanan uygulama sürümünden ÖNCE uygulanır.
-- 0011_guvenlik.sql'den SONRA çalıştırın (0012–0014'ten bağımsızdır). İdempotenttir.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Ayarlar (tek satır)
--    dilimler: [{"saat": "12:00", "baslangic": "<an>"}, …] — "baslangic": bu saatin ayara eklendiği
--    an. Dilim yalnız ondan SONRA geçtiyse sayılır: saat 17:00'de eklenen "09:00" aynı gün geriye
--    dönük yedek ve uyarı istemez.
--    gun_baslangic: {"6": "<an>"} — sonradan açılan haftanın günleri için aynı kural: pazar günü açılan
--    cumartesi, dünün yedeğini istemez. Baştan beri açık olan gün burada yoktur.
-- ---------------------------------------------------------------------------
create table if not exists public.gunluk_ayar (
  id boolean primary key default true check (id),
  dilimler jsonb not null check (jsonb_typeof(dilimler) = 'array' and jsonb_array_length(dilimler) between 1 and 4),
  gunler int[] not null default '{1,2,3,4,5,6,7}'  -- 1 = Pazartesi … 7 = Pazar
    check (gunler <@ array[1, 2, 3, 4, 5, 6, 7] and cardinality(gunler) between 1 and 7),
  gun_baslangic jsonb not null default '{}' check (jsonb_typeof(gun_baslangic) = 'object'),
  bekleme_dk int not null default 15 check (bekleme_dk between 1 and 240),
  ses boolean not null default true,
  -- Pazarlamacı içe aktarım yapamaz: uyarı ona hiçbir ayarla açılamaz
  uyari_rolleri text[] not null default '{tahsilat_yoneticisi}'
    check (uyari_rolleri <@ array['yonetici', 'tahsilat_yoneticisi']),
  hatirlatma_eposta boolean not null default false,
  alicilar text[] not null default '{}' check (cardinality(alicilar) <= 20),
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.gunluk_ayar enable row level security;

insert into public.gunluk_ayar (id, dilimler)
values (true, jsonb_build_array(jsonb_build_object('saat', '12:00', 'baslangic', now()),
                                jsonb_build_object('saat', '18:30', 'baslangic', now())))
on conflict (id) do nothing;

comment on table public.gunluk_ayar is
  'Günlük yedek ve irsaliye uyarısı ayarları (tek satır). Yedek alıcılarının adresleri buradadır: yalnız yönetici okur.';

drop policy if exists gunluk_ayar_select on public.gunluk_ayar;
create policy gunluk_ayar_select on public.gunluk_ayar for select
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 2) Yedekler
-- ---------------------------------------------------------------------------
create table if not exists public.yedekler (
  id uuid primary key default gen_random_uuid(),
  gun date not null,                                   -- Türkiye günü
  dilim text check (dilim is null or dilim ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  durum text not null default 'calisiyor' check (durum in ('calisiyor', 'gonderildi', 'saklandi', 'hata')),
  deneme int not null default 1,
  basladi timestamptz not null default now(),
  bitti timestamptz,
  dosyalar jsonb not null default '[]'::jsonb,         -- [{ad, yol, boyut}] (sunucudaki kopya)
  dosyalar_silindi timestamptz,                        -- saklama süresi dolunca
  ozet jsonb,                                          -- kayıt sayıları, son tarihler, toplam kalan
  alici_sayisi int not null default 0,
  eposta_kimligi text,                                 -- gönderim hizmetinin verdiği kimlik (gönderildiyse)
  hatirlatma timestamptz,                              -- bu dilimin hatırlatma e-postası gönderildi
  hatirlatma_hatasi text,                              -- gönderilemediyse son denemenin nedeni
  hata text,
  baslatan text not null default 'sistem',
  created_at timestamptz not null default now()
);
create unique index if not exists yedekler_dilim_tek on public.yedekler (gun, dilim) where dilim is not null;
-- Aynı anda en çok bir elle yedek sürer
create unique index if not exists yedekler_elle_tek on public.yedekler ((dilim is null)) where dilim is null and durum = 'calisiyor';
create index if not exists yedekler_created_idx on public.yedekler (created_at desc);
alter table public.yedekler enable row level security;

comment on table public.yedekler is
  'Alınan yedekler: dilim başına tek satır (elle alınanlarda dilim NULL). Alıcı adresi yazılmaz, yalnız sayısı. Yalnız yönetici okur.';

drop policy if exists yedekler_select on public.yedekler;
create policy yedekler_select on public.yedekler for select
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 3) Uyarı penceresindeki yanıtlar
-- ---------------------------------------------------------------------------
create table if not exists public.uyari_yanitlari (
  id bigint generated always as identity primary key,
  dilim_zamani timestamptz not null,
  kullanici uuid not null,
  eposta text not null,
  secim text not null check (secim in ('simdi_yukle', 'yapiliyor')),
  at timestamptz not null default now()
);
create index if not exists uyari_yanitlari_kullanici_idx on public.uyari_yanitlari (kullanici, at desc);
create index if not exists uyari_yanitlari_at_idx on public.uyari_yanitlari (at desc);
alter table public.uyari_yanitlari enable row level security;

comment on table public.uyari_yanitlari is
  'İrsaliye uyarısı penceresinde basılan düğmeler (kim, ne zaman). Bekleme süresi kullanıcının son yanıtından sayılır.';

drop policy if exists uyari_yanitlari_select on public.uyari_yanitlari;
create policy uyari_yanitlari_select on public.uyari_yanitlari for select
  using ((select public.is_staff()));

-- ---------------------------------------------------------------------------
-- 4) Yedek dosyalarının saklandığı özel kova (Supabase Storage)
--    Politika EKLENMEZ: API rolleri kovaya hiç erişemez, yalnız servis rolü okur ve yazar.
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    begin
      insert into storage.buckets (id, name, public, file_size_limit)
      values ('yedekler', 'yedekler', false, 52428800)
      on conflict (id) do update set public = false;
    exception when insufficient_privilege then
      raise notice '"yedekler" kovası burada oluşturulamadı; uygulama ilk yedekte oluşturur.';
    end;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Denetim kaydında alıcı adresleri
--    Alıcı değişikliğinin eski ve yeni listesi kayda yazılır; adresleri ayarda yalnız yönetici
--    görüyorsa kaydında da yalnız o görür. KISITLAYICI politika: audit_log_select ile birlikte geçerlidir.
-- ---------------------------------------------------------------------------
drop policy if exists audit_log_alicilar on public.audit_log;
create policy audit_log_alicilar on public.audit_log as restrictive for select
  using (field is distinct from 'alicilar' or (select public.is_admin()));

-- ---------------------------------------------------------------------------
-- 6) Okuma: Pano "Günlük işler" kartı ve uyarı penceresi (tek kaynak)
--    SECURITY DEFINER: gunluk_ayar'ı yalnız yönetici okuyabilir; tahsilat yöneticisi de dilimleri
--    ve bekleme süresini bilmelidir. Alıcı adresi HİÇBİR role dönmez (yalnız sayısı); hata metni
--    yalnız yöneticiye döner. Yönetim rolü olmayana NULL.
--    Kural (hangi dilim bekliyor, pencere açılsın mı) burada değil: src/lib/gunluk/dilim.ts
-- ---------------------------------------------------------------------------
create or replace function public.rpc_gunluk_isler(p_gun date)
returns jsonb
language plpgsql stable
security definer
set search_path = public, pg_temp
as $$
declare
  -- En uzun dilim aralığı bir haftadır (yalnız bir gün seçiliyse)
  v_bas date := p_gun - 8;
begin
  if p_gun is null then
    raise exception 'rpc_gunluk_isler: gün zorunlu' using errcode = '22023';
  end if;
  if not public.is_staff() then
    return null;
  end if;
  return jsonb_build_object(
    'ayar', (
      select jsonb_build_object(
        'dilimler', a.dilimler, 'gunler', to_jsonb(a.gunler), 'gun_baslangic', a.gun_baslangic, 'bekleme_dk', a.bekleme_dk, 'ses', a.ses,
        'uyari_rolleri', to_jsonb(a.uyari_rolleri), 'hatirlatma_eposta', a.hatirlatma_eposta,
        'alici_sayisi', cardinality(a.alicilar))
      from public.gunluk_ayar a),
    'yedekler', coalesce((
      select jsonb_agg(jsonb_build_object(
        'gun', y.gun, 'dilim', y.dilim, 'durum', y.durum, 'deneme', y.deneme, 'basladi', y.basladi, 'bitti', y.bitti,
        'alici_sayisi', y.alici_sayisi, 'hata', case when public.is_admin() then y.hata end,
        'hatirlatma_hatasi', case when public.is_admin() then y.hatirlatma_hatasi end) order by y.gun desc, y.dilim desc)
      from public.yedekler y
      where y.dilim is not null and y.gun >= v_bas), '[]'::jsonb),
    'irsaliyeler', coalesce((
      select jsonb_agg(jsonb_build_object('at', b.committed_at, 'kim', b.uploaded_by) order by b.committed_at)
      from public.import_batches b
      where b.kind = 'irsaliye' and b.status = 'committed' and b.committed_at >= v_bas::timestamp at time zone 'UTC'), '[]'::jsonb),
    'son_irsaliye', (
      select jsonb_build_object('at', b.committed_at, 'kim', b.uploaded_by)
      from public.import_batches b
      where b.kind = 'irsaliye' and b.status = 'committed' and b.committed_at is not null
      order by b.committed_at desc limit 1),
    -- Kişi başına SON yanıt
    'yanitlar', coalesce((
      select jsonb_agg(jsonb_build_object('eposta', x.eposta, 'secim', x.secim, 'at', x.at, 'ben', x.kullanici = (select auth.uid())) order by x.at desc)
      from (select distinct on (u.kullanici) u.kullanici, u.eposta, u.secim, u.at
            from public.uyari_yanitlari u
            where u.at >= v_bas::timestamp at time zone 'UTC'
            order by u.kullanici, u.at desc) x), '[]'::jsonb));
end $$;

comment on function public.rpc_gunluk_isler(date) is
  'Günlük işler: ayar (adressiz), dilimlerin yedekleri, irsaliye yüklemeleri, uyarı yanıtları. Yalnız yönetim rolleri.';

-- Yönetim ekranı: ayarın tamamı (alıcı adresleriyle), son 61 günün yedekleri (elle alınanlar dahil;
-- dosyalar 60 gün saklanır, sonuncusu da listede görünsün) ve alıcı adresi denetimi için etkin
-- hesapların alan adları. Yönetici olmayana NULL.
create or replace function public.rpc_yedek_yonetimi()
returns jsonb
language sql stable
set search_path = public, pg_temp
as $$
  select case when public.is_admin() then jsonb_build_object(
    'ayar', (
      select to_jsonb(a.*) - 'id' - 'dilimler' - 'gun_baslangic'
             || jsonb_build_object('saatler', (select jsonb_agg(d ->> 'saat' order by d ->> 'saat') from jsonb_array_elements(a.dilimler) d))
      from public.gunluk_ayar a),
    'yedekler', coalesce((
      select jsonb_agg(to_jsonb(x.*) order by x.created_at desc)
      from (select y.id, y.gun, y.dilim, y.durum, y.deneme, y.basladi, y.bitti, y.alici_sayisi, y.hata, y.hatirlatma_hatasi, y.baslatan, y.created_at,
                   y.ozet ->> 'uyari' as uyari, y.dosyalar_silindi is not null as silindi,
                   coalesce((select jsonb_agg(jsonb_build_object('ad', f ->> 'ad', 'boyut', f -> 'boyut') order by sira)
                             from jsonb_array_elements(y.dosyalar) with ordinality u(f, sira)), '[]'::jsonb) as dosyalar
            from public.yedekler y where y.created_at >= now() - interval '61 days') x), '[]'::jsonb),
    'alan_adlari', coalesce((
      select jsonb_agg(distinct lower(split_part(p.email, '@', 2)))
      from public.profiles p where p.is_active and position('@' in p.email) > 0), '[]'::jsonb),
    -- Alıcı olarak seçilebilecek hesaplar. Yedek bütün firmaların verisini taşır: yalnız bütün
    -- firmaları zaten gören roller önerilir (pazarlamacı değil).
    'kisiler', coalesce((
      select jsonb_agg(jsonb_build_object('ad', coalesce(nullif(btrim(p.full_name), ''), p.email), 'eposta', lower(p.email), 'rol', p.role)
                       order by p.role desc, p.full_name nulls last, p.email)
      from public.profiles p
      where p.is_active and p.role in ('yonetici', 'tahsilat_yoneticisi') and position('@' in p.email) > 0), '[]'::jsonb)) end
$$;

comment on function public.rpc_yedek_yonetimi() is
  'Yedek ve hatırlatma ekranı: ayar (alıcılarıyla), son yedekler, alıcı seçilebilecek hesaplar, etkin hesapların alan adları. Yalnız yönetici.';

-- ---------------------------------------------------------------------------
-- 7) Kim yedek alamaz? Uygulamada hesabı olup da bütün firmaları göremeyenler: kapatılmış hesap ve
--    pazarlamacı. (Hesabı olmayan adres serbesttir: onu yönetici bilerek yazar.)
--    Kural burada TEK yerdedir; üç kapıda sorulur: ayar kaydedilirken, hesap kapatılırken ve her
--    e-postadan hemen önce (src/lib/yedek/calistir.ts).
-- ---------------------------------------------------------------------------
create or replace function public.rpc_yedek_alamayanlar(p_adresler text[])
returns text[]
language plpgsql stable
set search_path = public, pg_temp
as $$
begin
  perform public.yalniz_servis();
  return array(
    select a from unnest(p_adresler) a
    where exists (select 1 from public.profiles p where lower(p.email) = lower(a))
      and not exists (select 1 from public.profiles p
                      where lower(p.email) = lower(a) and p.is_active and p.role in ('yonetici', 'tahsilat_yoneticisi'))
    order by a);
end $$;

comment on function public.rpc_yedek_alamayanlar(text[]) is
  'Verilen adreslerden yedek alamayacak olanlar: kapalı hesaplar ve pazarlamacılar. Yalnız servis rolü.';

-- ---------------------------------------------------------------------------
-- 8) Ayarları yazma: değişen alan başına bir denetim kaydı, hepsi tek işlemde
--    p_ayar: { saatler: ["12:00", …], gunler: [1..7], bekleme_dk, ses, uyari_rolleri, hatirlatma_eposta, alicilar }
--            (eksik anahtar = değişmez)
--    p_beklenen: ekranın gördüğü updated_at; arada başkası değiştirdiyse hiçbir şey yazılmaz.
--    Yanıt: { ok: true, degisen: [alan] } | { ok: false, neden: 'degisti' }
--           | { ok: false, neden: 'alamayan_alici', adresler: [adres] }
-- ---------------------------------------------------------------------------
create or replace function public.rpc_gunluk_ayar_yaz(
  p_ayar jsonb,
  p_beklenen timestamptz,
  p_actor_id uuid,
  p_actor_email text
)
returns jsonb
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  e public.gunluk_ayar;                                -- eski
  y public.gunluk_ayar;                                -- yeni
  v_saatler text[];
  v_alamayan text[];
  v_degisen jsonb;
begin
  perform public.yalniz_servis();
  if p_ayar is null or jsonb_typeof(p_ayar) <> 'object' then
    raise exception 'Ayar boş.' using errcode = '22023';
  end if;

  select * into e from public.gunluk_ayar where id for update;
  if not found then
    raise exception 'gunluk_ayar satırı yok (0015 göçünü yeniden çalıştırın).' using errcode = '22023';
  end if;
  if p_beklenen is not null and e.updated_at is distinct from p_beklenen then
    return jsonb_build_object('ok', false, 'neden', 'degisti');
  end if;

  y := e;
  if p_ayar ? 'gunler' then
    select coalesce(array_agg(distinct g::int order by g::int), '{}') into y.gunler
    from jsonb_array_elements_text(p_ayar -> 'gunler') g;
  end if;
  -- Yeni açılan gün şimdi başlar; açık kalan gün başlangıcını korur, kapananınki düşer
  select coalesce(jsonb_object_agg(g::text, coalesce(e.gun_baslangic -> g::text, to_jsonb(now()))), '{}') into y.gun_baslangic
  from unnest(y.gunler) g
  where not g = any (e.gunler) or e.gun_baslangic ? g::text;
  if p_ayar ? 'saatler' then
    select array_agg(distinct s order by s) into v_saatler from jsonb_array_elements_text(p_ayar -> 'saatler') s;
    if v_saatler is null or exists (select 1 from unnest(v_saatler) s where s !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
      raise exception 'Geçersiz dilim saati.' using errcode = '22023';
    end if;
  else
    select array_agg(d ->> 'saat' order by d ->> 'saat') into v_saatler from jsonb_array_elements(e.dilimler) d;
  end if;
  -- Var olan saat başlangıcını korur (bekleyen dilim ayar değişikliğiyle kaybolmaz); yeni saat şimdi başlar
  select jsonb_agg(jsonb_build_object('saat', s, 'baslangic',
           coalesce((select d -> 'baslangic' from jsonb_array_elements(e.dilimler) d where d ->> 'saat' = s limit 1), to_jsonb(now())))
         order by s)
  into y.dilimler
  from unnest(v_saatler) s;

  if p_ayar ? 'bekleme_dk' then y.bekleme_dk := (p_ayar ->> 'bekleme_dk')::int; end if;
  if p_ayar ? 'ses' then y.ses := (p_ayar ->> 'ses')::boolean; end if;
  if p_ayar ? 'hatirlatma_eposta' then y.hatirlatma_eposta := (p_ayar ->> 'hatirlatma_eposta')::boolean; end if;
  if p_ayar ? 'uyari_rolleri' then
    select coalesce(array_agg(distinct r order by r), '{}') into y.uyari_rolleri
    from jsonb_array_elements_text(p_ayar -> 'uyari_rolleri') r;
  end if;
  if p_ayar ? 'alicilar' then
    select coalesce(array_agg(distinct lower(btrim(a)) order by lower(btrim(a))), '{}') into y.alicilar
    from jsonb_array_elements_text(p_ayar -> 'alicilar') a;
    if exists (select 1 from unnest(y.alicilar) a where a !~ '^[^@[:space:],;<>"]+@[^@[:space:],;<>"]+\.[^@[:space:],;<>".]+$') then
      raise exception 'Geçersiz e-posta adresi.' using errcode = '22023';
    end if;
    v_alamayan := public.rpc_yedek_alamayanlar(y.alicilar);
    if cardinality(v_alamayan) > 0 then
      return jsonb_build_object('ok', false, 'neden', 'alamayan_alici', 'adresler', to_jsonb(v_alamayan));
    end if;
  end if;

  -- Değişen alanlar: eski → yeni
  with alan as (
    select * from (values
      ('saatler', (select jsonb_agg(d ->> 'saat' order by d ->> 'saat') from jsonb_array_elements(e.dilimler) d), to_jsonb(v_saatler)),
      ('gunler', to_jsonb(e.gunler), to_jsonb(y.gunler)),
      ('bekleme_dk', to_jsonb(e.bekleme_dk), to_jsonb(y.bekleme_dk)),
      ('ses', to_jsonb(e.ses), to_jsonb(y.ses)),
      ('uyari_rolleri', to_jsonb(e.uyari_rolleri), to_jsonb(y.uyari_rolleri)),
      ('hatirlatma_eposta', to_jsonb(e.hatirlatma_eposta), to_jsonb(y.hatirlatma_eposta)),
      ('alicilar', to_jsonb(e.alicilar), to_jsonb(y.alicilar))
    ) v(ad, eski, yeni)
    where v.eski is distinct from v.yeni),
  kayit as (
    insert into public.audit_log (actor_id, actor_email, entity_type, entity_id, action, field, old_value, new_value)
    select p_actor_id, p_actor_email, 'ayar', 'gunluk_isler', 'GUNLUK_AYAR', a.ad, a.eski, a.yeni from alan a
    returning field)
  select coalesce(jsonb_agg(k.field order by k.field), '[]'::jsonb) into v_degisen from kayit k;

  if jsonb_array_length(v_degisen) > 0 then
    update public.gunluk_ayar set
      dilimler = y.dilimler, gunler = y.gunler, gun_baslangic = y.gun_baslangic, bekleme_dk = y.bekleme_dk, ses = y.ses, uyari_rolleri = y.uyari_rolleri,
      hatirlatma_eposta = y.hatirlatma_eposta, alicilar = y.alicilar, updated_at = clock_timestamp(), updated_by = p_actor_email
    where id;
  end if;
  return jsonb_build_object('ok', true, 'degisen', v_degisen);
end $$;

comment on function public.rpc_gunluk_ayar_yaz(jsonb, timestamptz, uuid, text) is
  'Günlük yedek / uyarı ayarını yazar; değişen alan başına bir denetim kaydı, aynı işlemde. Yalnız servis rolü.';

-- Hesabı kapatılan ya da pazarlamacı yapılan kişi alıcı listesinden de çıkar (denetim kaydıyla).
-- Yanıt: listedeydi ve çıkarıldı mı?
create or replace function public.rpc_yedek_alicisi_cikar(p_eposta text, p_actor_id uuid, p_actor_email text, p_sebep text)
returns boolean
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  v_eski text[];
  v_yeni text[];
begin
  perform public.yalniz_servis();
  select alicilar into v_eski from public.gunluk_ayar where id for update;
  v_yeni := array_remove(v_eski, lower(btrim(p_eposta)));
  if v_yeni is not distinct from v_eski then
    return false;
  end if;
  update public.gunluk_ayar set alicilar = v_yeni, updated_at = clock_timestamp(), updated_by = p_actor_email where id;
  insert into public.audit_log (actor_id, actor_email, entity_type, entity_id, action, field, old_value, new_value, reason)
  values (p_actor_id, p_actor_email, 'ayar', 'gunluk_isler', 'GUNLUK_AYAR', 'alicilar', to_jsonb(v_eski), to_jsonb(v_yeni), p_sebep);
  return true;
end $$;

comment on function public.rpc_yedek_alicisi_cikar(text, uuid, text, text) is
  'Adresi yedek alıcılarından çıkarır ve denetim kaydı düşer; listede yoksa hiçbir şey yazmaz. Yalnız servis rolü.';

-- ---------------------------------------------------------------------------
-- 9) Yedeği al: aynı anda gelen iki çağrıdan yalnız biri işi alır
--    * Yarıda kalan (süresi dolan) yedekler önce "hata" olur: hiçbir yedek sonsuza dek "alınıyor" kalmaz.
--    * Dilimin yedeği yoksa açılır; "hata" ise ve deneme hakkı kaldıysa yeniden denenir.
--    * p_dilim NULL = elle alınan yedek: yeni satır açar; başka bir elle yedek sürüyorsa açmaz.
--    Yanıt: alınan satır; yapılacak iş yoksa NULL.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_yedek_al(
  p_gun date,
  p_dilim text,
  p_en_cok int default 4,
  p_takilma_dk int default 10,
  p_baslatan text default 'sistem'
)
returns jsonb
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  v jsonb;
begin
  perform public.yalniz_servis();
  if p_gun is null then
    raise exception 'rpc_yedek_al: gün zorunlu' using errcode = '22023';
  end if;

  with kalan as (
    update public.yedekler k
    set durum = 'hata', bitti = now(), hata = 'Yedek yarıda kaldı (süre doldu).'
    where k.durum = 'calisiyor' and k.basladi < now() - make_interval(mins => p_takilma_dk)
    returning k.id, k.gun, k.dilim, k.deneme)
  -- Neden yalnız yedeğin kendi kaydındadır (yöneticiye); denetim kaydını tahsilat yöneticisi de okur
  insert into public.audit_log (actor_email, entity_type, entity_id, action, new_value)
  select 'sistem', 'yedek', k.id::text, 'YEDEK_HATASI', jsonb_build_object('gun', k.gun, 'dilim', k.dilim, 'deneme', k.deneme)
  from kalan k;

  if p_dilim is null then
    insert into public.yedekler as k (gun, baslatan) values (p_gun, p_baslatan)
    on conflict ((dilim is null)) where dilim is null and durum = 'calisiyor' do nothing
    returning to_jsonb(k.*) into v;
    return v;
  end if;

  insert into public.yedekler as k (gun, dilim, baslatan)
  values (p_gun, p_dilim, p_baslatan)
  on conflict (gun, dilim) where dilim is not null do update
    set durum = 'calisiyor', deneme = k.deneme + 1, basladi = now(), bitti = null, hata = null
    where k.durum = 'hata' and k.deneme < p_en_cok
  returning to_jsonb(k.*) into v;
  return v;
end $$;

comment on function public.rpc_yedek_al(date, text, int, int, text) is
  'Dilimin ya da elle istenen yedeği atomik alır (yeni / yeniden deneme); yapılacak iş yoksa NULL. Yalnız servis rolü.';

-- ---------------------------------------------------------------------------
-- 10) Yedeklenecek veri: istenen tabloların TEK anlık görüntüsü
--    STABLE fonksiyondaki bütün sorgular çağıran sorgunun anlık görüntüsünü kullanır: tablolar
--    birbirini tutar. İçe aktarma ise birkaç ayrı adımdır (irsaliyeler → taksitler → hesap): görüntü
--    iki adımın arasına düşebilir. Bunu uygulama tanır, bitmesini bekleyip yeniden okur
--    (src/lib/yedek/topla.ts). Tablo listesi uygulamadadır (src/lib/yedek/kapsam.ts); giriş denemeleri,
--    geçici şifre işaretleri ve hesapların oturum sınırları istense de verilmez.
--    Yanıt: { tablo: { sutunlar: [ad], satirlar: [[değer]] } } — sütunlar tablodaki sırayla,
--    satırlar ilk sütuna (anahtara) göre sıralı. Değerler düz yazı / sayı / evet-hayır'dır: jsonb ve
--    dizi sütunları JSON METNİ olarak gelir (boş sütun ile JSON'daki null karışmaz). Veritabanının
--    kendi hesapladığı (generated) sütunlar yoktur.
--    statement_timeout: PostgREST fonksiyonun ayarını işlemin başında uygular.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_yedek_verisi(p_tablolar text[])
returns jsonb
language plpgsql stable
set search_path = public, pg_temp
set statement_timeout = '60s'
as $$
declare
  t text;
  v_sutunlar text[];
  v_degerler text;
  v_satirlar jsonb;
  sonuc jsonb := '{}'::jsonb;
begin
  perform public.yalniz_servis();
  foreach t in array coalesce(p_tablolar, '{}') loop
    select array_agg(a.attname::text order by a.attnum),
           string_agg(format(case when a.atttypid in ('json'::regtype, 'jsonb'::regtype) then '%I::text'
                                  when ty.typcategory = 'A' then 'to_jsonb(%I)::text'
                                  else '%I' end, a.attname), ', ' order by a.attnum)
    into v_sutunlar, v_degerler
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid
    join pg_catalog.pg_type ty on ty.oid = a.atttypid
    where n.nspname = 'public' and c.relkind = 'r' and c.relname = t
      and t not in ('login_attempts', 'password_resets')
      and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
      and a.attname not in ('sessions_valid_after', 'sessions_keep_id', 'sessions_created_after');
    if v_sutunlar is null then
      raise exception 'rpc_yedek_verisi: yedeklenemeyen tablo %', t using errcode = '22023';
    end if;
    execute format('select coalesce(jsonb_agg(jsonb_build_array(%s) order by %I), ''[]''::jsonb) from public.%I',
                   v_degerler, v_sutunlar[1], t)
    into v_satirlar;
    sonuc := sonuc || jsonb_build_object(t, jsonb_build_object('sutunlar', to_jsonb(v_sutunlar), 'satirlar', v_satirlar));
  end loop;
  return sonuc;
end $$;

comment on function public.rpc_yedek_verisi(text[]) is
  'İstenen tabloların bütün satırları, tek anlık görüntüden (tam veri yedeği). Yalnız servis rolü.';

-- ---------------------------------------------------------------------------
-- 11) Hibeler (yeni nesneler kapalı doğar: 0011)
-- ---------------------------------------------------------------------------
revoke all on public.gunluk_ayar, public.yedekler, public.uyari_yanitlari from public, anon, authenticated;
grant select on public.gunluk_ayar, public.yedekler, public.uyari_yanitlari to authenticated;
grant all on public.gunluk_ayar, public.yedekler, public.uyari_yanitlari to service_role;

revoke all on function public.rpc_gunluk_isler(date) from public, anon;
grant execute on function public.rpc_gunluk_isler(date) to authenticated, service_role;
revoke all on function public.rpc_yedek_yonetimi() from public, anon;
grant execute on function public.rpc_yedek_yonetimi() to authenticated, service_role;

revoke all on function public.rpc_yedek_alamayanlar(text[]) from public, anon, authenticated;
revoke all on function public.rpc_gunluk_ayar_yaz(jsonb, timestamptz, uuid, text) from public, anon, authenticated;
revoke all on function public.rpc_yedek_alicisi_cikar(text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.rpc_yedek_al(date, text, int, int, text) from public, anon, authenticated;
revoke all on function public.rpc_yedek_verisi(text[]) from public, anon, authenticated;
grant execute on function public.rpc_yedek_alamayanlar(text[]) to service_role;
grant execute on function public.rpc_gunluk_ayar_yaz(jsonb, timestamptz, uuid, text) to service_role;
grant execute on function public.rpc_yedek_alicisi_cikar(text, uuid, text, text) to service_role;
grant execute on function public.rpc_yedek_al(date, text, int, int, text) to service_role;
grant execute on function public.rpc_yedek_verisi(text[]) to service_role;

notify pgrst, 'reload schema';
