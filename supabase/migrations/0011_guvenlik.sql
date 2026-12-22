-- ============================================================================
-- 0011_guvenlik.sql — GÜVENLİK SIKILAŞTIRMASI
--
--   * profiles.must_change_password : yöneticinin verdiği geçici şifre ilk girişte
--     değiştirilmek zorundadır. Hiç giriş yapmamış hesaplar işaretlenir.
--   * profiles.sessions_valid_after : bu andan ÖNCE verilmiş oturum jetonları
--     geçersizdir (şifre sıfırlama / pasifleştirme / çıkış anında kapatma). Kural hem
--     uygulamada (rpc_oturum_profilim) hem veride (RLS yardımcıları) geçerlidir.
--     profiles.sessions_keep_id : kullanıcı kendi şifresini değiştirdiğinde AÇIK
--     KALAN tek oturum (o oturumun jetonları sınırdan muaftır).
--     profiles.sessions_created_after : bu andan ÖNCE AÇILMIŞ oturumlar geçersizdir.
--     Kullanıcı kendi şifresini değiştirdiğinde konur (değişim anı + 10 sn): şifre
--     değişirken ESKİ şifreyle süren bir giriş, değişimden hemen sonra oturum
--     açabilir; o oturum bu kuralla hiçbir zaman veri göremez (yenilense de).
--   * rpc_giris_dogrula : giriş ucu, şifre doğrulanırken hesabın oturumları
--     kapatılmış / şifresi değişmiş mi diye bakar; öyleyse şifreyi yeniden doğrular.
--   * RLS: "authenticated" jetonu yetmez — AKTİF PROFİL gerekir (takip dışı kodlar,
--     ayarlar, kategoriler). Profili olmayan bir hesap hiçbir satır göremez. Geçici
--     şifresini değiştirmemiş hesap da veri göremez (yalnız şifresini değiştirebilir).
--   * Hibeler: anon'un tablolarda hiçbir yetkisi, authenticated'ın yazma yetkisi
--     yoktur (RLS zaten engelliyordu; artık yetki de yok). Yeni tablolar varsayılan
--     olarak API rollerine KAPALI doğar — gereken hibe göçte açıkça verilir.
--   * Yardımcı fonksiyonlar (my_role, is_staff, is_admin, my_firm_ids, fold_tr)
--     anonim çağrıya kapatılır; search_path'leri sabitlenir (pg_temp en sonda).
--   * login_attempts + rpc_giris_baslat / rpc_giris_bitir : giriş denemesi sınırı
--     (e-posta + adres, e-posta ve adres başına). Hesabın daha önce BAŞARIYLA
--     girdiği cihaz / adres, hesap geneli kilitten etkilenmez: dışarıdan yanlış
--     şifre yağdırılarak hesabın sahibi kilitlenemez. Yalnız servis rolü.
--   * rpc_oturumlari_kapat : kullanıcının bütün (ya da biri hariç bütün) oturumlarını
--     kapatır (servis rolü).
--   * password_resets + rpc_sifirlama_isaretle / rpc_sifre_degisti : yöneticinin
--     verdiği geçici şifrenin özeti. Sıfırlanan hesap, O geçici şifreyi bilen biri
--     şifreyi değiştirene dek veri göremez — sıfırlamayla aynı anda süren bir
--     "şifremi değiştir" isteği geçici şifreyi ezse bile.
--   * yalniz_servis : yalnız servis rolüne açık fonksiyonların İÇ denetimi — hibe
--     yanlışlıkla genişletilse bile API üzerinden başka rol çağıramaz.
--   * rpc_gece_hesabi_al / _birak : gece hesabının günde YALNIZ BİR KEZ başlaması
--     (eşzamanlı çağrılar aynı anda iki tam hesap başlatamaz).
--   * rpc_saglik : sağlık ucunun veri okumadan veritabanı turunu ölçmesi için.
--
-- GERİ UYUM: mevcut imzalar aynıdır; rpc_oturum_profilim'e yalnız yeni anahtar
-- eklenir. Önceki sürüm bu göçten sonra aynen çalışır (tek fark: hiç giriş yapmamış,
-- "şifre değiştirmeli" işaretlenen hesaplar yeni sürüm yayınlanana dek veri göremez).
--
-- SIRA: bu göç, onu kullanan uygulama sürümünden ÖNCE uygulanır.
-- 0010_rapor.sql'den SONRA çalıştırın. İdempotenttir.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Profil: zorunlu şifre değişimi ve oturum geçerlilik sınırı
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists must_change_password boolean not null default false;
alter table public.profiles add column if not exists sessions_valid_after timestamptz;
alter table public.profiles add column if not exists sessions_keep_id uuid;
alter table public.profiles add column if not exists sessions_created_after timestamptz;

comment on column public.profiles.sessions_created_after is
  'Bu andan önce AÇILMIŞ oturumlar geçersizdir; muaf oturum (sessions_keep_id) hariç. Kullanıcı kendi şifresini değiştirdiğinde konur.';
comment on column public.profiles.must_change_password is
  'true: kullanıcı geçici şifreyle giriyor; şifresini değiştirene kadar uygulamayı kullanamaz.';
comment on column public.profiles.sessions_valid_after is
  'Bu andan önce verilmiş oturum jetonları geçersizdir (şifre sıfırlama / pasifleştirme / çıkış).';
comment on column public.profiles.sessions_keep_id is
  'Sınırdan muaf tek oturum (kullanıcı kendi şifresini değiştirdiğinde açık kalan oturum).';

