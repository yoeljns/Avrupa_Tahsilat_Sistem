-- ============================================================================
-- 0014_sorumlu_toplu.sql — SORUMLULARIN TOPLU ATANMASI ("Listeden ata")
--
--   * rpc_sorumlu_toplu_ata(p_atamalar, p_actor_id, p_actor_email): onaylanan listeyi TEK işlemde
--     yazar; firma başına bir denetim kaydı düşer (SORUMLU_ATAMA, eski → yeni, sebep "Toplu atama
--     (liste)"). Yalnız servis rolü çağırır (uç: /api/admin/sorumlu/toplu).
--       p_atamalar : [{ "firm_id": uuid, "email": text, "eski": text | null }, …]  en çok 1000
--                    "eski" = kullanıcının önizlemede gördüğü şimdiki sorumlu
--       yanıt      : { ok: true,  degisen, ayni }
--                    { ok: false, neden: 'firma_yok',      firmalar: [uuid] }
--                    { ok: false, neden: 'hedef_gecersiz', epostalar: [text] }
--                    { ok: false, neden: 'veri_degisti',   firmalar: [uuid] }
--     Ya HEPSİ yazılır ya HİÇBİRİ: bir satır bile tutmazsa neden döner, hiçbir firma değişmez.
--     Hedef yalnız AKTİF pazarlamacı hesabıdır. Aynı liste ikinci kez gelirse değişiklik 0'dır
--     (sorumlusu zaten hedef olan firma, "eski" ne olursa olsun, değişmemiş sayılır).
--
--   * sorumlu_eposta_duzle(text) + firms üzerinde tetikleyici: sorumlu e-postası hangi yoldan
--     yazılırsa yazılsın baştaki / sondaki boşluk atılır, harfler küçülür, boş metin NULL olur.
--     NEDEN: görünürlük kuralı (my_firm_ids, 0011) boşluk kırpmadan karşılaştırır; boşluklu bir
--     kayıt firmayı sorumlusundan sessizce gizlerdi. Tetikleyici hiçbir yazmayı REDDETMEZ.
--     Var olan kayıtlara dokunulmaz (toplu düzeltme yok).
--
-- GERİ UYUM: rpc_sorumlu_ata (0009) imzası ve davranışıyla aynen durur; önceki uygulama sürümü bu
-- göçten sonra da çalışır. Tablo, kolon ve politika değişmez.
--
-- GERİ ALMA (gerekirse, elle; atanmış sorumlular kalır):
--   drop trigger if exists firms_sorumlu_duzle on public.firms;
--   drop function if exists public.firms_sorumlu_duzle();
--   drop function if exists public.rpc_sorumlu_toplu_ata(jsonb, uuid, text);
--   drop function if exists public.sorumlu_eposta_duzle(text);
--   notify pgrst, 'reload schema';
--
-- SIRA: bu göç, onu kullanan uygulama sürümünden ÖNCE uygulanır.
-- 0011_guvenlik.sql'den SONRA çalıştırın (0012 ve 0013'ten bağımsızdır). İdempotenttir.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Sorumlu e-postası tek biçimde yazılır
-- ---------------------------------------------------------------------------
create or replace function public.sorumlu_eposta_duzle(p_eposta text)
returns text
language sql immutable
set search_path = public, pg_temp
as $$
  -- chr(160): Excel'den kopyalanan metinde sık rastlanan bölünemez boşluk
  select nullif(lower(btrim(p_eposta, E' \t\r\n' || chr(160))), '');
$$;

comment on function public.sorumlu_eposta_duzle(text) is
  'Sorumlu e-postasının saklanan biçimi: kenar boşluğu yok, küçük harf, boşsa NULL.';

create or replace function public.firms_sorumlu_duzle()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- sorumlu_eposta_duzle ile AYNI ifade; fonksiyon bilerek çağrılmaz: firms'e yazan rolün onu
  -- çalıştırma izni olmasaydı yazması reddedilirdi (eşitliği sorumluToplu.int.test.ts sınar)
  new.pazarlamaci_email := nullif(lower(btrim(new.pazarlamaci_email, E' \t\r\n' || chr(160))), '');
  return new;
end $$;

comment on function public.firms_sorumlu_duzle() is
  'firms tetikleyicisi: pazarlamaci_email saklanan biçimde yazılır (bkz. sorumlu_eposta_duzle).';

drop trigger if exists firms_sorumlu_duzle on public.firms;
create trigger firms_sorumlu_duzle
  before insert or update of pazarlamaci_email on public.firms
  for each row execute function public.firms_sorumlu_duzle();

-- ---------------------------------------------------------------------------
-- 2) Toplu atama
-- ---------------------------------------------------------------------------
create or replace function public.rpc_sorumlu_toplu_ata(
  p_atamalar jsonb,
  p_actor_id uuid,
  p_actor_email text
)
returns jsonb
language plpgsql volatile
set search_path = public, pg_temp
as $$
declare
  v_firma uuid[];
  v_hedef text[];
  v_eski text[];
  v_liste jsonb;
  v_degisen int;
