import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { MalKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { belgeKabulleBittiMi, fasonGkkEpostasi, kabulEpostasi, kabulEpostasiGerekirMi, kabulKayitNo, kararEpostasi, type GkkLotu } from './gkk-epostasi-kurallar.ts';
import { girisGkk } from './servis.ts';

// Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const YAPILDI = 'kalite-merkezi.gkk-yapildi';
const KARAR = 'kalite-merkezi.gkk-karar-bekliyor';

const lot = (ek: Partial<GkkLotu> = {}): GkkLotu => ({
  gkkNo: 'GKK-1', malKabulNo: 'MK-1', siparisNo: 'SIP-1', tedarikciAdi: 'ORN Tedarik', malzemeKod: 'ORN-1', malzemeAd: 'ORN mil', birim: 'adet', partiEtiketi: 'L-1',
  durum: 'kapandi', kabulMiktar: '10', hataliMiktar: '0', karar: null, ncrNo: null, ...ek,
});

describe('KM-EP-1 (4686): giriş kontrolü e-postasının ayrıntısı (saf)', () => {
  const hatali = lot({ gkkNo: 'GKK-2', malzemeKod: 'ORN-2', kabulMiktar: '4', hataliMiktar: '1.5', durum: 'karar_bekliyor' });
  test('kabul haberi: bekleyen lot varken ve hiç kabul yokken gitmez; tek hatalı lotta hatalı haberi yeter', () => {
    assert.equal(kabulEpostasiGerekirMi([]), false);
    assert.equal(kabulEpostasiGerekirMi([lot()]), true);
    assert.equal(kabulEpostasiGerekirMi([lot(), lot({ durum: 'gkk_bekliyor', kabulMiktar: null, hataliMiktar: null })]), false);
    assert.equal(kabulEpostasiGerekirMi([lot(), hatali]), true);
    assert.equal(kabulEpostasiGerekirMi([hatali]), false);
    assert.equal(belgeKabulleBittiMi([lot({ kabulMiktar: '0', hataliMiktar: '3' }), lot({ kabulMiktar: '0', hataliMiktar: '1' })]), false);
  });
  test('hatalı lotlu belge "kabul" diye duyurulmaz; miktarlar lot lot yazılır', () => {
    const a = kabulEpostasi([lot(), hatali], 'ORN Kalite');
    assert.deepEqual([a.varyant, a.sonuc, a.bagliKayit, a.firma, a.islemYapan], ['kismi', 'Bir kısmı hatalı', 'MK-1 · SIP-1', 'ORN Tedarik', 'ORN Kalite']);
    assert.deepEqual(a.kalemler?.satirlar.map((x) => x.hucreler), [['10 adet', '0 adet', 'L-1'], ['4 adet', '1,5 adet', 'L-1']]);
    assert.deepEqual([kabulEpostasi([lot()], null).varyant, kabulKayitNo([lot()], 'MK-1'), kabulKayitNo([lot(), hatali], 'MK-1')], ['kabul', 'GKK-1', 'MK-1']);
  });
  test('karar haberi üç kararı kendi adıyla ve NCR numarasıyla yazar', () => {
    for (const [karar, ad] of [['kabul', 'Olduğu gibi kabul'], ['sartli_kabul', 'Şartlı kabul'], ['red', 'Ret, tedarikçiye iade']] as const) {
      const a = kararEpostasi({ ...hatali, karar, ncrNo: 'NCR-9' }, null);
      assert.deepEqual([a.varyant, a.sonuc, a.bagliKayit], ['karar', ad, 'MK-1 · SIP-1 · NCR-9']);
    }
  });
  test('fason sonucu: bilinmeyen adet sıfır diye yazılmaz', () => {
    const d = { opNo: 30, adimAdi: 'ORN kaplama', firma: 'ORN Fason', parcaNo: 'ORN-P', parcaAd: 'ORN parça', yapan: null };
    assert.deepEqual(fasonGkkEpostasi({ ...d, kabul: 7, sartli: 0, red: 2 }), {
      firma: 'ORN Fason', bagliKayit: 'OP 30 · ORN kaplama', islemYapan: null, sonuc: '2 adet ret',
      kalemler: { basliklar: ['Parça', 'Kabul', 'Şartlı', 'Ret'], satirlar: [{ kod: 'ORN-P', ad: 'ORN parça', hucreler: ['7 adet', '0 adet', '2 adet'] }] },
    });
    assert.equal(fasonGkkEpostasi({ ...d, kabul: 9, sartli: 0, red: 0 }).sonuc, 'Ret yok');
    const bos = fasonGkkEpostasi({ ...d, kabul: null, sartli: null, red: null });
    assert.deepEqual([bos.sonuc, bos.kalemler?.satirlar[0]?.hucreler], [null, ['-', '-', '-']]);
  });
});

interface Cevap<T = unknown> { durum: number; govde: T }
interface Mail { tur: string; kisi: string; kayitNo: string; baslik: string; yol: string | null; ayrinti: Record<string, unknown> & { kalemler: { satirlar: { ad: string; hucreler: string[] }[] } } }

describe('KM-EP-2 (4686): GKK yapıldı ve karar bekliyor e-postası (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  const onceki = { ...process.env };
  const POSTA = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };
  let yonetici = 0, sira = 0, taban = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const kim = (ad: string): number => { const k = kisiler.get(ad); if (k === undefined) throw new Error(`kişi yok: ${ad}`); return k; };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kart(): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ($1, 'hammadde', 'GEP-DNM-', $2, 'aktif', $3, $4, $4, true) RETURNING no`,
      [`gep-dnm-${sira}`, sira, JSON.stringify({ id: `gep-dnm-${sira}`, com: { ad: `ORN-Malzeme ${sira}`, birim: 'adet' } }), yonetici]))!.no;
  }
  async function siparisSatiri(malzemeNo: number, talepEden: number): Promise<number> {
    sira += 1;
    const [t, kl, tk, kt] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'ORN talep', $3, $4, 'siparis_verildi')", [t, 96000 + sira, talepEden, yonetici]);
    await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [kt, malzemeNo]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'ORN kalem', $3)", [t, kl, kt]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, 'ORN-Tedarikci')", [t, tk]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return (await s.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]))!.id;
  }
  // `n` lotlu satın alma mal kabulü; talep eden her lotta aynı kişidir. Satır kimlikleri giriş sırasındadır.
  async function kabulEt(n: number, talepEden = kim('talep_eden')): Promise<{ no: string; id: number; lotlar: number[] }> {
    const kartlar: number[] = [];
    for (let i = 0; i < n; i += 1) kartlar.push(await kart());
    const satirlar = [];
    for (const malzemeId of kartlar) satirlar.push({ malzemeId, miktar: '10', siparisSatirId: await siparisSatiri(malzemeId, talepEden) });
    const c = await istek<MalKabulCevabi>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const lotlar = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1 ORDER BY sira', [c.govde.belge.id])).map((x) => x.id);
    taban = (await o().vt.tek<{ n: number }>('SELECT coalesce(max(id), 0)::int AS n FROM bildirim_kaydi'))!.n;
    return { ...c.govde.belge, lotlar };
  }
  const gkk = async (id: number, kabul: string, hatali: string, ek: object = {}): Promise<void> => {
    const c = await istek('kalite', 'POST', `/kalite-merkezi/giris/${String(id)}/gkk`, { kabul, hatali, ...ek });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const karar = (id: number, k: string) => ({ karar: k, ncrKimlik: `ncr-gep-${String(id)}`, ncrNo: `NCR-GEP-${String(id)}`, ciddiyet: 'Minör', not: 'ORN gizli gerekçe', ...(k === 'red' ? { yenisiBeklenir: true } : {}) });
  const mailler = async (tur: string): Promise<Mail[]> => (await o().sahip.sorgu<Omit<Mail, 'kisi'> & { kisiId: number }>(
    `SELECT q.tur, q.kisi_id AS "kisiId", q.kayit_no AS "kayitNo", q.baslik, q.yol, q.ayrinti FROM bildirim_eposta_kuyrugu q JOIN bildirim_kaydi b ON b.id = q.bildirim_id
      WHERE q.tur = $1 AND b.id > $2 ORDER BY q.id`, [tur, taban])).map(({ kisiId, ...m }) => ({ ...m, kisi: [...kisiler].find(([, id]) => id === kisiId)?.[0] ?? '?' }));
  const alanin = async (kisi: string): Promise<Mail[]> => (await mailler(YAPILDI)).filter((m) => m.kisi === kisi);
  const bildirimAlanlar = async (): Promise<string[]> => (await o().sahip.sorgu<{ k: number }>('SELECT kisi_id AS k FROM bildirim_kaydi WHERE tur = $1 AND id > $2', [YAPILDI, taban]))
    .flatMap(({ k }) => [...kisiler].filter(([, id]) => id === k).map(([ad]) => ad)).sort();
  const gkkNo = async (id: number): Promise<string> => (await o().sahip.tek<{ no: string }>("SELECT gkk_no AS no FROM kalite_merkezi_giris_karari WHERE mal_kabul_satiri_id = $1 AND asama = 'gkk'", [id]))!.no;

  before(async () => {
    ortam = await testVeritabaniKur('km_gkk_epostasi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    for (const [ad, rol] of [['depo', 'depo'], ['depo2', 'depo'], ['kalite', 'kalite'], ['kalite2', 'kalite'], ['satin_alma', 'satin_alma'], ['talep_eden', 'idari_isler'], ['ilgisiz', 'idari_isler']] as const) {
      const r = (await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      kisiler.set(ad, await ortam.vt.tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, yonetici, id, r);
        await rolAl(db, yonetici, id, yon);
        return id;
      }));
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GEP-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'GEP-KRN', 'karantina' FROM stok_konum WHERE kod = 'KABUL'");
    await malKabulAlaniCiz(ortam.vt);
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, yonetici));
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1)", [yonetici]);
    await ortam.sahip.sorgu("INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) VALUES ($2, true, 'hemen', $1), ($3, true, 'hemen', $1), ('stok.gkk-bekliyor', true, 'hemen', $1)", [yonetici, YAPILDI, KARAR]);
    Object.assign(process.env, POSTA);
  });
  after(async () => {
    for (const d of Object.keys(POSTA)) { if (onceki[d] === undefined) delete process.env[d]; else process.env[d] = onceki[d]; }
    await app?.close();
    await ortam?.kaldir();
  });

  test('hepsi kabul: ara lotta haber yok, son lotta satın almaya ve talep edene birer e-posta, depoya yalnız bildirim (221: operatör yetkili e-posta almaz); kontrolü yapan ve ilgisiz kişi almaz', async () => {
    const mk = await kabulEt(2);
    await gkk(mk.lotlar[0]!, '10', '0');
    assert.deepEqual(await mailler(YAPILDI), []);
    await gkk(mk.lotlar[1]!, '10', '0');
    const l = await mailler(YAPILDI);
    assert.deepEqual(l.map((m) => m.kisi).filter((k) => k !== '?').sort(), ['satin_alma', 'talep_eden']);
    assert.deepEqual(await bildirimAlanlar(), ['depo', 'depo2', 'satin_alma', 'talep_eden']);
    const sa = l.find((m) => m.kisi === 'satin_alma')!;
    assert.deepEqual([sa.baslik, sa.kayitNo, sa.yol], ['GKK yapıldı: kabul', mk.no, `/stok/mal-kabul/${String(mk.id)}`]);
    assert.deepEqual(sa.ayrinti.kalemler.satirlar.map((x) => x.hucreler.slice(0, 2)), [['10 adet', '0 adet'], ['10 adet', '0 adet']]);
    assert.equal(l.find((m) => m.kisi === 'talep_eden')!.yol, null, 'Stok Merkezi yetkisi olmayan talep eden açılmayan sayfaya yollanmaz (BIL-67)');
    assert.deepEqual(await mailler(KARAR), []);
  });

  test('tek lotlu kabulde kayıt numarası GKK\'nındır; talep eden satın almacıysa yine tek e-posta alır', async () => {
    const mk = await kabulEt(1, kim('satin_alma'));
    await gkk(mk.lotlar[0]!, '10', '0');
    assert.deepEqual((await alanin('satin_alma')).map((m) => m.kayitNo), [await gkkNo(mk.lotlar[0]!)]);
    assert.deepEqual(await alanin('talep_eden'), []);
  });

  for (const sirali of [['7', '10'], ['10', '7']] as const) {
    test(`karışık belge (${sirali[0] === '7' ? 'hatalı önce' : 'kabul önce'}): hatalı lot anında, belgenin sonucu son lotta "bir kısmı hatalı" diye gider`, async () => {
      const mk = await kabulEt(2);
      for (const [i, kabul] of sirali.entries()) {
        await gkk(mk.lotlar[i]!, kabul, String(10 - Number(kabul)));
        const beklenen = sirali[0] === '7' ? [['GKK yapıldı: hatalı miktar var'], ['GKK yapıldı: hatalı miktar var', 'GKK bitti: bir kısmı hatalı']][i] : [[], ['GKK yapıldı: hatalı miktar var', 'GKK bitti: bir kısmı hatalı']][i];
        assert.deepEqual((await alanin('satin_alma')).map((m) => m.baslik), beklenen);
      }
      const son = (await alanin('satin_alma')).at(-1)!;
      assert.deepEqual(son.ayrinti.kalemler.satirlar.map((x) => x.hucreler.slice(0, 2)), sirali.map((k) => [`${k} adet`, `${String(10 - Number(k))} adet`]));
    });
  }

  test('hatalı lot karar verecek kaliteye görev açar (kontrolü yapana e-posta gitmez); karar verilince görev kapanır, karar haberi gerekçesiz gider', async () => {
    for (const [k, ad] of [['kabul', 'Olduğu gibi kabul'], ['sartli_kabul', 'Şartlı kabul'], ['red', 'Ret, tedarikçiye iade']] as const) {
      const mk = await kabulEt(1);
      const id = mk.lotlar[0]!;
      await gkk(id, '6', '4');
      const bekleyen = (await mailler(KARAR)).filter((m) => m.kisi !== '?');
      assert.deepEqual(bekleyen.map((m) => [m.kisi, m.baslik, m.kayitNo, m.yol]), [['kalite2', 'GKK hatalı, kalite kararı bekliyor', await gkkNo(id), '/kalite-merkezi/giris-kontrolu']]);
      const gorev = () => o().sahip.sorgu<{ acik: boolean; sonuc: string | null; kisi: number | null }>('SELECT yapildi IS NULL AS acik, karar_sonucu AS sonuc, karar_veren_kisi_id AS kisi FROM bildirim_kaydi WHERE tur = $1 AND id > $2 AND kisi_id = $3', [KARAR, taban, kim('kalite2')]);
      assert.deepEqual(await gorev(), [{ acik: true, sonuc: null, kisi: null }]);
      const c = await istek('kalite2', 'POST', `/kalite-merkezi/giris/${String(id)}/karar`, karar(id, k));
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await gorev(), [{ acik: false, sonuc: k === 'red' ? 'reddedildi' : 'onaylandi', kisi: kim('kalite2') }]);
      const l = await alanin('talep_eden');
      assert.deepEqual(l.map((m) => [m.baslik, m.kayitNo]), [['GKK yapıldı: hatalı miktar var', await gkkNo(id)], [`GKK kararı: ${ad}`, await gkkNo(id)]]);
      assert.equal(l[1]!.ayrinti.sonuc, ad);
      assert.doesNotMatch(JSON.stringify(l), /gizli/);
    }
  });

  test('karar aynı işlemde verilirse yalnız karar haberi gider, karar görevi açılmaz', async () => {
    const mk = await kabulEt(1);
    await gkk(mk.lotlar[0]!, '6', '4', { karar: karar(mk.lotlar[0]!, 'red') });
    assert.deepEqual((await alanin('satin_alma')).map((m) => m.baslik), ['GKK kararı: Ret, tedarikçiye iade']);
    assert.deepEqual(await o().sahip.sorgu('SELECT 1 FROM bildirim_kaydi WHERE tur = $1 AND id > $2', [KARAR, taban]), []);
  });

  test('son iki lotun kontrolü aynı anda verilirse kabul haberi yine tam bir kez gider', async () => {
    const mk = await kabulEt(2);
    await Promise.all(mk.lotlar.map((id) => gkk(id, '10', '0')));
    assert.deepEqual((await alanin('satin_alma')).map((m) => m.baslik), ['GKK yapıldı: kabul']);
  });

  test('üç lotun ikisine aynı anda kontrol verilirse GKK bekliyor e-postası açık kalan lota bağlanır, yalnız onu yazar (belge kilidi)', async () => {
    const mk = await kabulEt(3);
    const [a, b, c] = mk.lotlar as [number, number, number];
    const kullanici = await o().vt.tx((db) => kullaniciYukle(db, kim('kalite')));
    const ver = (db: Db, id: number) => girisGkk(db, kullanici!, id, { kabul: '10', hatali: '0', not: null, kontrol: null, karar: null });
    let ikinci: Promise<unknown> = Promise.resolve();
    await o().vt.tx(async (db) => {
      await ver(db, a);
      ikinci = o().vt.tx((db2) => ver(db2, b));
      // İkinci işlem birincinin kilidinde beklerken birinci biter.
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      for (let i = 0; i < 100; i += 1) {
        if ((await o().sahip.sorgu('SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))', [pid])).length > 0) return;
        await new Promise((r) => { setTimeout(r, 50); });
      }
      assert.fail('ikinci işlem beklemedi');
    });
    await ikinci;
    const l = await o().sahip.sorgu<{ kaynak: string; acik: boolean; kalem: number }>(
      `SELECT b.tekil_anahtar AS kaynak, b.yapildi IS NULL AS acik, jsonb_array_length(q.ayrinti->'kalemler'->'satirlar') AS kalem FROM bildirim_eposta_kuyrugu q
         JOIN bildirim_kaydi b ON b.id = q.bildirim_id WHERE q.tur = 'stok.gkk-bekliyor' AND q.kayit_no = $1 AND q.kisi_id = $2`, [mk.no, kim('kalite2')]);
    assert.deepEqual(l, [{ kaynak: `stok.gkk-bekliyor:mal-kabul-satiri:${String(c)}`, acik: true, kalem: 1 }]);
  });

  test('biten lotun e-postası, alıcının arşivlediği göreve bağlanmaz', async () => {
    const mk = await kabulEt(2);
    const kaynak = (id: number) => `stok.gkk-bekliyor:mal-kabul-satiri:${String(id)}`;
    await o().sahip.sorgu('UPDATE bildirim_kaydi SET okundu = now(), arsivlendi = now() WHERE tekil_anahtar = $1 AND kisi_id = $2', [kaynak(mk.lotlar[1]!), kim('kalite2')]);
    const bagli = () => o().sahip.sorgu<{ kaynak: string }>(
      `SELECT b.tekil_anahtar AS kaynak FROM bildirim_eposta_kuyrugu q JOIN bildirim_kaydi b ON b.id = q.bildirim_id
        WHERE q.tur = 'stok.gkk-bekliyor' AND q.kayit_no = $1 AND q.kisi_id = $2`, [mk.no, kim('kalite2')]);
    assert.deepEqual(await bagli(), [{ kaynak: kaynak(mk.lotlar[0]!) }]);
    await gkk(mk.lotlar[0]!, '10', '0');
    assert.deepEqual(await bagli(), [{ kaynak: kaynak(mk.lotlar[0]!) }]);
  });

  test('siparişsiz girişte talep eden yoktur; haber türün alıcılarına gider', async () => {
    const malzemeId = await kart();
    const c = await istek<MalKabulCevabi>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar: '3' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    taban = (await o().vt.tek<{ n: number }>('SELECT max(id)::int AS n FROM bildirim_kaydi'))!.n;
    await gkk((await o().sahip.tek<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE malzeme_id = $1', [malzemeId]))!.id, '3', '0');
    assert.deepEqual((await mailler(YAPILDI)).map((m) => m.kisi).filter((k) => k !== '?').sort(), ['satin_alma']);
    assert.deepEqual(await bildirimAlanlar(), ['depo', 'depo2', 'satin_alma']);
    assert.equal((await alanin('satin_alma'))[0]!.ayrinti.firma, undefined);
  });
});