-- Hiç giriş yapmamış hesaplar hâlâ ilk geçici şifreyi taşır: ilk girişte değiştirsinler.
-- (Yerel test veritabanında auth.users taslağında bu kolon yoktur; o zaman atlanır.)
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'auth' and table_name = 'users' and column_name = 'last_sign_in_at') then
    execute $q$
      update public.profiles p
      set must_change_password = true
      from auth.users u
      where u.id = p.id and u.last_sign_in_at is null and not p.must_change_password
    $q$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Oturum jetonu geçerli mi?
--    * Sınır (p_sonra) yoksa her jeton geçerlidir.
--    * Jetonun "iat" (veriliş anı, saniye) iddiası sınırdan ÖNCE ise jeton
--      geçersizdir. Sınırla AYNI saniyede verilen jeton geçerlidir (sınır her
--      zaman "bir sonraki tam saniye" olarak konur). iat taşımayan jeton, sınır
--      konmuş hesapta geçersizdir.
--    * Muaf oturum (p_koru): jetonun "session_id" iddiası buna eşitse jeton,
--      veriliş anına bakılmadan geçerlidir (kullanıcı kendi şifresini
--      değiştirdiğinde o cihazdaki oturumu sürer, diğerleri kapanır).
--    * Açılış sınırı (p_acilis) varsa oturumun KENDİSİ o andan sonra açılmış
--      olmalıdır (kimlik sunucusundaki oturum kaydının açılış anı; jeton
--      yenilemekle değişmez). Kaydı bulunamayan oturum geçersizdir. Muaf oturum
--      bundan da muaftır.
--      NEDEN: şifre, kimlik sunucusunda değişir; o sırada ESKİ şifreyle süren bir
--      giriş isteği şifreyi değişimden ÖNCE doğrulatıp oturumunu değişimden (ve
--      diğer oturumların kapatılmasından) SONRA açabilir. Jetonun veriliş anına
--      bakan kural böyle bir oturumu yenilenince geçerli sayardı; açılış anına
--      bakan kural saymaz.
--    Sonuç hiçbir zaman NULL değildir.
-- ---------------------------------------------------------------------------
-- Kimlik sunucusundaki oturum kaydının açılış anı (kayıt ya da tablo yoksa NULL).
-- SECURITY DEFINER: auth şemasını yalnız fonksiyonun sahibi okuyabilir. Yalnız birincil
-- anahtarla tek satır okur; açılış sınırı konmamış hesaplar için hiç çağrılmaz.
create or replace function public.oturum_acilis_ani(p_oturum uuid)
returns timestamptz
language plpgsql stable
security definer
set search_path = public, pg_temp
as $$
declare
  v timestamptz;
begin
  if p_oturum is null or to_regclass('auth.sessions') is null then
    return null;
  end if;
  select s.created_at into v from auth.sessions s where s.id = p_oturum;
  return v;
end $$;

comment on function public.oturum_acilis_ani(uuid) is
  'Kimlik sunucusundaki oturum kaydının açılış anı; kayıt yoksa NULL. Yalnız oturum_gecerli içinden çağrılır.';

