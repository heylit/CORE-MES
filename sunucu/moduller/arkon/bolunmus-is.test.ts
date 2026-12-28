import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { uygulamaSecenekleri } from '../../uygulama-secenekleri.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { PARCA_OTEKI_CALISIYOR, PARCA_OTEKILER_BITMEDI, ZATEN_CALISIYOR } from './kurallar.ts';
import {
  acikDuruslar, durusNedeniniDuzelt, emirBaslat, emirBitir, emirDevam, emirDuraklat, emirDurdur, emirSayim, istasyonDurusSureleri, katil, makineDuruslari, payIcinMakineyiBirak, payIlerlemeleri, payYerleriDegisirken,
  plansizDurusAraliklari, uretimEmriAc,
} from '../uretim-emirleri/disari.ts';
import * as sorgular from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
const OPERATOR_ISLEMLERI = ['arkon.operator', 'sayfa.kuyruk', 'sayfa.uretim-terminali', 'terminal.uret', 'stok.istek'];
interface Yer { istasyonId: number; kod: string; makineId: number }

// 5438: bir operasyon planda paylara bölünür; her pay kendi makinesinde, kendi kişisiyle çalışır. Kayıtlar terminalin ucundan gelir.
describe('bölünmüş işin payları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  const kisiler: { k: Kullanici; cerez: string }[] = [];
  let [projeId, tipId, merkez, baskaMerkez] = [0, 0, 0, 0];
  let sira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);

  async function kisiKur(kullaniciAdi: string, islemler: readonly string[]): Promise<Kullanici> {
    const yoneticiRolu = await ekle("SELECT id FROM rol WHERE kod = 'yonetici'");
    const rol = await ekle('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol, islemler]);
    return tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonetici.id, id, rol);
      await rolAl(db, yonetici.id, id, yoneticiRolu);
      return (await kullaniciYukle(db, id))!;
    });
  }
  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0]!;
  }
  async function yerKur(isMerkeziId = merkez): Promise<Yer> {
    const kod = `BLN${String((sira += 1))}`;
    const istasyonId = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [kod, `ORN ${kod}`, isMerkeziId]);
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', 'ORN istasyon', $1::int FROM stok_depo WHERE kod = 'ANA'
      ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [istasyonId]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [yonetici.id, istasyonId]);
    return { istasyonId, kod, makineId: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`${kod}-M`, 'ORN tezgah', istasyonId]) };
  }
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'BLN-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [`bln-${String(sira)}`, tur, sira, JSON.stringify({ id: `bln-${String(sira)}`, com: { ad: `ORN kart ${String(sira)}`, birim: 'adet' } }), yonetici.id]);
  }
  async function emirAc(y: Yer): Promise<{ id: number; ie: number; hammadde: number }> {
    const [urun, hammadde] = [await kart('mamul'), await kart('hammadde')];
    const revizyon = await ekle("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [urun, yonetici.id]);
    await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 10, $2)', [urun, revizyon]);
    const adim = await ekle("INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, 10, 1, $3, 'Adım 10') RETURNING id", [revizyon, urun, tipId]);
    await o().sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) VALUES ($1, $2, 1)', [adim, hammadde]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [revizyon, yonetici.id]);
    const c = await tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: urun, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, projeId,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 10', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: y.makineId }, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null,
        bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hammadde, miktar: '1' }],
      }],
    }));
    await yayinla(`tmi-ie-${String(c.isEmriIdleri[0])}`);
    return { id: c.uretimEmriId, ie: c.isEmriIdleri[0]!, hammadde };
  }
  const yayinla = (kimlik: string) => tx((db) => sorgular.belgeYaz(db, 'pkgs', kimlik, { id: kimlik, status: 'published', version: 1, publishedAt: 1764500000000 }, 1, yonetici.id));

  type Pay = { adet: number; m?: number; kisi?: number };
  interface Kur { paylar?: Pay[]; ayri?: boolean; bMerkez?: number }
  // M1 ve M2 aynı istasyondadır; `ayri` verilince M2 kendi istasyonundadır. M3 M1'in istasyonunda, hiçbir payın değildir.
  async function isKur({ paylar = [{ adet: 5, m: 0 }, { adet: 5, m: 1 }], ayri = false, bMerkez }: Kur = {}) {
    const a = await yerKur(), b = ayri ? await yerKur(bMerkez) : null;
    const ek = (ad: string) => ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'ORN tezgah', $2) RETURNING id", [`${a.kod}-${ad}`, a.istasyonId]);
    const makineler = [{ id: a.makineId, kod: `${a.kod}-M`, istasyon: a.kod }, b === null ? { id: await ek('N'), kod: `${a.kod}-N`, istasyon: a.kod } : { id: b.makineId, kod: `${b.kod}-M`, istasyon: b.kod },
      { id: await ek('O'), kod: `${a.kod}-O`, istasyon: a.kod }];
    for (const k of kisiler) for (const y of [a, b]) if (y !== null) await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [k.k.id, y.istasyonId]);
    const e = await emirAc(a);
    await o().sahip.sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '1 hour', $3)", [e.ie, a.makineId, yonetici.id]);
    for (const [i, p] of paylar.entries()) {
      await o().sahip.sorgu(`INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, kisi_id, baslangic, bitis) VALUES ($1, $2, $3, $4, $5, now(), now() + interval '1 hour')`,
        [e.ie, i + 1, p.adet, p.m === undefined ? null : makineler[p.m]!.id, p.kisi === undefined ? null : kisiler[p.kisi]!.k.id]);
      await yayinla(`tmi-ie-${String(e.ie)}-p${String(i + 1)}`);
    }
    for (const y of [a, b]) if (y !== null) await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, '10', now() FROM stok_konum WHERE istasyon_id = $2 AND tur = 'istasyon'", [e.hammadde, y.istasyonId]);
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [e.id]))!.no;
    const satir = (pay: number, ek2: object) => {
      const m = makineler[paylar[pay - 1]?.m ?? 0]!;
      return { cid: randomUUID(), at: Date.now(), machine: m.istasyon, mc: m.kod, orderNo: no, pkgId: `tmi-ie-${String(e.ie)}-p${String(pay)}`, ...ek2 };
    };
    const gonder = async (kisi: number, tur: 'events' | 'counts', satirlar: object[]) => {
      const c = await app.inject({ method: 'POST', url: `/api/arkon/kayitlar/${tur}/ekle`, headers: { cookie: kisiler[kisi]!.cerez, 'istek-kimligi': randomUUID() }, payload: { satirlar, kaynak: 'bln' } });
      return { durum: c.statusCode, metin: c.body, ret: c.statusCode === 200 ? c.json<{ reddedilen: Ret[] }>().reddedilen : [] };
    };
    const olay = async (kisi: number, pay: number, state: string, ek2: { mcs?: string[]; reason?: string } = {}) => {
      const s = satir(pay, { state, ...(state === 'stopped' ? { reason: 'BLN-D' } : {}), ...ek2 });
      const c = await gonder(kisi, 'events', [s]);
      assert.equal(c.durum, 200, c.metin);
      const y = await o().sahip.tek<{ sonuc: string; neden: string | null }>('SELECT y.sonuc, y.neden FROM arkon_tmi_yansima y JOIN arkon_kayit k ON k.id = y.kayit_id WHERE k.cid = $1 ORDER BY y.id DESC LIMIT 1', [s.cid]);
      return { cid: s.cid, sonuc: y?.sonuc, neden: y?.neden, ret: c.ret[0] };
    };
    const yaz = async (kisi: number, pay: number, state: string, ek2 = {}) => {
      const r = await olay(kisi, pay, state, ek2);
      assert.deepEqual([r.sonuc, r.ret], ['yazildi', undefined], `${String(pay)}. pay ${state}: ${String(r.neden)}`);
    };
    const say = async (kisi: number, pay: number, delta: number, kind = 'good') => {
      const c = await gonder(kisi, 'counts', [satir(pay, { kind, delta, ...(kind === 'scrap' ? { reason: 'BLN-H' } : {}) })]);
      assert.deepEqual([c.durum, c.ret], [200, []], c.metin);
    };
    const ad = (id: number | null) => (id === null ? '-' : `M${String(makineler.findIndex((m) => m.id === id) + 1)}`);
    const kn = (id: number) => `k${String(kisiler.findIndex((x) => x.k.id === id) + 1)}`;
    const hal = async () => {
      const d = (await o().sahip.tek<{ adim: string; emir: string }>('SELECT i.durum AS adim, u.durum AS emir FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id WHERE i.id = $1', [e.ie]))!;
      const kul = await o().sahip.sorgu<{ m: number | null; k: number }>('SELECT makine_id AS m, kisi_id AS k FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND bitis IS NULL ORDER BY makine_id', [e.ie]);
      const kat = await o().sahip.sorgu<{ k: number }>('SELECT kisi_id AS k FROM uretim_emirleri_katilim WHERE is_emri_id = $1 AND cikis IS NULL ORDER BY kisi_id', [e.ie]);
      return { adim: d.adim, emir: d.emir, acik: kul.map((x) => `${ad(x.m)} ${kn(x.k)}`), calisan: kat.map((x) => kn(x.k)) };
    };
    const sayimlar = async (tur = 'saglam') => Object.fromEntries((await o().sahip.sorgu<{ m: number | null; n: number }>(
      'SELECT makine_id AS m, sum(adet)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = $2 GROUP BY 1 ORDER BY 1', [e.ie, tur])).map((x) => [ad(x.m), x.n]));
    const olaylar = async () => (await o().sahip.sorgu<{ x: string }>('SELECT olay AS x FROM uretim_olayi WHERE is_emri_id = $1 ORDER BY id', [e.ie])).map((x) => x.x);
    return { ...e, a, b, makineler, satir, gonder, olay, yaz, say, ad, hal, sayimlar, olaylar };
  }
  interface Ret { cid: string; ileti: string; tmiDurum?: string; makineDolu?: { doluOlan: { kullanimId: number } }; calismaDevral?: { adlar: string[] } }
  const devral = async (kisi: number, yol: 'makine-devral' | 'calisma-devral', govde: object) => {
    const c = await app.inject({ method: 'POST', url: `/api/arkon/${yol}`, headers: { cookie: kisiler[kisi]!.cerez, 'istek-kimligi': randomUUID() }, payload: govde });
    return { durum: c.statusCode, metin: c.body };
  };

  const ekipKur = async (y: Yer, kisi: number): Promise<void> => {
    const ekip = await ekle("INSERT INTO ekip (kod, ad, istasyon_id) VALUES ($1, 'ORN ekip', $2) RETURNING id", [`${y.kod}-E`, y.istasyonId]);
    await o().sahip.sorgu('INSERT INTO ekip_uye (ekip_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date, 10)', [ekip, kisiler[kisi]!.k.id]);
  };

  before(async () => {
    ortam = await testVeritabaniKur('arkon_bolunmus_is');
    const { vt, ayar, sahip } = ortam;
    yonetici = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }))))!;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('BLN-', 0)");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.BLN', 'ORN proje', $1) RETURNING id", [yonetici.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('BLN', 'ORN tip', 'TAL') RETURNING id");
    merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('BLNM', 'ORN merkez') RETURNING id");
    baskaMerkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('BLNN', 'ORN merkez 2') RETURNING id");
    await sahip.sorgu("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('BLN-D', 'ORN takım bekliyor', 'plansiz', 901)");
    await sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('BLN-H', 'ORN ölçü', 902)");
    app = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
    for (const ad of ['birinci', 'ikinci', 'ucuncu']) kisiler.push({ k: await kisiKur(ad, OPERATOR_ISLEMLERI), cerez: await giris(ad) });
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  for (const secili of [false, true]) test(`tek pay çalışır: ${secili ? 'seçilen' : 'seçilmeyen'} makine payındır; duraklayan pay aynı makinede sürer`, async () => {
    const e = await isKur();
    await e.yaz(1, 2, 'running', secili ? { mcs: [e.makineler[1]!.kod] } : {});
    await e.say(1, 2, 2);
    assert.deepEqual(await e.hal(), { adim: 'calisiyor', emir: 'basladi', acik: ['M2 k2'], calisan: ['k2'] });
    await e.yaz(1, 2, 'paused');
    await e.yaz(1, 2, 'running');
    assert.deepEqual([(await e.hal()).acik, await e.sayimlar()], [['M2 k2'], { M2: 2 }]);
    await e.yaz(1, 2, 'paused');
    await e.yaz(0, 1, 'running');
    assert.deepEqual((await e.hal()).acik, ['M1 k1'], 'sıra birinci paya geçince son durulan makine değil payınki');
  });

  for (const iki of [true, false]) test(`iki pay birlikte, ${iki ? 'iki kişi' : 'tek kişi'}: kullanım ve sayım kendi makinesinde; biri durunca öteki sürer, son pay adımı 10/10 bitirir`, async () => {
    const e = await isKur(), k2 = iki ? 1 : 0, ad2 = iki ? 'k2' : 'k1', ikisi = iki ? ['k1', 'k2'] : ['k1'];
    await e.yaz(0, 1, 'running');
    await e.yaz(k2, 2, 'running');
    await e.say(0, 1, 3);
    await e.say(k2, 2, 2);
    const birlikte = { adim: 'calisiyor', emir: 'basladi', acik: ['M1 k1', `M2 ${ad2}`], calisan: ikisi };
    assert.deepEqual([await e.hal(), await e.sayimlar(), await e.olaylar()], [birlikte, { M1: 3, M2: 2 }, []]);
    await e.yaz(k2, 2, 'paused');
    assert.deepEqual(await e.hal(), { ...birlikte, acik: ['M1 k1'], calisan: ['k1'] });
    await e.say(k2, 2, 1);
    await e.yaz(k2, 2, 'running');
    await e.yaz(k2, 2, 'stopped');
    assert.deepEqual((await e.hal()).acik, ['M1 k1']);
    await e.yaz(k2, 2, 'running');
    await e.yaz(k2, 2, 'queued');
    assert.deepEqual((await e.hal()).acik, ['M1 k1']);
    await e.yaz(k2, 2, 'running');
    assert.deepEqual([await e.hal(), await e.olaylar()], [birlikte, []], 'adımın olayı yok: hiç durmadı');
    await e.say(0, 1, 2);
    await e.yaz(0, 1, 'done');
    assert.deepEqual(await e.hal(), { ...birlikte, acik: [`M2 ${ad2}`], calisan: [ad2] });
    await e.yaz(k2, 2, 'paused');
    await e.yaz(k2, 2, 'running');
    await e.say(k2, 2, 2);
    await e.yaz(k2, 2, 'done');
    assert.deepEqual([await e.hal(), await e.sayimlar()], [{ adim: 'tamam', emir: 'bitti', acik: [], calisan: [] }, { M1: 5, M2: 5 }]);
    assert.deepEqual((await tx((db) => payIlerlemeleri(db, [e.ie]))).get(e.ie)?.map((p) => [e.ad(p.makineId), p.sayilan]), [['M1', 5], ['M2', 5]], 'planın ve canlı ekranın okuduğu');
  });

  test('hurda ve eksi düzeltme payın makinesine; hiç açılmamış makineye sayım yazılmaz, bugünkü kural kalır', async () => {
    const e = await isKur();
    await e.yaz(0, 1, 'running');
    await e.say(1, 2, 1);
    assert.deepEqual(await e.sayimlar(), { M1: 1 }, 'ikinci pay hiç başlamadı');
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, 3);
    await e.say(1, 2, 1, 'scrap');
    await e.yaz(1, 2, 'paused');
    await e.say(1, 2, -1);
    assert.deepEqual([await e.sayimlar(), await e.sayimlar('hurda')], [{ M1: 1, M2: 2 }, { M2: 1 }]);
  });

  for (const oteki of ['başlamamış', 'duraklamış', 'duruşta'] as const) test(`biten pay adımı yarım adetle bitirmez: öteki pay ${oteki}`, async () => {
    const e = await isKur();
    if (oteki !== 'başlamamış') {
      await e.yaz(1, 2, 'running');
      await e.say(1, 2, 1);
      await e.yaz(1, 2, oteki === 'duruşta' ? 'stopped' : 'paused');
    }
    await e.yaz(0, 1, 'running');
    await e.say(0, 1, 5);
    await e.yaz(0, 1, 'done');
    assert.deepEqual(await e.hal(), { adim: 'calisiyor', emir: 'basladi', acik: [], calisan: [] });
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, oteki === 'başlamamış' ? 5 : 4);
    await e.yaz(1, 2, 'done');
    assert.deepEqual([await e.hal(), await e.sayimlar()], [{ adim: 'tamam', emir: 'bitti', acik: [], calisan: [] }, { M1: 5, M2: 5 }]);
  });

  test('duraklamış pay bitirilince ret yok, adım duraklamış kalır; plan bölmeyi kaldırırsa kalan bütün paketten sayılıp bitirilir', async () => {
    const e = await isKur();
    await e.yaz(0, 1, 'running');
    await e.say(0, 1, 5);
    await e.yaz(0, 1, 'paused');
    const r = await e.olay(0, 1, 'done');
    assert.deepEqual([r.sonuc, r.neden, r.ret, (await e.hal()).adim], ['eslenemedi', PARCA_OTEKILER_BITMEDI, undefined, 'calisiyor']);
    await o().sahip.sorgu('DELETE FROM plan_yerlesim_parcasi WHERE is_emri_id = $1', [e.ie]);
    const butun = (ek: object) => ({ ...e.satir(1, ek), pkgId: `tmi-ie-${String(e.ie)}` });
    for (const [tur, s] of [['events', { state: 'running' }], ['counts', { kind: 'good', delta: 5 }], ['events', { state: 'done' }]] as const) {
      const c = await e.gonder(1, tur, [butun(s)]);
      assert.deepEqual([c.durum, c.ret], [200, []], c.metin);
    }
    assert.deepEqual([(await e.hal()).adim, await e.sayimlar()], ['tamam', { M1: 10 }]);
  });

  test('başlatması reddedilen pay ötekini durdurmaz; sonra makineyi devralarak girer, durdurulan iş durur', async () => {
    const e = await isKur(), dolu = await emirAc(e.a);
    const baska = async (state: string) => {
      const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [dolu.id]))!.no;
      const c = await e.gonder(2, 'events', [{ ...e.satir(1, { state }), orderNo: no, pkgId: `tmi-ie-${String(dolu.ie)}` }]);
      assert.deepEqual([c.durum, c.ret], [200, []], c.metin);
    };
    await baska('running');
    const r = await e.olay(0, 1, 'running');
    assert.deepEqual([r.sonuc, r.ret?.tmiDurum, r.ret?.makineDolu !== undefined], ['reddedildi', 'queued', true]);
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, 2);
    const r2 = await e.olay(0, 1, 'running');
    assert.deepEqual([r2.sonuc, r2.ret?.tmiDurum, (await e.hal()).acik], ['reddedildi', 'queued', ['M2 k2']]);
    await e.yaz(1, 2, 'paused');
    assert.deepEqual((await e.hal()).acik, [], 'reddedilen pay çalışıyor sayılmaz, adım durur');
    await e.yaz(1, 2, 'running');
    const r3 = await e.olay(0, 1, 'running');
    const d = await devral(0, 'makine-devral', { emirId: e.id, isEmriId: e.ie, kullanimId: r3.ret!.makineDolu!.doluOlan.kullanimId, cid: r3.cid });
    assert.equal(d.durum, 200, d.metin);
    await e.say(0, 1, 1);
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).calisan, await e.sayimlar(), await e.olaylar()], [['M1 k1', 'M2 k2'], ['k1', 'k2'], { M1: 1, M2: 2 }, ['duraklat', 'devam']]);
    const duran = await o().sahip.sorgu<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND bitis IS NULL', [dolu.ie]);
    assert.equal(duran[0]!.n, 0);
    await e.yaz(1, 2, 'paused');
    assert.deepEqual((await e.hal()).acik, ['M1 k1'], 'devralan pay artık çalışıyor sayılır');
  });

  test('başka iş çalışan payın makinesini devralır: yalnız o pay ve kişisi çıkar, öteki pay sürer', async () => {
    const e = await isKur(), baska = await emirAc({ ...e.a, makineId: e.makineler[1]!.id });
    await e.yaz(0, 1, 'running');
    await e.yaz(1, 2, 'running');
    const kullanim = await ekle('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND makine_id = $2 AND bitis IS NULL', [e.ie, e.makineler[1]!.id]);
    const d = await devral(2, 'makine-devral', { emirId: baska.id, isEmriId: baska.ie, kullanimId: kullanim });
    assert.equal(d.durum, 200, d.metin);
    assert.deepEqual([await e.hal(), await e.olaylar()], [{ adim: 'calisiyor', emir: 'basladi', acik: ['M1 k1'], calisan: ['k1'] }, []]);
    await e.yaz(0, 1, 'paused');
    assert.deepEqual([(await e.hal()).acik, await e.olaylar()], [[], ['duraklat']]);
  });

  test('payı yalnız çalıştıran durdurur; başkası yalnız o payı devralır, öteki pay değişmez', async () => {
    const e = await isKur();
    await ekipKur(e.a, 2);
    await e.yaz(0, 1, 'running');
    await e.yaz(1, 2, 'running');
    const dur = await e.olay(2, 2, 'paused');
    assert.deepEqual([dur.sonuc, dur.ret?.tmiDurum, (await e.hal()).acik], ['reddedildi', 'running', ['M1 k1', 'M2 k2']]);
    assert.match(dur.neden ?? '', /ORN ikinci çalışıyor/);
    const r = await e.olay(2, 2, 'running');
    assert.deepEqual([r.sonuc, r.ret?.calismaDevral?.adlar], ['reddedildi', ['ORN ikinci']]);
    const d = await devral(2, 'calisma-devral', { emirId: e.id, isEmriId: e.ie, cid: r.cid });
    assert.equal(d.durum, 200, d.metin);
    assert.deepEqual(await e.hal(), { adim: 'calisiyor', emir: 'basladi', acik: ['M1 k1', 'M2 k3'], calisan: ['k1', 'k3'] });
    await e.yaz(2, 2, 'paused');
    assert.deepEqual((await e.hal()).acik, ['M1 k1']);
  });

  test('makineler ayrı istasyonda: payın istasyonuna izin aranır, olay ve stok adımın istasyonunda kalır', async () => {
    const e = await isKur({ ayri: true, bMerkez: baskaMerkez });
    const [bir, iki] = [kisiler[0]!.k.id, kisiler[1]!.k.id];
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2), ($3, $4)', [bir, merkez, iki, baskaMerkez]);
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE (kisi_id = $1 AND istasyon_id = $2) OR (kisi_id = $3 AND istasyon_id = $4)', [bir, e.b!.istasyonId, iki, e.a.istasyonId]);
    try {
      await e.yaz(0, 1, 'running');
      await e.yaz(1, 2, 'running');
      await e.say(1, 2, 2);
      await e.yaz(1, 2, 'paused');
      await e.say(1, 2, 1);
      const izinsiz = await e.gonder(0, 'events', [e.satir(2, { state: 'running' })]);
      assert.equal(izinsiz.durum, 403, izinsiz.metin);
      assert.deepEqual([(await e.hal()).acik, await e.sayimlar()], [['M1 k1'], { M2: 3 }]);
      const yerler = await o().sahip.sorgu<{ i: number }>('SELECT DISTINCT istasyon_id AS i FROM uretim_sayimi WHERE is_emri_id = $1', [e.ie]);
      assert.deepEqual(yerler.map((y) => y.i), [e.a.istasyonId]);
      const kalan = await o().sahip.sorgu<{ i: number; q: number }>(
        "SELECT k.istasyon_id AS i, b.miktar::int AS q FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.istasyon_id IS NOT NULL ORDER BY k.istasyon_id", [e.hammadde]);
      assert.deepEqual(kalan, [{ i: e.a.istasyonId, q: 7 }, { i: e.b!.istasyonId, q: 10 }]);
    } finally { await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = ANY($1::int[])', [[bir, iki]]); }
  });

  test('iki pay aynı anda başlar ve biter: tek başlatma kaydı, iki kullanım; son işlenen adımı bitirir', async () => {
    const e = await isKur();
    await Promise.all([e.yaz(0, 1, 'running'), e.yaz(1, 2, 'running')]);
    assert.deepEqual((await e.hal()).acik, ['M1 k1', 'M2 k2']);
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'baslat'", [e.ie]))!.n, 1);
    await Promise.all([e.say(0, 1, 5), e.say(1, 2, 5)]);
    await Promise.all([e.yaz(0, 1, 'done'), e.yaz(1, 2, 'done')]);
    assert.deepEqual([await e.hal(), await e.sayimlar()], [{ adim: 'tamam', emir: 'bitti', acik: [], calisan: [] }, { M1: 5, M2: 5 }]);
  });

  test('bağlantısız kayıtlar birlikte gelir ve yinelenir: kullanım kendi saatinde, ikinci kez açılmaz', async () => {
    const e = await isKur(), simdi = Date.now();
    await e.yaz(0, 1, 'running');
    const [basla, dur] = [e.satir(2, { state: 'running', at: simdi - 40 * 60_000 }), e.satir(2, { state: 'paused', at: simdi - 10 * 60_000 })];
    for (let i = 0; i < 2; i += 1) assert.deepEqual((await e.gonder(1, 'events', [basla, dur])).ret, []);
    await e.say(1, 2, 4);
    const kul = await o().sahip.sorgu<{ acik: boolean }>('SELECT bitis IS NULL AS acik FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND makine_id = $2', [e.ie, e.makineler[1]!.id]);
    assert.deepEqual([kul, await e.sayimlar()], [[{ acik: false }], { M2: 4 }]);
  });

  test('aynı makinede iki pay ve üç pay: makine son pay durunca kapanır, biri bitince ötekiler sürer', async () => {
    const e = await isKur({ paylar: [{ adet: 3, m: 0 }, { adet: 3, m: 0 }, { adet: 4, m: 1 }] });
    await e.yaz(0, 1, 'running');
    const ikinci = await e.olay(0, 2, 'running');
    assert.deepEqual([ikinci.sonuc, ikinci.neden, ikinci.ret], ['eslenemedi', ZATEN_CALISIYOR, undefined]);
    await e.yaz(1, 3, 'running');
    const biten = await e.olay(0, 1, 'done');
    assert.deepEqual([biten.sonuc, biten.neden, (await e.hal()).acik], ['eslenemedi', PARCA_OTEKILER_BITMEDI, ['M1 k1', 'M2 k2']]);
    await e.yaz(0, 2, 'done');
    assert.deepEqual((await e.hal()).acik, ['M2 k2']);
    await e.yaz(1, 3, 'done');
    assert.equal((await e.hal()).adim, 'tamam');
  });

  test('kişiye verilen pay makineli payla birlikte: yalnız kişinin çalışması açılır, sayımı makinesizdir', async () => {
    const e = await isKur({ paylar: [{ adet: 5, m: 0 }, { adet: 5, kisi: 1 }] });
    await e.yaz(0, 1, 'running');
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, 5);
    assert.deepEqual([await e.hal(), await e.sayimlar()], [{ adim: 'calisiyor', emir: 'basladi', acik: ['M1 k1'], calisan: ['k1', 'k2'] }, { '-': 5 }]);
    await e.say(0, 1, 5);
    await e.yaz(0, 1, 'done');
    assert.deepEqual([(await e.hal()).adim, (await e.hal()).calisan], ['calisiyor', ['k2']]);
    await e.yaz(1, 2, 'done');
    assert.equal((await e.hal()).adim, 'tamam');
  });

  for (const once of [1, 3] as const) test(`aynı kişi makineli ve kişiye verilen payı yürütür (önce ${once === 1 ? 'makineli' : 'kişiye verilen'}): makineli pay durunca kişi çalışmaya devam eder`, async () => {
    const e = await isKur({ paylar: [{ adet: 3, m: 0 }, { adet: 3, m: 1 }, { adet: 4, kisi: 0 }] });
    await e.yaz(0, once, 'running');
    await e.olay(0, once === 1 ? 3 : 1, 'running');
    await e.yaz(0, 1, 'paused');
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).calisan], [once === 1 ? [] : ['- k1'], ['k1']]);
    await e.yaz(0, 3, 'paused');
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).calisan], [[], []]);
  });

  test('makineli payın makinesi başka işe devredilince, kişiye verilen payı da yürüten kişi çalışmaya devam eder', async () => {
    const e = await isKur({ paylar: [{ adet: 3, m: 0 }, { adet: 3, m: 1 }, { adet: 4, kisi: 0 }] }), baska = await emirAc(e.a);
    await e.yaz(0, 3, 'running');
    await e.yaz(0, 1, 'running');
    await e.yaz(1, 2, 'running');
    const kullanim = await ekle('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND makine_id = $2 AND bitis IS NULL', [e.ie, e.makineler[0]!.id]);
    const d = await devral(2, 'makine-devral', { emirId: baska.id, isEmriId: baska.ie, kullanimId: kullanim });
    assert.equal(d.durum, 200, d.metin);
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).calisan], [['M2 k2', '- k1'], ['k1', 'k2']]);
  });

  test('kişiye verilen pay tek başına makine seçmeden başlar: öteki payın makinesi açılmaz', async () => {
    const e = await isKur({ paylar: [{ adet: 5, m: 0 }, { adet: 5, kisi: 1 }] });
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, 5);
    assert.deepEqual([await e.hal(), await e.sayimlar()], [{ adim: 'calisiyor', emir: 'basladi', acik: ['- k2'], calisan: ['k2'] }, { '-': 5 }]);
    await e.yaz(0, 1, 'running');
    await e.yaz(1, 2, 'paused');
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).calisan], [['M1 k1'], ['k1']]);
    await e.yaz(0, 1, 'paused');
    await e.yaz(1, 2, 'running');
    assert.deepEqual((await e.hal()).acik, ['- k2'], 'devam da öteki payın makinesini açmaz');
  });

  test('kilit alamayıp bekleyen kayıt işlendiği andaki hâle göre karar alır: bekleyen bitiş, sonra başlayan payın işini bitirmez', async () => {
    const e = await isKur();
    await e.yaz(0, 1, 'running');
    await e.say(0, 1, 5);
    const bekleyen = e.satir(1, { state: 'done' });
    const id = await ekle(`INSERT INTO arkon_kayit (tur, cid, zaman, makine, emir_no, paket_id, govde, kisi_id) VALUES ('events', $1, now(), $2, $3, $4, $5, $6) RETURNING id`,
      [bekleyen.cid, bekleyen.machine, bekleyen.orderNo, bekleyen.pkgId, JSON.stringify(bekleyen), kisiler[0]!.k.id]);
    await o().sahip.sorgu("INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc) SELECT id, zaman, $2, $3, 'bekliyor' FROM arkon_kayit WHERE id = $1", [id, e.id, kisiler[0]!.k.id]);
    await e.yaz(1, 2, 'running');
    assert.deepEqual([(await o().sahip.tek<{ s: string }>('SELECT sonuc AS s FROM arkon_tmi_yansima WHERE kayit_id = $1', [id]))!.s, await e.hal()],
      ['yazildi', { adim: 'calisiyor', emir: 'basladi', acik: ['M2 k2'], calisan: ['k2'] }]);
    await e.say(1, 2, 5);
    await e.yaz(1, 2, 'done');
    assert.deepEqual([(await e.hal()).adim, await e.sayimlar()], ['tamam', { M1: 5, M2: 5 }]);
  });

  test('masaüstünden duraklatılan adımda hiçbir pay çalışmıyor sayılır; seçimsiz devam ikisini de açar', async () => {
    const e = await isKur();
    await e.yaz(0, 1, 'running');
    await e.yaz(1, 2, 'running');
    await tx((db) => emirDuraklat(db, yonetici, e.id, undefined, e.ie));
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).calisan], [[], []]);
    await tx((db) => emirDevam(db, yonetici, e.id, undefined, undefined, e.ie));
    assert.deepEqual((await e.hal()).acik.map((x) => x.slice(0, 2)), ['M1', 'M2']);
    await tx((db) => emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 1 }, { isEmriId: e.ie, ilkParca: 'gerekmez' }));
    assert.deepEqual(await e.sayimlar(), { '-': 1 }, 'paketi olmayan sayımın hangi makinede olduğu bilinmez');
    await tx((db) => emirDuraklat(db, yonetici, e.id, undefined, e.ie));
    await e.yaz(1, 2, 'running');
    assert.deepEqual([(await e.hal()).acik, await e.olaylar()], [['M2 k2'], ['duraklat', 'devam', 'duraklat', 'devam']]);
  });

  for (const hal of ['başlatılan', 'sürdürülen', 'iki makinede sürdürülen'] as const) test(`masaüstünden ${hal} pay çalışıyor sayılır: öteki pay kendi makinesinde açılır, durunca onu kapatmaz`, async () => {
    const e = await isKur(), masaustu = kisiler[0]!.k;
    if (hal === 'başlatılan') await tx((db) => emirBaslat(db, masaustu, e.id, [e.makineler[0]!.id], undefined, e.ie));
    else {
      await e.yaz(0, 1, 'running');
      if (hal === 'iki makinede sürdürülen') {
        await e.yaz(1, 2, 'running');
        await tx((db) => emirDuraklat(db, yonetici, e.id, undefined, e.ie));
      } else await e.yaz(0, 1, 'paused');
      await tx((db) => emirDevam(db, masaustu, e.id, undefined, undefined, e.ie));
    }
    assert.deepEqual((await e.hal()).acik, hal === 'iki makinede sürdürülen' ? ['M1 k1', 'M2 k1'] : ['M1 k1']);
    if (hal !== 'iki makinede sürdürülen') {
      await e.yaz(0, 2, 'running');
      assert.deepEqual((await e.hal()).acik, ['M1 k1', 'M2 k1'], 'aynı kişi');
      await e.yaz(0, 2, 'paused');
      await e.yaz(1, 2, 'running');
      assert.deepEqual((await e.hal()).acik, ['M1 k1', 'M2 k2'], 'başka kişi');
      await e.yaz(1, 2, 'paused');
    } else await e.yaz(0, 2, 'paused');
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).adim], [['M1 k1'], 'calisiyor']);
  });

  test('payın makinesi başka işe devredilince pay çalışıyor sayılmaz: öteki pay kendi makinesinde başlar ve sayar', async () => {
    const e = await isKur(), baska = await emirAc(e.a);
    await e.yaz(0, 1, 'running');
    const kullanim = await ekle('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND bitis IS NULL', [e.ie]);
    const d = await devral(2, 'makine-devral', { emirId: baska.id, isEmriId: baska.ie, kullanimId: kullanim });
    assert.equal(d.durum, 200, d.metin);
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, 2);
    assert.deepEqual([(await e.hal()).acik, await e.sayimlar(), await e.olaylar()], [['M2 k2'], { M2: 2 }, ['durdur', 'devam']]);
  });

  test('adedi eskiden öteki makineye yazılmış pay azaltılınca ilerleme eksi gösterilmez', async () => {
    const e = await isKur();
    await e.yaz(0, 1, 'running');
    await e.say(0, 1, 5);
    await e.yaz(1, 2, 'running');
    await tx((db) => emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 2 }, { isEmriId: e.ie, ilkParca: 'gerekmez', payMakineleri: [e.makineler[0]!.id] }));
    await e.say(1, 2, -1);
    assert.deepEqual(await e.sayimlar(), { M1: 7, M2: -1 });
    assert.deepEqual((await tx((db) => payIlerlemeleri(db, [e.ie]))).get(e.ie)?.map((p) => p.sayilan), [7, 0]);
  });

  test('kurulumda çalışan ikinci pay: ötekinin bitişi adımı bitirmez; pay duraklatılıp başlatılınca kendi makinesinde açılır', async () => {
    const e = await isKur();
    await e.yaz(0, 1, 'running');
    // Eski sürümün izi: ikinci payın başlatması kaydedilmiş, CORE'a işlenmemiş.
    const eski = e.satir(2, { state: 'running' });
    const id = await ekle(`INSERT INTO arkon_kayit (tur, cid, zaman, makine, emir_no, paket_id, govde, kisi_id) VALUES ('events', $1, now(), $2, $3, $4, $5, $6) RETURNING id`,
      [eski.cid, eski.machine, eski.orderNo, eski.pkgId, JSON.stringify(eski), kisiler[1]!.k.id]);
    await o().sahip.sorgu("INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, kisi_id, sonuc, neden) SELECT id, zaman, $2, 'eslenemedi', $3 FROM arkon_kayit WHERE id = $1", [id, kisiler[1]!.k.id, PARCA_OTEKI_CALISIYOR]);
    await e.say(0, 1, 5);
    await e.yaz(0, 1, 'done');
    assert.deepEqual([(await e.hal()).adim, (await e.hal()).acik], ['calisiyor', []]);
    await e.yaz(1, 2, 'paused');
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, 5);
    await e.yaz(1, 2, 'done');
    assert.deepEqual([(await e.hal()).adim, await e.sayimlar()], ['tamam', { M1: 5, M2: 5 }]);
  });

  test('Hazırlık çalışan payı başka makineye verir: eski makinenin sayımı kalır, yeni başlatma ve sayım yeni makinede', async () => {
    const e = await isKur();
    await e.yaz(0, 1, 'running');
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, 2);
    await o().sahip.sorgu("INSERT INTO arkon_saha_atamasi (is_emri_id, parca_no, olay, kaynak_tur, kaynak_id, neden, kisi_id) VALUES ($1, 2, 'ver', 'makine', $2, 'oncelik', $3)", [e.ie, e.makineler[2]!.id, yonetici.id]);
    await tx((db) => payIcinMakineyiBirak(db, yonetici, e.ie, e.makineler[1]!.id));
    await e.yaz(0, 1, 'paused');
    assert.deepEqual((await e.hal()).acik, [], 'bırakılan pay çalışıyor sayılmaz');
    await e.yaz(0, 1, 'running');
    await e.say(1, 2, 1);
    await e.yaz(1, 2, 'running');
    await e.say(1, 2, 1);
    assert.deepEqual([(await e.hal()).acik, await e.sayimlar()], [['M1 k1', 'M3 k2'], { M2: 3, M3: 1 }]);
  });

  for (const iki of [true, false]) test(`paylar makineleri çapraz seçer, ${iki ? 'iki kişi' : 'tek kişi'}: ikinci pay boş makinede başlar, sayım seçilen makineye yazılır`, async () => {
    const e = await isKur(), k2 = iki ? 1 : 0, ad2 = iki ? 'k2' : 'k1', m = e.makineler.map((x) => x.kod);
    await e.yaz(0, 1, 'running', { mcs: [m[1]!] });
    await e.yaz(k2, 2, 'running', { mcs: [m[0]!] });
    await e.say(0, 1, 1);
    await e.say(k2, 2, 2);
    assert.deepEqual([(await e.hal()).acik, await e.sayimlar()], [[`M1 ${ad2}`, 'M2 k1'], { M1: 2, M2: 1 }]);
    await e.yaz(k2, 2, 'paused');
    assert.deepEqual((await e.hal()).acik, ['M2 k1']);
    await e.yaz(k2, 2, 'running', { mcs: [m[0]!] });
    await e.say(0, 1, 4);
    await e.yaz(0, 1, 'done');
    assert.deepEqual((await e.hal()).acik, [`M1 ${ad2}`]);
    await e.say(k2, 2, 3);
    await e.yaz(k2, 2, 'done');
    assert.deepEqual([(await e.hal()).adim, await e.sayimlar()], ['tamam', { M1: 5, M2: 5 }]);
  });

  test('planının makinesini öteki pay almışken makine seçmeden başlayan pay reddedilir; devralma yalnız o makineyi alır', async () => {
    const e = await isKur({ paylar: [{ adet: 5, m: 0 }, { adet: 3, m: 1 }, { adet: 2, m: 2 }] }), m = e.makineler.map((x) => x.kod);
    await ekipKur(e.a, 1);
    await e.yaz(0, 1, 'running', { mcs: [m[1]!] });
    await e.yaz(2, 3, 'running');
    const r = await e.olay(1, 2, 'running');
    assert.deepEqual([r.sonuc, r.ret?.tmiDurum, r.ret?.calismaDevral?.adlar], ['reddedildi', 'queued', ['ORN birinci']]);
    const d = await devral(1, 'calisma-devral', { emirId: e.id, isEmriId: e.ie, cid: r.cid });
    assert.equal(d.durum, 200, d.metin);
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).calisan], [['M2 k2', 'M3 k3'], ['k2', 'k3']]);
  });

  test('sırayla çapraz seçim: birinci pay ikincinin makinesinde durup sürdürülür, adetler ayrı kalır', async () => {
    const e = await isKur(), m = e.makineler.map((x) => x.kod);
    await e.yaz(0, 1, 'running', { mcs: [m[1]!] });
    await e.say(0, 1, 1);
    await e.yaz(0, 1, 'paused');
    await e.yaz(1, 2, 'running', { mcs: [m[0]!] });
    await e.say(1, 2, 2);
    await e.yaz(0, 1, 'running', { mcs: [m[1]!] });
    await e.say(0, 1, 1);
    await e.say(1, 2, 2);
    assert.deepEqual([(await e.hal()).acik, await e.sayimlar()], [['M1 k2', 'M2 k1'], { M1: 4, M2: 2 }]);
    await e.yaz(1, 2, 'paused');
    assert.deepEqual((await e.hal()).acik, ['M2 k1']);
  });

  for (const iki of [true, false]) test(`plan çalışan payı başka makineye alır, ${iki ? 'öteki pay sürerken' : 'pay tek başınayken'}: pay eski makinesini kapatır, yenisinde sürer`, async () => {
    const e = await isKur(), oteki = iki ? ['M1 k1'] : [];
    if (iki) await e.yaz(0, 1, 'running');
    await e.yaz(1, 2, 'running');
    await o().sahip.sorgu('UPDATE plan_yerlesim_parcasi SET makine_id = $2 WHERE is_emri_id = $1 AND parca_no = 2', [e.ie, e.makineler[2]!.id]);
    await e.say(1, 2, 1);
    await e.yaz(1, 2, 'paused');
    assert.deepEqual([(await e.hal()).acik, await e.sayimlar()], [oteki, { M2: 1 }]);
    await e.yaz(1, 2, 'running');
    assert.deepEqual([(await e.hal()).acik, (await e.hal()).calisan], [[...oteki, 'M3 k2'], iki ? ['k1', 'k2'] : ['k2']]);
    await e.say(1, 2, 4);
    await e.yaz(1, 2, 'done');
    assert.deepEqual([(await e.hal()).acik, await e.sayimlar()], [oteki, { M2: 1, M3: 4 }]);
  });

  // 5445: duran payın duruşu. `once`: kaydın kaç dakika önceki saatle geldiği; duruşlar da o dakikalarla okunur (null: sürüyor).
  describe('duran payın duruşu', () => {
    const DK = 60_000;
    async function durusKur(kur: Kur = {}) {
      const e = await isKur(kur), simdi = Date.now(), dk = (x: Date | string) => Math.round((simdi - new Date(x).getTime()) / DK) + 0;
      const an = (once: number) => new Date(simdi - once * DK).toISOString();
      const kayit = (kisi: number, pay: number, state: string, once: number, ek = {}) => e.olay(kisi, pay, state, { at: simdi - once * DK, ...ek } as object);
      const yaz = async (kisi: number, pay: number, state: string, once: number, ek = {}) => {
        const r = await kayit(kisi, pay, state, once, ek);
        assert.deepEqual([r.sonuc, r.ret], ['yazildi', undefined], `${String(pay)}. pay ${state}: ${String(r.neden)}`);
      };
      const duruslar = async () => (await o().sahip.sorgu<{ m: number | null; b: Date; s: Date | null; olay: boolean }>(
        'SELECT makine_id AS m, baslangic AS b, bitis AS s, olay_id IS NOT NULL AS olay FROM uretim_emirleri_pay_durusu WHERE is_emri_id = $1 ORDER BY id', [e.ie]))
        .map((x) => [e.ad(x.m), dk(x.b), x.s === null ? null : dk(x.s), x.olay]);
      const pencere = [an(300), an(0)] as const;
      const makinede = () => tx(async (db) => Object.fromEntries([...await makineDuruslari(db, e.makineler.map((m) => m.id), ...pencere)].filter(([, l]) => l.length > 0)
        .map(([m, l]) => [e.ad(m), l.map((x) => [dk(x.baslangic), dk(x.bitis), x.suruyor])])));
      const istasyonda = (y: Yer = e.a) => tx(async (db) => ({
        dakika: Math.round(((await istasyonDurusSureleri(db, [y.istasyonId], ...pencere)).get(y.istasyonId) ?? 0) / 60),
        plansiz: (await plansizDurusAraliklari(db, [y.istasyonId], ...pencere)).map((x) => [dk(x.baslangic), dk(x.bitis)]),
        acik: (await acikDuruslar(db, [y.istasyonId])).map((x) => [dk(x.baslangic), x.neden]),
      }));
      const ikisi = async (kisi2 = 1) => { await yaz(0, 1, 'running', 200); await yaz(kisi2, 2, 'running', 190); };
      return { ...e, simdi, dk, an, kayit, yaz, duruslar, makinede, istasyonda, ikisi };
    }
    const acikYok = async (e: { ie: number }) => assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_pay_durusu WHERE is_emri_id = $1 AND bitis IS NULL', [e.ie]))!.n, 0);

    test('öteki pay sürerken yalnız duran makineye yazılır, sürünce biter; nedensiz duraklama ve ikinci "durdu" yazılmaz', async () => {
      const e = await durusKur();
      await e.ikisi();
      await e.yaz(1, 2, 'paused', 180);
      await e.yaz(1, 2, 'running', 170);
      assert.deepEqual(await e.duruslar(), [], 'nedensiz duraklama duruş değildir');
      await e.yaz(1, 2, 'stopped', 160);
      assert.deepEqual([await e.duruslar(), (await e.hal()).acik, await e.olaylar()], [[['M2', 160, null, false]], ['M1 k1'], []], 'adım durmadı');
      assert.deepEqual(await e.istasyonda(), { dakika: 160, plansiz: [[160, 0]], acik: [[160, 'ORN takım bekliyor']] });
      await e.kayit(1, 2, 'stopped', 150);
      await e.yaz(1, 2, 'running', 100);
      assert.deepEqual([await e.duruslar(), await e.makinede()], [[['M2', 160, 100, false]], { M2: [[160, 100, false]] }]);
      assert.deepEqual(await e.istasyonda(), { dakika: 60, plansiz: [[160, 100]], acik: [] });
      const sik = await app.inject({ method: 'GET', url: `/api/uretim-emirleri/sik-nedenler?istasyon=${e.a.kod}`, headers: { cookie: kisiler[0]!.cerez } });
      assert.match(sik.body, /BLN-D/, 'terminalde sık seçilen neden');
    });

    test('ikisi de durur: her makinede tek aralık; önce ikinci pay sürünce birincinin duruşu kesilmez', async () => {
      const e = await durusKur();
      await e.ikisi();
      await e.yaz(1, 2, 'stopped', 160);
      await e.yaz(0, 1, 'stopped', 120);
      assert.deepEqual([await e.duruslar(), await e.olaylar()], [[['M2', 160, null, false], ['M1', 120, null, true]], ['durdur']]);
      assert.deepEqual([await e.makinede(), (await e.istasyonda()).dakika], [{ M1: [[120, 0, true]], M2: [[160, 0, true]] }, 280], 'adımın olayı ayrıca sayılmaz');
      await e.yaz(1, 2, 'running', 100);
      assert.deepEqual(await e.makinede(), { M1: [[120, 0, true]], M2: [[160, 100, false]] });
      await e.yaz(0, 1, 'running', 80);
      assert.deepEqual([await e.makinede(), (await e.istasyonda()).dakika], [{ M1: [[120, 80, false]], M2: [[160, 100, false]] }, 100]);
      assert.deepEqual((await e.istasyonda()).acik, []);
    });

    test('makine ve kişi payı: makinede yalnız makinenin duruşu, kişininki makinesiz; biten makineye duruş yazılmaz', async () => {
      const kisiPayli: Kur = { paylar: [{ adet: 5, m: 0 }, { adet: 5, kisi: 1 }] };
      const e = await durusKur(kisiPayli);
      await e.ikisi();
      await e.yaz(1, 2, 'stopped', 170);
      await e.yaz(1, 2, 'running', 160);
      await e.yaz(0, 1, 'stopped', 150);
      await e.yaz(1, 2, 'stopped', 100);
      assert.deepEqual([await e.duruslar(), await e.makinede()], [[['-', 170, 160, false], ['M1', 150, null, false], ['-', 100, null, true]], { M1: [[150, 0, true]] }]);
      assert.equal((await e.istasyonda()).dakika, 260);
      const k = await durusKur(kisiPayli);
      await k.ikisi();
      await k.yaz(1, 2, 'stopped', 170);
      await tx((db) => katil(db, kisiler[1]!.k, k.id, k.an(90), k.ie));
      assert.deepEqual(await k.duruslar(), [['-', 170, 90, false]], 'masaüstünden katılınca');
      const neden = await ekle("SELECT id FROM durus_nedeni WHERE kod = 'BLN-D'");
      // Payı ekipten başkası durdurur, planın kişisi sürdürür: tek pay, tek duruş.
      const b = await durusKur(kisiPayli);
      await ekipKur(b.a, 2);
      await b.yaz(0, 1, 'running', 200);
      await b.yaz(2, 2, 'running', 190);
      await b.yaz(2, 2, 'stopped', 160);
      await b.yaz(1, 2, 'running', 100);
      await b.yaz(0, 1, 'paused', 90);
      await b.yaz(1, 2, 'stopped', 80);
      await b.yaz(2, 2, 'running', 60);
      await b.yaz(2, 2, 'stopped', 50);
      assert.deepEqual(await b.duruslar(), [['-', 160, 100, false], ['-', 80, 60, true], ['-', 50, null, true]]);
      // Kişi payı öteki pay sürerken başlamışsa makinesiz kullanımı yoktur; payı terminal söyler.
      await b.yaz(0, 1, 'running', 45);
      await b.yaz(2, 2, 'running', 40);
      await b.yaz(0, 1, 'paused', 38);
      await b.yaz(2, 2, 'stopped', 36);
      await b.yaz(2, 2, 'running', 34);
      await tx((db) => emirDurdur(db, yonetici, b.id, neden, b.an(30), b.ie));
      assert.deepEqual((await b.duruslar()).slice(2), [['-', 50, 40, true], ['-', 36, 34, true], ['-', 30, null, true]], 'masaüstünden durdurulan da payın duruşudur');
      await b.kayit(1, 2, 'done', 20);
      assert.deepEqual((await b.duruslar()).at(-1), ['-', 30, 20, true], 'başkasının durdurduğu payı planın kişisi bitirir');
      // Kendi payı bitmiş ya da başlamamış kişi ötekinin payını durdurur: yalnız durdurduğu payın duruşu açılır.
      for (const bitmis of [true, false]) {
        const p = await durusKur({ paylar: [{ adet: 5, kisi: 1 }, { adet: 5, kisi: 2 }] });
        await ekipKur(p.a, 2);
        await p.yaz(1, 1, 'running', 200);
        await p.yaz(1, 1, 'paused', 195);
        if (bitmis) {
          await p.yaz(2, 2, 'running', 190);
          await p.kayit(2, 2, 'done', 180);
        }
        await p.yaz(2, 1, 'running', 170);
        await p.yaz(2, 1, 'stopped', 150);
        await p.yaz(1, 1, 'running', 100);
        assert.deepEqual([await p.duruslar(), (await p.istasyonda()).dakika], [[['-', 150, 100, true]], 50], bitmis ? 'payı bitmiş' : 'payı başlamamış');
      }
      // İşe yardıma katılanın payı yoktur: çıkışı duruş yazmaz.
      const y = await durusKur();
      await ekipKur(y.a, 2);
      await y.ikisi();
      await tx((db) => katil(db, kisiler[2]!.k, y.id, y.an(180), y.ie));
      await tx((db) => emirDurdur(db, yonetici, y.id, neden, y.an(150), y.ie));
      await y.yaz(0, 1, 'running', 100);
      await y.yaz(1, 2, 'running', 100);
      assert.deepEqual([await y.duruslar(), (await y.istasyonda()).dakika, (await y.istasyonda()).acik], [[['M1', 150, 100, true], ['M2', 150, 100, true]], 100, []]);
      const f = await durusKur(kisiPayli);
      await f.ikisi();
      await f.say(0, 1, 5);
      await f.yaz(0, 1, 'done', 0);
      await f.yaz(1, 2, 'stopped', 0);
      assert.deepEqual([(await f.duruslar()).map((x) => x[0]), await f.makinede()], [['-'], {}]);
    });

    test('duran pay bitirilince ya da başka makinede sürünce eski makinesindeki duruş o anda biter; masaüstünden tek makineyle devam yalnız onu bitirir', async () => {
      const e = await durusKur();
      await e.ikisi();
      await e.yaz(1, 2, 'stopped', 160);
      await e.kayit(1, 2, 'done', 110);
      assert.deepEqual(await e.duruslar(), [['M2', 160, 110, false]]);
      for (const masaustu of [true, false]) {
        const h = await durusKur(), n = await ekle("SELECT id FROM durus_nedeni WHERE kod = 'BLN-D'");
        await tx((db) => emirBaslat(db, yonetici, h.id, [h.makineler[0]!.id, h.makineler[1]!.id], h.an(200), h.ie));
        await tx((db) => emirDurdur(db, yonetici, h.id, n, h.an(150), h.ie));
        if (masaustu) await h.kayit(1, 2, 'done', 110);
        else await h.yaz(1, 2, 'running', 110, { mcs: [h.makineler[0]!.kod] });
        assert.deepEqual(await h.duruslar(), [['M1', 150, masaustu ? null : 110, true], ['M2', 150, 110, true]], 'işi terminal başlatmamıştı');
      }
      const m = await durusKur();
      await m.ikisi();
      const neden = await ekle("SELECT id FROM durus_nedeni WHERE kod = 'BLN-D'");
      await tx((db) => emirDurdur(db, yonetici, m.id, neden, m.an(150), m.ie));
      await m.kayit(1, 2, 'done', 110);
      assert.deepEqual(await m.duruslar(), [['M1', 150, null, true], ['M2', 150, 110, true]], 'masaüstünden durdurulmuştu');
      const f = await durusKur();
      await f.ikisi();
      await f.yaz(1, 2, 'stopped', 160);
      await f.yaz(0, 1, 'paused', 150);
      await f.yaz(1, 2, 'running', 90, { mcs: [f.makineler[0]!.kod] });
      assert.deepEqual([(await f.hal()).acik, await f.duruslar()], [['M1 k2'], [['M2', 160, 90, false]]]);
      const g = await durusKur();
      await g.ikisi();
      await g.yaz(1, 2, 'stopped', 160);
      await g.yaz(0, 1, 'stopped', 120);
      await tx((db) => emirDevam(db, yonetici, g.id, [g.makineler[1]!.id], g.an(60), g.ie));
      assert.deepEqual(await g.duruslar(), [['M2', 160, 60, false], ['M1', 120, null, true]]);
    });

    test('adım bitince, emir iptal edilince ya da partilere dağıtılınca açık duruş kalmaz; bitiş işin bitiş anıdır', async () => {
      const e = await durusKur();
      await e.ikisi();
      await e.yaz(1, 2, 'stopped', 160);
      await tx((db) => emirBitir(db, yonetici, e.id, 10, e.an(40), e.ie));
      assert.deepEqual([(await e.hal()).adim, await e.duruslar()], ['tamam', [['M2', 160, 40, false]]]);
      const s = await durusKur();
      await s.ikisi();
      await s.yaz(1, 2, 'stopped', 160);
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 10, bitis = $2::timestamptz WHERE id = $1", [s.ie, s.an(50)]);
      assert.deepEqual([(await s.hal()).emir, await s.duruslar()], ['basladi', [['M2', 160, 50, false]]], 'emrin başka operasyonları sürerken de');
      for (const degisen of ["durum = 'iptal', iptal = now()", 'ust_kayit = true']) {
        const f = await durusKur();
        await f.ikisi();
        await f.yaz(1, 2, 'stopped', 160);
        await o().sahip.sorgu(`UPDATE uretim_emri SET ${degisen} WHERE id = $1`, [f.id]);
        assert.deepEqual(await f.duruslar(), [['M2', 160, 0, false]], degisen);
        await acikYok(f);
      }
    });

    test('plan ya da Hazırlık payı makineden alınca oradaki duruş biter, yenisinde açılmaz; yalnız adet değişince sürer', async () => {
      const e = await durusKur();
      await e.ikisi();
      await e.yaz(1, 2, 'stopped', 160);
      const plan = (sql: string, deger: unknown[] = []) => tx((db) => payYerleriDegisirken(db, [e.ie], async () => { await o().sahip.sorgu(sql, [e.ie, ...deger]); }));
      await plan('UPDATE plan_yerlesim_parcasi SET adet = CASE parca_no WHEN 1 THEN 4 ELSE 6 END WHERE is_emri_id = $1');
      assert.deepEqual(await e.duruslar(), [['M2', 160, null, false]]);
      await plan('UPDATE plan_yerlesim_parcasi SET makine_id = $2 WHERE is_emri_id = $1 AND parca_no = 2', [e.makineler[2]!.id]);
      assert.deepEqual(await e.duruslar(), [['M2', 160, 0, false]]);
      const b = await durusKur();
      await b.ikisi();
      await b.yaz(1, 2, 'stopped', 160);
      await b.yaz(0, 1, 'stopped', 120);
      await tx((db) => payYerleriDegisirken(db, [b.ie], async () => { await o().sahip.sorgu('DELETE FROM plan_yerlesim_parcasi WHERE is_emri_id = $1', [b.ie]); }));
      assert.deepEqual(await b.duruslar(), [['M2', 160, 0, false], ['M1', 120, null, true]], 'bölme kalktı, iş hâlâ duruyor');
      await tx((db) => emirDevam(db, yonetici, b.id, [b.makineler[1]!.id], undefined, b.ie));
      await acikYok(b);
      const f = await durusKur();
      await f.ikisi();
      await f.yaz(1, 2, 'stopped', 160);
      await tx((db) => payIcinMakineyiBirak(db, yonetici, f.ie, f.makineler[1]!.id));
      assert.deepEqual([await f.duruslar(), (await f.hal()).acik], [[['M2', 160, 0, false]], ['M1 k1']]);
    });

    test('duran makinede başka iş başlayınca makine okuması orada biter; duruş payın istasyonunda görünür', async () => {
      const e = await durusKur({ ayri: true }), baska = await emirAc(e.b!);
      await e.ikisi();
      await e.yaz(1, 2, 'stopped', 160);
      await tx((db) => emirBaslat(db, yonetici, baska.id, [e.makineler[1]!.id], e.an(70), baska.ie));
      assert.deepEqual([await e.duruslar(), await e.makinede()], [[['M2', 160, null, false]], { M2: [[160, 70, false]] }]);
      assert.deepEqual([(await e.istasyonda()).dakika, (await e.istasyonda(e.b!)).dakika], [0, 160]);
      const r = await e.kayit(1, 2, 'running', 0);
      const d = await devral(1, 'makine-devral', { emirId: e.id, isEmriId: e.ie, kullanimId: r.ret!.makineDolu!.doluOlan.kullanimId, cid: r.cid });
      assert.deepEqual([d.durum, await e.duruslar()], [200, [['M2', 160, 0, false]]], d.metin);
    });

    test('nedeni düzeltilen duruşta düzeltilmiş neden okunur; aynı kayıt iki kez gelince tek duruş; bölünmemiş işte satır açılmaz', async () => {
      const e = await durusKur();
      await e.ikisi();
      const s = e.satir(2, { state: 'stopped', reason: 'BLN-D', at: e.simdi - 160 * DK });
      for (let i = 0; i < 2; i += 1) assert.equal((await e.gonder(1, 'events', [s])).durum, 200);
      await e.yaz(0, 1, 'stopped', 120);
      assert.deepEqual((await e.duruslar()).map((x) => x.slice(0, 3)), [['M2', 160, null], ['M1', 120, null]]);
      const yeni = await ekle("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('BLN-E', 'ORN malzeme bekliyor', 'plansiz', 903) RETURNING id");
      const olay = await ekle('SELECT id FROM uretim_olayi WHERE is_emri_id = $1', [e.ie]);
      assert.equal(await tx((db) => durusNedeniniDuzelt(db, yonetici.id, olay, yeni, 'ORN düzeltme')), true);
      assert.deepEqual((await e.istasyonda()).acik, [[160, 'ORN takım bekliyor'], [120, 'ORN malzeme bekliyor']]);
      const f = await durusKur({ paylar: [] });
      await o().sahip.sorgu("UPDATE plan_yerlesimi SET makine_id = $2 WHERE is_emri_id = $1", [f.ie, f.makineler[0]!.id]);
      await tx((db) => emirBaslat(db, yonetici, f.id, [f.makineler[0]!.id], f.an(100), f.ie));
      const neden = await ekle("SELECT id FROM durus_nedeni WHERE kod = 'BLN-D'");
      await tx((db) => emirDurdur(db, yonetici, f.id, neden, f.an(50), f.ie));
      assert.deepEqual([await f.duruslar(), await f.makinede()], [[], { M1: [[50, 0, true]] }]);
    });
  });
});