begin
  perform public.yalniz_servis();

  if jsonb_typeof(p_atamalar) is distinct from 'array' or jsonb_array_length(p_atamalar) not between 1 and 1000 then
    raise exception 'rpc_sorumlu_toplu_ata: 1 ile 1000 arasında atama beklenir' using errcode = '22023';
  end if;
  select array_agg(a.firm_id order by a.firm_id), array_agg(a.hedef order by a.firm_id), array_agg(a.eski order by a.firm_id)
  into v_firma, v_hedef, v_eski
  from (
    select (e ->> 'firm_id')::uuid as firm_id,
           public.sorumlu_eposta_duzle(e ->> 'email') as hedef,
           public.sorumlu_eposta_duzle(e ->> 'eski') as eski
    from jsonb_array_elements(p_atamalar) e) a;
  if array_position(v_firma, null) is not null or array_position(v_hedef, null) is not null then
    raise exception 'rpc_sorumlu_toplu_ata: her atamada firm_id ve email gerekir' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(v_firma) x) <> cardinality(v_firma) then
    raise exception 'rpc_sorumlu_toplu_ata: aynı firma birden çok kez geçiyor' using errcode = '22023';
  end if;

  -- Denetimler ile yazma arasında kimse değiştiremesin. Kilit sırası kimliğe göredir: iki toplu atama
  -- birbirini kilitlemez. "no key": o sırada irsaliye / ödeme ekleyen işlem (yabancı anahtar kilidi) beklenmez.
  perform 1 from public.firms f where f.id = any (v_firma) order by f.id for no key update;

  select jsonb_agg(u.firm_id) into v_liste
  from unnest(v_firma) u(firm_id)
  where not exists (select 1 from public.firms f where f.id = u.firm_id);
  if v_liste is not null then
    return jsonb_build_object('ok', false, 'neden', 'firma_yok', 'firmalar', v_liste);
  end if;

  select jsonb_agg(distinct h.email) into v_liste
  from unnest(v_hedef) h(email)
  where not exists (
    select 1 from public.profiles p
    where public.sorumlu_eposta_duzle(p.email) = h.email and p.is_active and p.role = 'pazarlamaci');
  if v_liste is not null then
    return jsonb_build_object('ok', false, 'neden', 'hedef_gecersiz', 'epostalar', v_liste);
  end if;

  select jsonb_agg(u.firm_id) into v_liste
  from unnest(v_firma, v_hedef, v_eski) u(firm_id, hedef, eski)
  join public.firms f on f.id = u.firm_id
  where public.sorumlu_eposta_duzle(f.pazarlamaci_email) is distinct from u.eski
    and public.sorumlu_eposta_duzle(f.pazarlamaci_email) is distinct from u.hedef;
  if v_liste is not null then
    return jsonb_build_object('ok', false, 'neden', 'veri_degisti', 'firmalar', v_liste);
  end if;

  with degisecek as (
    select f.id, f.code_norm, public.sorumlu_eposta_duzle(f.pazarlamaci_email) as onceki, u.hedef
    from unnest(v_firma, v_hedef) u(firm_id, hedef)
    join public.firms f on f.id = u.firm_id
    where public.sorumlu_eposta_duzle(f.pazarlamaci_email) is distinct from u.hedef),
  guncel as (
    update public.firms f
    set pazarlamaci_email = d.hedef, updated_at = now()
    from degisecek d
    where f.id = d.id
    returning f.id),
  kayit as (
    insert into public.audit_log (actor_id, actor_email, entity_type, entity_id, action, field, old_value, new_value, reason)
    select p_actor_id, p_actor_email, 'firma', d.code_norm, 'SORUMLU_ATAMA', 'sorumlu',
           to_jsonb(d.onceki), to_jsonb(d.hedef), 'Toplu atama (liste)'
    from degisecek d
    returning 1)
  select (select count(*) from guncel)::int into v_degisen from (select count(*) from kayit) k;

  return jsonb_build_object('ok', true, 'degisen', v_degisen, 'ayni', cardinality(v_firma) - v_degisen);
end $$;

comment on function public.rpc_sorumlu_toplu_ata(jsonb, uuid, text) is
  'Onaylanan sorumlu listesini tek işlemde yazar (ya hepsi ya hiçbiri) ve firma başına denetim kaydı düşer. Yalnız servis rolü.';

-- ---------------------------------------------------------------------------
-- 3) Yetkiler: hepsi yalnız servis rolüne açık
-- ---------------------------------------------------------------------------
revoke all on function public.sorumlu_eposta_duzle(text) from public, anon, authenticated;
revoke all on function public.firms_sorumlu_duzle() from public, anon, authenticated;
revoke all on function public.rpc_sorumlu_toplu_ata(jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.sorumlu_eposta_duzle(text) to service_role;
grant execute on function public.rpc_sorumlu_toplu_ata(jsonb, uuid, text) to service_role;

notify pgrst, 'reload schema';