create or replace function public.oturum_gecerli(p_sonra timestamptz, p_koru uuid, p_acilis timestamptz)
returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select coalesce(p_koru is not null and lower(c.j ->> 'session_id') = p_koru::text, false)
      or (
        (p_sonra is null
          or coalesce(case when c.j ->> 'iat' ~ '^[0-9]{1,15}(\.[0-9]+)?$' then (c.j ->> 'iat')::numeric end, 0)
               >= floor(extract(epoch from p_sonra)))
        and
        (p_acilis is null
          or coalesce(public.oturum_acilis_ani(
               case when c.j ->> 'session_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    then (c.j ->> 'session_id')::uuid end) >= p_acilis, false))
      )
  from (select coalesce(
                 nullif(current_setting('request.jwt.claim', true), ''),
                 nullif(current_setting('request.jwt.claims', true), ''))::jsonb as j) c
$$;

comment on function public.oturum_gecerli(timestamptz, uuid, timestamptz) is
  'Oturum jetonu geçerli mi: oturum (session_id) muaf, ya da jetonun veriliş anı (iat) sınırdan sonra VE (açılış sınırı varsa) oturum o andan sonra açılmış. Sınırlar NULL ise her jeton geçerli.';

-- ---------------------------------------------------------------------------
-- 2b) Yalnız servis rolüne açık fonksiyonların İÇ denetimi (ikinci kat)
--    Bu fonksiyonları asıl koruyan HİBEDİR (aşağıda yalnız service_role'e verilir).
--    Bir gün hibe yanlışlıkla genişletilirse (ör. "grant execute on all functions")
--    bu denetim API üzerinden gelen başka rolü yine de durdurur:
--      * istek jetonunda rol varsa 'service_role' olmalı;
--      * jeton yoksa bağlantı API geçidinden (authenticator) gelmemiş olmalı —
--        göçler ve SQL Editor doğrudan bağlanır, onlar etkilenmez.
-- ---------------------------------------------------------------------------
create or replace function public.yalniz_servis()
returns void
language plpgsql stable
set search_path = public, pg_temp
as $$
declare
  v_rol text := coalesce(
      nullif(current_setting('request.jwt.claim', true), ''),
      nullif(current_setting('request.jwt.claims', true), ''))::jsonb ->> 'role';
begin
  if v_rol is distinct from 'service_role' and (v_rol is not null or session_user = 'authenticator') then
    raise exception 'Bu işlem yalnız servis rolüne açıktır.' using errcode = '42501';
  end if;
end $$;

comment on function public.yalniz_servis() is
  'Çağıran, API üzerinden gelen servis rolü (ya da doğrudan veritabanı bağlantısı) değilse hata verir.';

-- ---------------------------------------------------------------------------
-- 3) RLS yardımcıları: search_path sabit (pg_temp en sonda) + oturum sınırı
--    Geçici şifresini değiştirmemiş hesabın rolü de YOKTUR: veri katmanında hiçbir
--    satır göremez (uygulama onu yalnız şifre değiştirme sayfasına alır).
-- ---------------------------------------------------------------------------
create or replace function public.my_role()
returns text
language sql stable security definer
set search_path = public, pg_temp
as $$
  select p.role
  from public.profiles p
  where p.id = auth.uid() and p.is_active and not p.must_change_password
    and public.oturum_gecerli(p.sessions_valid_after, p.sessions_keep_id, p.sessions_created_after)
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.my_role() in ('yonetici', 'tahsilat_yoneticisi'), false)
$$;

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select coalesce(public.my_role() = 'yonetici', false)
$$;

create or replace function public.my_firm_ids()
returns setof uuid
language sql stable security definer
set search_path = public, pg_temp
as $$
  select f.id
  from public.firms f
  join public.profiles p
    on p.id = auth.uid() and p.is_active and not p.must_change_password
   and public.oturum_gecerli(p.sessions_valid_after, p.sessions_keep_id, p.sessions_created_after)
  where f.pazarlamaci_email is not null
    and lower(f.pazarlamaci_email) = lower(p.email)
$$;

-- Taksit kalanlarının toplu yazımı (tam hesap): tanım 0001'deki ile aynı, ek olarak
-- search_path'te pg_temp en sonda ve iç denetim (yalnız servis rolü).
create or replace function public.bulk_set_installment_remaining(updates jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  perform public.yalniz_servis();
  update public.installments t
  set remaining_eur_cents = nullif(u ->> 'remaining', '')::bigint
  from jsonb_array_elements(updates) as u
  where t.id = (u ->> 'id')::uuid;
end $$;

-- fold_tr: gövde şema nitelikli (search_path'ten bağımsız). SET eklenmez: SET'li
-- SQL fonksiyonu sorguya gömülemez (inline) ve her irsaliye satırında ayrı çağrı
-- olur — sayfa sorgularını yavaşlatır. Nitelikli gövde aynı korumayı sağlar.
create or replace function public.fold_tr(t text)
returns text
language sql immutable strict
as $$
  select pg_catalog.upper(pg_catalog.translate(t, 'İıŞşÇçĞğÜüÖöi', 'IISSCCGGUUOOI'))
$$;

-- ---------------------------------------------------------------------------
-- 4) Oturum profili: zorunlu şifre değişimi bilgisi + oturum sınırı
-- ---------------------------------------------------------------------------
create or replace function public.rpc_oturum_profilim()
returns jsonb
language sql stable security definer
set search_path = public, pg_temp
as $$
  select case
    when p.id is null or not p.is_active
      or not public.oturum_gecerli(p.sessions_valid_after, p.sessions_keep_id, p.sessions_created_after) then null
    else jsonb_build_object(
      'userId', p.id,
      'email', p.email,
      'fullName', p.full_name,
      'role', p.role,
      'mustChangePassword', p.must_change_password) end
  from public.profiles p
  where p.id = auth.uid()
$$;

comment on function public.rpc_oturum_profilim() is
  'Oturum sahibinin aktif profili (tek tur). Pasif, profilsiz ya da oturumu kapatılmış kullanıcıya NULL.';

-- Bu göçün önceki bir taslağını çalıştırmış veritabanlarında kalan eski imza
-- (çağıranların hepsi yukarıda yenilendi).
drop function if exists public.oturum_gecerli(timestamptz, uuid);

-- ---------------------------------------------------------------------------
-- 5) RLS: "authenticated" jetonu yetmez, AKTİF PROFİL gerekir
-- ---------------------------------------------------------------------------
-- Kendi profil satırı da yalnız AKTİF ve oturumu geçerli kullanıcıya görünür.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select
  using ((select public.my_role()) is not null
         and (id = (select auth.uid()) or (select public.is_admin())));

drop policy if exists excluded_codes_select on public.excluded_firm_codes;
create policy excluded_codes_select on public.excluded_firm_codes for select
  using ((select public.my_role()) is not null);

drop policy if exists app_settings_select on public.app_settings;
create policy app_settings_select on public.app_settings for select
  using ((select public.my_role()) is not null);

drop policy if exists sale_categories_select on public.sale_categories;
create policy sale_categories_select on public.sale_categories for select
  using ((select public.my_role()) is not null);

-- Veri tazeliği: yalnız tarih döner ama profili olmayan hesaba o da verilmez.
-- (Servis rolü ve doğrudan veritabanı bağlantısı etkilenmez.)
create or replace function public.veri_tazeligi()
returns jsonb
language sql stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when (select auth.role()) = 'authenticated' and public.my_role() is null then null
    else jsonb_build_object(
      'son_irsaliye_yukleme', (select max(b.committed_at) from public.import_batches b
                               where b.kind = 'irsaliye' and b.status = 'committed'),
      'son_odeme_yukleme', (select max(b.committed_at) from public.import_batches b
                            where b.kind = 'odemeler' and b.status = 'committed'),
      -- 31/12 kayıtları yıl sonu devirleridir; "son irsaliye" sayılmaz
      'son_irsaliye_tarihi', (select max(i.invoice_date) from public.invoices i where not i.is_31_12),
      'son_odeme_tarihi', (select max((p.islem_tarihi at time zone 'Europe/Istanbul')::date) from public.payments p),
      'son_hesap', (select coalesce(k.finished_at, k.started_at) from public.recon_runs k
                    where k.id = (select v.run_id from public.v_current_run v))) end
$$;

-- ---------------------------------------------------------------------------
-- 6) Giriş denemeleri (yalnız servis rolü; RLS açık, politika yok)
--    key_hash   : e-postanın (ya da kullanıcı kimliğinin) SHA-256 özeti — e-posta
--                 alanına yanlışlıkla yazılan şifreler düz metin saklanmasın diye.
--    device_hash: tarayıcıya başarılı girişte verilen rastgele "cihaz" çerezinin
--                 SHA-256 özeti (çerezin kendisi saklanmaz).
-- ---------------------------------------------------------------------------
create table if not exists public.login_attempts (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('giris', 'sifre', 'kurulum')),
  key_hash text not null check (length(key_hash) between 1 and 128),
  ip text not null default '' check (length(ip) <= 64),
  device_hash text check (device_hash is null or length(device_hash) between 1 and 128),
  succeeded boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists login_attempts_key_idx on public.login_attempts (kind, key_hash, created_at);
create index if not exists login_attempts_ip_idx on public.login_attempts (kind, ip, created_at);
create index if not exists login_attempts_created_idx on public.login_attempts (created_at);
alter table public.login_attempts enable row level security;

comment on table public.login_attempts is
  'Giriş / şifre doğrulama denemeleri (deneme sınırı için). Hatalılar 30, başarılılar 90 gün sonra silinir.';

-- Deneme başlat: sınır aşılmışsa {izin:false, bekle_sn}; değilse denemeyi HATALI
-- olarak yazar ve {izin:true, deneme_id, guven} döner. Şifre doğruysa rpc_giris_bitir
-- kaydı başarılıya çevirir. Sayım ve yazma tek işlemde ve anahtar bazında
-- kilitlidir: eşzamanlı istekler sınırı aşamaz.
--
-- Pencere (varsayılan 15 dk) içindeki HATALI denemeler sayılır:
--   * hesap + adres : p_cift_sinir    (5)
--   * hesap         : p_anahtar_sinir (20, adres fark etmez)
--   * adres         : p_ip_sinir      (30, hesap fark etmez)
--
-- BİLİNEN İSTEMCİ (hesap kilitleme saldırısına karşı): hesap geneli ve adres geneli
-- sınırlar, hesabın sahibini dışarıda bırakmak için kötüye kullanılabilir (biri
-- dışarıdan art arda yanlış şifre dener). Bu yüzden hesabın daha önce BAŞARIYLA
-- girdiği istemci o iki sınırdan etkilenmez; yalnız kendi sınırına tabidir:
--   * guven = 'cihaz' : istek, bu hesabın son 90 günde başarıyla girdiği cihaz
--                       çerezini taşıyor → yalnız O CİHAZIN hataları sayılır (5).
--   * guven = 'adres' : bu hesap son 30 günde bu adresten başarıyla girmiş
--                       → yalnız hesap + adres sınırı (5).
--   * guven = 'yok'   : üç sınırın üçü de geçerli.
-- Saldırganın elinde ne cihaz çerezi ne de (genellikle) bilinen adres vardır; şifre
-- tahmini için kazancı olmaz: hesap + adres sınırı her durumda geçerlidir.
-- Tanınan istemci sayısı SINIRLIDIR: yalnız hesabın SON 10 başarılı girişinin cihazı
-- (çerezi geçerli olanlar) ve adresi tanınır. Şifreyi bir dönem bilen biri (şifre
-- sonradan değişse de) sınırsız sayıda "tanınan cihaz / adres" biriktirip her biri
-- için ayrı tahmin hakkı kazanamaz. Çerez her başarılı girişte yenilenir ve eski
-- değeri tanınmaz olur (rpc_giris_bitir): her tarayıcı listede tek yer tutar.
--
-- p_eposta verilirse yanıta "hesap" eklenir: o e-postayla ETKİN bir profil var mı?
-- Yoksa giriş ucu kimlik sunucusuna hiç gitmez (yanıtı ve en kısa süresi aynıdır;
-- deneme yine sayılır). Böylece var olmayan hesaplara yağdırılan denemeler kimlik
-- sunucusunun (uygulamanın bütün kullanıcılarının ortak kullandığı) istek sınırını
-- tüketemez. E-posta SAKLANMAZ; yalnız bu sorguda kullanılır.
drop function if exists public.rpc_giris_baslat(text, text, text, int, int, int, int, text);
create or replace function public.rpc_giris_baslat(
  p_tur text,
  p_anahtar text,
  p_ip text,
  p_pencere_sn int default 900,
  p_cift_sinir int default 5,
  p_anahtar_sinir int default 20,
  p_ip_sinir int default 30,
  p_cihaz text default null,
  p_eposta text default null
)
returns jsonb
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  v_ip text := left(coalesce(p_ip, ''), 64);
  v_cihaz text := left(coalesce(p_cihaz, ''), 128);
  v_pencere interval := make_interval(secs => greatest(coalesce(p_pencere_sn, 900), 1));
  v_bas timestamptz;
  v_guven text := 'yok';
  v_cift int;
  v_cihazsay int;
  v_anahtar int;
  v_ipsay int;
  v_t timestamptz;
  v_acilis timestamptz;
  v_engel boolean := false;
  v_id bigint;
  v_hesap boolean := null;
begin
  perform public.yalniz_servis();
  if p_tur is null or coalesce(p_anahtar, '') = '' then
    raise exception 'rpc_giris_baslat: tür ve anahtar zorunlu' using errcode = '22023';
  end if;
  v_bas := now() - v_pencere;

  perform pg_advisory_xact_lock(1, hashtext(p_tur || ':' || p_anahtar));
  if v_ip <> '' then
    perform pg_advisory_xact_lock(2, hashtext(p_tur || ':' || v_ip));
  end if;

  -- Bilinen istemci mi? (yalnız BU hesabın SON 10 başarılı girişi sayılır)
  if v_cihaz <> '' and exists (
       select 1 from (
         select a.device_hash from public.login_attempts a
         where a.kind = p_tur and a.key_hash = p_anahtar and a.succeeded
           and a.device_hash is not null and a.created_at > now() - interval '90 days'
         order by a.created_at desc, a.id desc
         limit 10) s
       where s.device_hash = v_cihaz) then
    v_guven := 'cihaz';
  elsif v_ip <> '' and exists (
       select 1 from (
         select a.ip from public.login_attempts a
         where a.kind = p_tur and a.key_hash = p_anahtar and a.succeeded
           and a.created_at > now() - interval '30 days'
         order by a.created_at desc, a.id desc
         limit 10) s
       where s.ip = v_ip) then
    v_guven := 'adres';
  end if;

  select count(*) filter (where a.key_hash = p_anahtar and a.ip = v_ip),
         count(*) filter (where a.key_hash = p_anahtar and v_cihaz <> '' and a.device_hash = v_cihaz),
         count(*) filter (where a.key_hash = p_anahtar),
         count(*) filter (where v_ip <> '' and a.ip = v_ip)
    into v_cift, v_cihazsay, v_anahtar, v_ipsay
  from public.login_attempts a
  where a.kind = p_tur and not a.succeeded and a.created_at > v_bas
    and (a.key_hash = p_anahtar or (v_ip <> '' and a.ip = v_ip));

  -- Aşılan her boyutta sayı, (sayı - sınır + 1). en eski deneme pencereden çıkınca
  -- sınırın altına iner; en geç olan beklenir.
  if v_guven = 'cihaz' then
    if v_cihazsay >= p_cift_sinir then
      v_engel := true;
      select a.created_at into v_acilis from public.login_attempts a
      where a.kind = p_tur and not a.succeeded and a.created_at > v_bas
        and a.key_hash = p_anahtar and a.device_hash = v_cihaz
      order by a.created_at offset greatest(v_cihazsay - p_cift_sinir, 0) limit 1;
    end if;
  else
    if v_cift >= p_cift_sinir then
      v_engel := true;
      select a.created_at into v_acilis from public.login_attempts a
      where a.kind = p_tur and not a.succeeded and a.created_at > v_bas
        and a.key_hash = p_anahtar and a.ip = v_ip
      order by a.created_at offset greatest(v_cift - p_cift_sinir, 0) limit 1;
    end if;
    if v_guven = 'yok' and v_anahtar >= p_anahtar_sinir then
      v_engel := true;
      select a.created_at into v_t from public.login_attempts a
      where a.kind = p_tur and not a.succeeded and a.created_at > v_bas
        and a.key_hash = p_anahtar
      order by a.created_at offset greatest(v_anahtar - p_anahtar_sinir, 0) limit 1;
      v_acilis := greatest(v_acilis, v_t);
    end if;
    if v_guven = 'yok' and v_ipsay >= p_ip_sinir then
      v_engel := true;
      select a.created_at into v_t from public.login_attempts a
      where a.kind = p_tur and not a.succeeded and a.created_at > v_bas
        and a.ip = v_ip
      order by a.created_at offset greatest(v_ipsay - p_ip_sinir, 0) limit 1;
      v_acilis := greatest(v_acilis, v_t);
    end if;
  end if;

  if v_engel then
    return jsonb_build_object(
      'izin', false,
      'bekle_sn', greatest(1, ceil(extract(epoch from (coalesce(v_acilis, now()) + v_pencere - now())))::int));
  end if;

  insert into public.login_attempts (kind, key_hash, ip, device_hash)
  values (p_tur, p_anahtar, v_ip, nullif(v_cihaz, ''))
  returning id into v_id;
  if p_eposta is not null then
    v_hesap := exists (select 1 from public.profiles p
                       where lower(p.email) = lower(btrim(p_eposta)) and p.is_active);
  end if;
  return jsonb_build_object('izin', true, 'deneme_id', v_id, 'guven', v_guven, 'hesap', v_hesap);
end $$;

-- Deneme sonucu: başarılıysa kayıt başarılıya çevrilir, tarayıcıya verilen YENİ cihaz
-- çerezinin özeti kayda yazılır (p_yeni_cihaz), isteğin taşıdığı ESKİ çerez bu hesap
-- için tanınmaz olur (çerez yenilendi; eski değer bir yerden ele geçse işe yaramaz) ve
-- aynı hesabın o adresten / o cihazdan yaptığı hatalı denemeler silinir (yazım hataları
-- birikmesin). Başarısızsa yapılacak iş yoktur — deneme zaten hatalı sayılmıştır.
create or replace function public.rpc_giris_bitir(p_deneme_id bigint, p_basarili boolean, p_yeni_cihaz text default null)
returns void
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  r record;
  v_yeni text := nullif(left(coalesce(p_yeni_cihaz, ''), 128), '');
begin
  perform public.yalniz_servis();
  if not coalesce(p_basarili, false) or p_deneme_id is null then
    return;
  end if;
  select a.kind, a.key_hash, a.ip, a.device_hash into r
  from public.login_attempts a
  where a.id = p_deneme_id
  for update;
  if not found then
    return;
  end if;
  update public.login_attempts a
  set succeeded = true, device_hash = coalesce(v_yeni, a.device_hash)
  where a.id = p_deneme_id;
  if v_yeni is not null and r.device_hash is not null and r.device_hash <> v_yeni then
    update public.login_attempts a
    set device_hash = null
    where a.kind = r.kind and a.key_hash = r.key_hash and a.succeeded
      and a.device_hash = r.device_hash and a.id <> p_deneme_id;
  end if;
  delete from public.login_attempts a
  where a.kind = r.kind and a.key_hash = r.key_hash and not a.succeeded
    and (a.ip = r.ip or (r.device_hash is not null and a.device_hash = r.device_hash));
  delete from public.login_attempts a
  where (not a.succeeded and a.created_at < now() - interval '30 days')
     or a.created_at < now() - interval '90 days';
end $$;

-- Giriş ucu, kimlik sunucusu şifreyi kabul ettikten SONRA çağırır: bu giriş denemesi
-- başladıktan sonra hesabın oturumları kapatılmış / şifresi değişmiş mi?
--   { gecerli: true }               : hayır — oturum kullanılabilir.
--   { gecerli: false, bekle_ms: N } : evet (ya da şifre değişiminden sonraki bekleme
--                                     süresi dolmamış) — uç bu oturumu kapatır, N ms
--                                     bekler ve şifreyi YENİDEN doğrulatır.
-- Deneme kaydının yazılma anı (veritabanı saati) kimlik sunucusunun şifreyi
-- doğrulamasından ÖNCEDİR; o andan sonra konmuş bir sınır varsa şifre, sınırdan önceki
-- (belki artık geçersiz) haliyle doğrulanmış olabilir. Kapatma ile AYNI danışma
-- kilidini alır: kapatma sürüyorsa bitmesini bekler; kapatmadan önce "geçerli" denmiş
-- oturum ise o anda kimlik sunucusunda vardır ve kapatma onu siler. Arada boşluk kalmaz.
create or replace function public.rpc_giris_dogrula(p_user_id uuid, p_deneme_id bigint)
returns jsonb
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  v_deneme timestamptz;
  v_sinir timestamptz;
begin
  perform public.yalniz_servis();
  if p_user_id is null or p_deneme_id is null then
    return jsonb_build_object('gecerli', false, 'bekle_ms', 0);
  end if;
  perform pg_advisory_xact_lock(3, hashtext(p_user_id::text));
  select a.created_at into v_deneme from public.login_attempts a where a.id = p_deneme_id;
  if v_deneme is null then
    return jsonb_build_object('gecerli', false, 'bekle_ms', 0);
  end if;
  select greatest(p.sessions_valid_after, p.sessions_created_after) into v_sinir
  from public.profiles p
  where p.id = p_user_id;
  if v_sinir is null or v_deneme >= v_sinir then
    return jsonb_build_object('gecerli', true);
  end if;
  return jsonb_build_object(
    'gecerli', false,
    'bekle_ms', greatest(0, ceil(extract(epoch from (v_sinir - clock_timestamp())) * 1000))::int);
end $$;

-- ---------------------------------------------------------------------------
-- 7) Bir kullanıcının oturumlarını kapat
--    p_koru NULL   : BÜTÜN oturumlar (şifre sıfırlama / pasifleştirme / çıkış)
--    p_koru dolu   : o oturum DIŞINDAKİ bütün oturumlar (kullanıcı kendi şifresini
--                    değiştirdi; şifreyi değiştirdiği cihazdaki oturumu sürer)
--    * auth.sessions satırları silinir → yenileme jetonları geçersiz
--    * sessions_valid_after = bir sonraki tam saniye → o ana dek verilmiş bütün
--      erişim jetonları (içinde bulunulan saniyede verilenler dahil) hemen geçersiz;
--      muaf oturumun jetonları hariç (sessions_keep_id)
--    Önce satırlar silinir, sınır SONRA konur: silme, o anda süren bir jeton
--    yenilemesinin bitmesini bekler; yenilemenin verdiği son jeton da sınırın
--    gerisinde kalır.
--    Muafiyet yalnız GERÇEKTEN açık kalan oturuma verilir: korunması istenen
--    oturum o kullanıcıya ait değilse ya da bu arada kapatılmışsa (ör. aynı anda
--    yapılan çıkış / şifre sıfırlama onu silmişse) kimse muaf olmaz. Böylece
--    "tümünü kapat" çağrısından SONRA gelen bir "bunu koru" çağrısı, kapatılmış
--    bir oturumun jetonunu yeniden geçerli kılamaz. Aynı kullanıcı için çağrılar
--    sıraya girer (danışma kilidi).
--    SECURITY DEFINER: auth şemasına servis rolü doğrudan dokunamaz.
--    Dönen değer: kapatılan oturum sayısı.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_oturumlari_kapat(p_user_id uuid, p_koru uuid default null)
returns int
language plpgsql volatile
security definer
set search_path = public, pg_temp
as $$
declare
  n int := 0;
  v_koru uuid := null;
begin
  perform public.yalniz_servis();
  if p_user_id is null then
    return 0;
  end if;
  perform pg_advisory_xact_lock(3, hashtext(p_user_id::text));
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1 and ($2::uuid is null or id <> $2::uuid)'
      using p_user_id, p_koru;
    get diagnostics n = row_count;
    if p_koru is not null then
      -- Satır KİLİTLENMEZ (for update yok): kimlik sunucusunun kendi oturum silme
      -- işlemleriyle kilit sırası çakışır (deadlock) ve auth şemasında ek yetki ister.
      -- Sıralamayı danışma kilidi sağlar; oturumları kimlik sunucusunda silen her
      -- akışımız ardından bu fonksiyonu çağırdığı için son söz hep doğru olur.
      execute 'select s.id from auth.sessions s where s.id = $1 and s.user_id = $2'
        into v_koru using p_koru, p_user_id;
    end if;
  end if;
  update public.profiles
  set sessions_valid_after = date_trunc('second', clock_timestamp()) + interval '1 second',
      sessions_keep_id = v_koru
  where id = p_user_id;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 7b) Şifre sıfırlama işareti (yalnız servis rolü; RLS açık, politika yok)
--    Yönetici bir hesap açtığında ya da şifresini sıfırladığında verdiği GEÇİCİ
--    ŞİFRENİN ÖZETİ (yavaş özet; şifrenin kendisi değil) burada tutulur ve hesap
--    "şifre değiştirmeli" işaretlenir. İşaret durdukça:
--      * hesap veri göremez (RLS yardımcıları must_change_password'a bakar),
--      * uygulama yalnız O geçici şifreyle girişe ve şifre değişimine izin verir.
--    İşareti yalnız rpc_sifre_degisti kaldırır — ve yalnız, şifre değişimi
--    başlarken okunan özet hâlâ aynıysa (karşılaştır-ve-değiştir).
--
--    NEDEN: şifreyi kimlik sunucusu yazar; orada "son yazan kazanır". Sıfırlamayla
--    AYNI ANDA süren bir "şifremi değiştir" isteği (eski şifreyi bilen biri bunu
--    art arda deneyebilir) geçici şifreyi ezebilir. Kimlik sunucusundaki yazım
--    sırası bizim denetimimizde değildir; veriye erişim kuralı ise buradadır ve
--    zamanlamaya bağlı değildir: geçici şifreyi bilmeyen kişi işareti kaldıramaz,
--    işaret kalkmadan da hesap hiçbir veri göremez. Şifre ezildiyse geçici şifre
--    çalışmaz; yönetici yeniden sıfırlar.
-- ---------------------------------------------------------------------------
create table if not exists public.password_resets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  secret_hash text not null check (length(secret_hash) between 20 and 300),
  created_at timestamptz not null default now()
);
alter table public.password_resets enable row level security;

comment on table public.password_resets is
  'Yöneticinin verdiği geçici şifrenin özeti (bkz. rpc_sifirlama_isaretle / rpc_sifre_degisti). Yalnız servis rolü.';

-- Hesabı "şifre değiştirmeli" işaretler ve geçici şifrenin özetini yazar (tek işlem).
-- Dönen değer: profil bulundu mu?
create or replace function public.rpc_sifirlama_isaretle(p_user_id uuid, p_ozet text)
returns boolean
language plpgsql volatile
set search_path = public, pg_temp
as $$
begin
  perform public.yalniz_servis();
  if p_user_id is null or p_ozet is null or length(p_ozet) < 20 then
    raise exception 'Sıfırlama işareti eksik.' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(3, hashtext(p_user_id::text));
  update public.profiles set must_change_password = true where id = p_user_id;
  if not found then
    return false;
  end if;
  insert into public.password_resets (user_id, secret_hash)
  values (p_user_id, p_ozet)
  on conflict (user_id) do update set secret_hash = excluded.secret_hash, created_at = now();
  return true;
end $$;

-- Kullanıcı KENDİ şifresini değiştirdi: diğer oturumları kapat (p_koru açık kalır) ve
-- "şifre değiştirmeli" işaretini kaldır — yalnız, değişim başlarken okunan özet
-- (p_ozet; yoksa NULL) hâlâ aynıysa. Arada yeni bir sıfırlama yapıldıysa işaret DURUR.
-- Aynı kullanıcı için rpc_oturumlari_kapat / rpc_sifirlama_isaretle ile sıraya girer.
-- Ayrıca oturum AÇILIŞ sınırını koyar (şimdi + 10 sn): şifre kimlik sunucusunda
-- değişirken ESKİ şifreyle süren bir giriş isteği, oturumunu bu çağrıdan hemen SONRA
-- açabilir (şifresi değişimden önce doğrulanmıştır). O oturum açılış sınırının
-- gerisinde kalır ve hiçbir zaman veri göremez. 10 sn, kimlik sunucusunun bir giriş
-- isteğinde şifreyi doğrulamasıyla oturumu açması arasındaki sürenin (olağan: ~0,1 sn)
-- çok üstündedir. Bu sürede yapılan yeni girişleri uygulama bekletir (rpc_giris_dogrula).
-- Dönen değer: { kapanan, acik (p_koru gerçekten açık kaldı mı), isaret_kalkti }
create or replace function public.rpc_sifre_degisti(p_user_id uuid, p_koru uuid default null, p_ozet text default null)
returns jsonb
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  n int := 0;
  v_acik boolean := false;
  v_kalkti boolean := false;
begin
  perform public.yalniz_servis();
  if p_user_id is null then
    return jsonb_build_object('kapanan', 0, 'acik', false, 'isaret_kalkti', false);
  end if;
  perform pg_advisory_xact_lock(3, hashtext(p_user_id::text));
  n := public.rpc_oturumlari_kapat(p_user_id, p_koru);
  update public.profiles
  set sessions_created_after = clock_timestamp() + interval '10 seconds'
  where id = p_user_id;
  select p.sessions_keep_id is not null into v_acik from public.profiles p where p.id = p_user_id;
  if not exists (select 1 from public.password_resets r
                 where r.user_id = p_user_id and r.secret_hash is distinct from p_ozet) then
    delete from public.password_resets where user_id = p_user_id;
    update public.profiles set must_change_password = false where id = p_user_id;
    v_kalkti := true;
  end if;
  return jsonb_build_object('kapanan', n, 'acik', coalesce(v_acik, false), 'isaret_kalkti', v_kalkti);
end $$;

-- ---------------------------------------------------------------------------
-- 8) Gece hesabı: günde yalnız bir kez başlar (atomik)
--    app_settings['nightly_run_day'] = 'YYYY-AA-GG'. Aynı gün için ikinci çağrı
--    false alır. Hesap başarısız olursa _birak ile gün serbest bırakılır.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_gece_hesabi_al(p_gun date)
returns boolean
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  n int;
begin
  perform public.yalniz_servis();
  if p_gun is null then
    raise exception 'rpc_gece_hesabi_al: gün zorunlu' using errcode = '22023';
  end if;
  insert into public.app_settings as s (key, value, updated_at)
  values ('nightly_run_day', to_jsonb(p_gun::text), now())
  on conflict (key) do update
    set value = excluded.value, updated_at = excluded.updated_at
    where (s.value #>> '{}') is distinct from (excluded.value #>> '{}');
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.rpc_gece_hesabi_birak(p_gun date)
returns void
language sql volatile
set search_path = public, pg_temp
as $$
  select public.yalniz_servis();
  update public.app_settings
  set value = 'null'::jsonb, updated_at = now()
  where key = 'nightly_run_day' and (value #>> '{}') = p_gun::text
$$;

-- ---------------------------------------------------------------------------
-- 9) Sağlık yoklaması: veri okumadan bir veritabanı turu
-- ---------------------------------------------------------------------------
create or replace function public.rpc_saglik()
returns boolean
language sql stable
set search_path = public, pg_temp
as $$
  select true
$$;

-- ---------------------------------------------------------------------------
-- 10) Hibeler
-- ---------------------------------------------------------------------------
-- Tablolar: anon hiçbir şey; authenticated yalnız okur (satırları RLS belirler).
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from authenticated;
-- PostgreSQL 17+: MAINTAIN (VACUUM / ANALYZE / REINDEX / LOCK TABLE) yetkisi de kaldırılır.
do $$
begin
  if current_setting('server_version_num')::int >= 170000 then
    execute 'revoke maintain on all tables in schema public from authenticated';
  end if;
end $$;
revoke all on public.firm_recalc_marks from authenticated;
revoke all on public.login_attempts from authenticated;
revoke all on public.password_resets from authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant all on public.login_attempts to service_role;
grant all on public.password_resets to service_role;

-- Bundan sonra (göçlerle, postgres rolüyle) oluşturulan tablo / dizi / fonksiyonlar
-- API rollerine KAPALI doğar; gereken hibe ilgili göçte açıkça verilir:
--   grant select on public.<tablo> to authenticated;
--   grant execute on function public.<fonksiyon>(...) to authenticated, service_role;
-- (Servis rolünün varsayılan hibeleri durur. PUBLIC'in fonksiyonlardaki yerleşik
--  EXECUTE hakkı şema bazında kaldırılamadığı için rol genelinde kaldırılır.)
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;

-- RLS yardımcıları: politikalar authenticated adına çalıştığı için o rol çağırabilir;
-- anonim çağrı kapalı.
revoke all on function public.my_role() from public, anon;
revoke all on function public.is_staff() from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.my_firm_ids() from public, anon;
revoke all on function public.fold_tr(text) from public, anon;
grant execute on function public.my_role() to authenticated, service_role;
grant execute on function public.is_staff() to authenticated, service_role;
grant execute on function public.is_admin() to authenticated, service_role;
grant execute on function public.my_firm_ids() to authenticated, service_role;
grant execute on function public.fold_tr(text) to authenticated, service_role;

-- Yalnız tanımlayıcı (definer) fonksiyonların içinden çağrılır
revoke all on function public.oturum_gecerli(timestamptz, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.oturum_acilis_ani(uuid) from public, anon, authenticated;
grant execute on function public.oturum_gecerli(timestamptz, uuid, timestamptz) to service_role;
grant execute on function public.oturum_acilis_ani(uuid) to service_role;

revoke all on function public.rpc_oturum_profilim() from public, anon;
revoke all on function public.veri_tazeligi() from public, anon;
grant execute on function public.rpc_oturum_profilim() to authenticated, service_role;
grant execute on function public.veri_tazeligi() to authenticated, service_role;

-- Yalnız servis rolü (her biri ayrıca içeride yalniz_servis() ile denetler)
revoke all on function public.yalniz_servis() from public, anon, authenticated;
revoke all on function public.rpc_giris_baslat(text, text, text, int, int, int, int, text, text) from public, anon, authenticated;
revoke all on function public.rpc_giris_bitir(bigint, boolean, text) from public, anon, authenticated;
revoke all on function public.rpc_giris_dogrula(uuid, bigint) from public, anon, authenticated;
revoke all on function public.rpc_oturumlari_kapat(uuid, uuid) from public, anon, authenticated;
revoke all on function public.rpc_sifirlama_isaretle(uuid, text) from public, anon, authenticated;
revoke all on function public.rpc_sifre_degisti(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.rpc_gece_hesabi_al(date) from public, anon, authenticated;
revoke all on function public.rpc_gece_hesabi_birak(date) from public, anon, authenticated;
revoke all on function public.bulk_set_installment_remaining(jsonb) from public, anon, authenticated;
grant execute on function public.yalniz_servis() to service_role;
grant execute on function public.rpc_giris_baslat(text, text, text, int, int, int, int, text, text) to service_role;
grant execute on function public.rpc_giris_bitir(bigint, boolean, text) to service_role;
grant execute on function public.rpc_giris_dogrula(uuid, bigint) to service_role;
grant execute on function public.rpc_oturumlari_kapat(uuid, uuid) to service_role;
grant execute on function public.rpc_sifirlama_isaretle(uuid, text) to service_role;
grant execute on function public.rpc_sifre_degisti(uuid, uuid, text) to service_role;
grant execute on function public.rpc_gece_hesabi_al(date) to service_role;
grant execute on function public.rpc_gece_hesabi_birak(date) to service_role;
grant execute on function public.bulk_set_installment_remaining(jsonb) to service_role;

-- Herkese açık (veri döndürmez)
revoke all on function public.rpc_saglik() from public;
grant execute on function public.rpc_saglik() to anon, authenticated, service_role;

notify pgrst, 'reload schema';
