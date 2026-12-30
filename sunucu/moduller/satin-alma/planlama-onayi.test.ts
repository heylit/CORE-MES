import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { OnaylarCevabi } from '#paylasilan/sozlesme/bildirim-onaylar.ts';
import type { SatinAlmaOzetiCevabi, Talebim, Talep, TaleplerimCevabi, TalepOnayiKararYazimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { kablola } from '../../kablolama.ts';
import { onayKarari } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ILETILER } from './kurallar.ts';
import { hatirlatmalariYenile } from './servis.ts';
import { talepOnaylariniKopyala } from './sorgular.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// Talebin iki onayı: önce Planlama Müdürü, sonra müdür. Vekalet aralığı gerçek güne bağlı olmasın diye geniş yazılır.
const PAROLA = 'dogru-parola-1';
const ILK = 'satin-alma.planlama-onayi-bekliyor';
const IKINCI = 'satin-alma.talep-onay-bekliyor';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
type Karar = Partial<Omit<TalepOnayiKararYazimi, 'surum'>>;

describe('talebin 1. onayı (planlama) ve 2. onayı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const cerez: Record<string, string> = {};
  const kisi: Record<string, number> = {};

  const istek = (kim: string, yontem: 'GET' | 'POST', url: string, payload?: object): Promise<Cevap> => app.inject({
    method: yontem, url: `/api${url}`, payload, headers: yontem === 'POST' ? { cookie: cerez[kim]!, 'istek-kimligi': randomUUID() } : { cookie: cerez[kim]! },
  });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const hata = (r: Cevap, kod: number, ileti?: string) => {
    assert.equal(r.statusCode, kod, r.body);
    if (ileti !== undefined) assert.equal((r.json() as { mesaj: string }).mesaj, ileti);
  };
  const girisYap = async (kim: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: kim, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerez[kim] = String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  async function rolluKisi(kim: string, rolKodu: string): Promise<void> {
    const rol = (await ortam.vt.tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kim] = await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kim}`, kullaniciAdi: kim, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    await girisYap(kim);
  }
  const ayar = async (anahtar: string, deger: unknown) => tamam(await istek('yonetici', 'POST', `/ayarlar/${anahtar}/degistir`, { deger }));
  const vekalet = (veren: string, vekil: string, islem: string) => ortam.sahip.sorgu(
    `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id) VALUES ($1, $2, $3, '2020-01-01', '2099-12-31', $1)`,
    [kisi[veren], kisi[vekil], islem]);
  const planlamaIster = (onKod: string, ister: boolean) => ortam.sahip.sorgu('UPDATE satin_alma_kategori_kurali SET planlama_onayi = $2 WHERE on_kod = $1', [onKod, ister]);

  const satir = async (kim: string, id: string): Promise<Talebim> =>
    tamam<TaleplerimCevabi>(await istek(kim, 'GET', '/satin-alma-taleplerim?sinir=500&kapsam=hepsi')).talepler.find((x) => x.id === id)!;
  const oku = async (id: string): Promise<Talep> => {
    const { talepler } = tamam<{ talepler: Talep[] }>(await istek('satinalma', 'GET', '/satin-alma-acilis'));
    return talepler.find((x) => x.id === id)!;
  };
  const surum = async (id: string) => (await ortam.sahip.tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [id]))!.surum;
  const ac = async (kim: string, kategori = 'Kalite'): Promise<string> =>
    tamam<Talebim>(await istek(kim, 'POST', '/satin-alma-talepleri/hizli-ac', { id: randomUUID(), kategori, tur: 'malzeme', kalemler: [{ ad: 'ORN eldiven', birim: 'çift', miktar: '2' }] })).id;
  const karar = async (kim: string, id: string, k: Karar = {}, eskiSurum?: number) =>
    istek(kim, 'POST', `/satin-alma-talepleri/${id}/talep-onayi`, { sonuc: 'onay', notlar: '', ...k, surum: eskiSurum ?? await surum(id) });
  const ilk = (kim: string, id: string, k: Karar = {}) => karar(kim, id, { asama: 'planlama', ...k });
  const ikinci = (kim: string, id: string, k: Karar = {}) => karar(kim, id, { asama: 'onay', ...k });
  const adimlar = async (id: string) => { const a = (await satir('satinalma', id)).onayAdimlari!; return [a.planlama.hal, a.onay.hal]; };
  const defter = async (id: string) => (await ortam.sahip.sorgu<{ x: string }>(
    "SELECT concat_ws('/', tur, asama, CASE WHEN dort_gozsuz THEN 'dortgozsuz' END, onay_kaldirma) AS x FROM satin_alma_talep_onayi WHERE talep_id = $1 ORDER BY id", [id])).map((r) => r.x);
  const kutu = async (tur: string, id: string): Promise<string[]> => (await ortam.sahip.sorgu<{ k: string }>(
    `SELECT k.kullanici_adi AS k FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id WHERE b.tur = $1 AND b.tekil_anahtar LIKE $2 AND b.yapildi IS NULL ORDER BY 1`, [tur, `%${id}%`])).map((r) => r.k);
  // Onaylar sayfasında kişinin kendi gönderdiği görev; zil ve e-posta gitmez (4663).
  const kendiGorevi = async (kim: string, id: string, tur = ILK) => tamam<OnaylarCevabi>(await istek(kim, 'GET', '/bildirimler/onaylar?durum=bekleyen')).kayitlar
    .find((x) => x.tur === tur && x.yol?.includes(id))?.kendiGonderdi;

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_planlama_onayi');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await girisYap('yonetici');
    for (const [kim, rol] of [['planlama', 'planlama_muduru'], ['planlama2', 'planlama_muduru'], ['mudur', 'mudur'], ['mudur2', 'mudur'], ['satinalma', 'satin_alma'], ['talep', 'kalite'],
      ['vekil', 'planlama_proje'], ['vekil2', 'planlama_proje'], ['ikirol', 'planlama_muduru']] as const) await rolluKisi(kim, rol);
    const mudurRolu = (await ortam.vt.tx((db) => db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'mudur'")))!.id;
    await ortam.vt.tx((db) => rolAta(db, yoneticiId, kisi.ikirol!, mudurRolu));
    await girisYap('ikirol');
    await vekalet('planlama', 'vekil', 'satin-alma.planlama-onayi');
    await girisYap('vekil');
    await vekalet('ikirol', 'vekil2', 'satin-alma.planlama-onayi');
    await girisYap('vekil2');
  });
  after(async () => { await ortam.kaldir(); });
  beforeEach(async () => { await ayar('satin-alma.talep-onayi', true); await ayar('satin-alma.dort-goz', false); await planlamaIster('KLT', true); });

  test('sıra: 1. onay Planlama Müdürü\'nün kutusunda, 2. onaycı ancak ondan sonra haber alır; talep 2. onayla satın almaya geçer', async () => {
    const id = await ac('talep');
    assert.deepEqual([(await satir('satinalma', id)).statu, await adimlar(id)], ['planlama_onayinda', ['bekliyor', 'sirada']]);
    const ilkKutu = await kutu(ILK, id);
    for (const kim of ['planlama', 'planlama2', 'ikirol', 'vekil']) assert.ok(ilkKutu.includes(kim), `${kim}: ${ilkKutu.join()}`);
    for (const kim of ['mudur', 'talep', 'satinalma']) assert.ok(!ilkKutu.includes(kim), kim);
    assert.deepEqual(await kutu(IKINCI, id), []);

    const p = tamam<Talep>(await ilk('planlama', id));
    assert.deepEqual([p.durum, p.statu, await adimlar(id)], ['talep_onayda', 'onay_bekliyor', ['verildi', 'bekliyor']]);
    assert.deepEqual(await kutu(ILK, id), []);
    assert.ok((await kutu(IKINCI, id)).includes('mudur'));
    assert.deepEqual(await onayKarari(ortam.sahip, ILK, `${id}:planlama-onayi`), ['onaylandi', kisi.planlama, null]);

    const o = tamam<Talep>(await ikinci('mudur', id));
    assert.deepEqual([o.durum, await adimlar(id)], ['taslak', ['verildi', 'verildi']]);
    assert.deepEqual(await kutu(IKINCI, id), []);
    assert.deepEqual(await defter(id), ['gonder/planlama_bekliyor', 'gonder/planlama', 'onay']);
    const a = (await satir('talep', id)).onayAdimlari!;
    assert.deepEqual([a.planlama.kisiAdi, a.onay.kisiAdi], ['Deneme planlama', 'Deneme mudur']);
    assert.deepEqual((await satir('satinalma', id)).onaylar?.map((x) => x.ad), ['Deneme mudur'], '1. onay veren, talebi onaylayan sayılmaz');
  });

  test('1. onayı verilmemiş talep hiçbir yerde onaylı görünmez; sayaç ve pano sayısı onayı verecek kişinindir', async () => {
    const sayilar = async () => {
      const ozet = async (kim: string) => tamam<SatinAlmaOzetiCevabi>(await istek(kim, 'GET', '/satin-alma/ozet'));
      return { mudur: (await ozet('mudur')).onayBekleyen!, planlama: (await ozet('planlama')).planlamaBekleyen!, menu: tamam<Record<string, number | null>>(await istek('mudur', 'GET', '/satin-alma-menu-sayaclari')).onaylar! };
    };
    assert.equal(tamam<SatinAlmaOzetiCevabi>(await istek('mudur', 'GET', '/satin-alma/ozet')).planlamaBekleyen, null);
    assert.equal(tamam<SatinAlmaOzetiCevabi>(await istek('planlama', 'GET', '/satin-alma/ozet')).onayBekleyen, null);
    const once = await sayilar();
    const id = await ac('talep');
    assert.deepEqual(await sayilar(), { ...once, planlama: once.planlama + 1 });
    for (const beklenen of ['bekliyor', 'verildi']) {
      assert.deepEqual([(await satir('mudur', id)).onayAdimlari!.planlama.hal, (await satir('mudur', id)).onaylar, (await oku(id)).durum], [beklenen, [], 'talep_onayda']);
      if (beklenen === 'bekliyor') tamam(await ilk('planlama', id));
    }
    assert.deepEqual(await sayilar(), { ...once, mudur: once.mudur + 1, menu: once.menu + 1 });
    tamam(await ikinci('mudur', id));
    assert.deepEqual(await sayilar(), once);
  });

  test('yetki: 1. onayı yalnız Planlama Müdürü ya da vekili, 2. onayı yalnız onaycı verir; onay işlemi olmayan uca giremez', async () => {
    const id = await ac('talep');
    hata(await ilk('mudur', id), 403, ILETILER.planlamaYetkisi);
    for (const kim of ['satinalma', 'talep']) hata(await ilk(kim, id), 403);
    hata(await ikinci('planlama', id, { notlar: 'ORN acil' }), 403, ILETILER.ikinciOnayYetkisi);
    assert.deepEqual([(await satir('planlama2', id)).surum, (await satir('talep', id)).surum !== undefined], [await surum(id), true], '1. onaycı listeden onaylayabilmek için sürümü alır');
    const v = tamam<Talep>(await ilk('vekil', id));
    assert.ok(v.hareketler.some((h) => h.metin === '1. onay (planlama) verildi (vekaleten Deneme planlama adına)'), JSON.stringify(v.hareketler));
    assert.equal((await satir('talep', id)).onayAdimlari!.planlama.vekaletenAdi, 'Deneme planlama');
    hata(await ilk('planlama', id), 422, ILETILER.planlamaSirasi);
    assert.equal((await satir('planlama2', id)).surum, undefined, '1. onaydan sonra yapacağı iş yok');
    tamam(await ikinci('mudur', id));
  });

  test('aşamasız (eski sekme) istek 1. onayı bekleyen talepte hiçbir onayı vermez, 1. onaydan sonra 2. onaydır', async () => {
    const id = await ac('talep');
    for (const kim of ['mudur', 'planlama', 'ikirol']) hata(await karar(kim, id), 422, ILETILER.planlamaBekliyor);
    assert.deepEqual(await defter(id), ['gonder/planlama_bekliyor']);
    tamam(await ilk('planlama', id));
    assert.equal(tamam<Talep>(await karar('mudur', id)).durum, 'taslak');
  });

  test('2. onaycı 1. onayı beklemeden yalnız gerekçeyle onaylar; kayda yazılır, planlamanın görevi kapanır', async () => {
    const id = await ac('talep');
    hata(await ikinci('mudur', id), 400, ILETILER.beklemedenGerekce);
    const o = tamam<Talep>(await ikinci('mudur', id, { notlar: 'ORN tezgah duruyor' }));
    assert.deepEqual([o.durum, await adimlar(id), await kutu(ILK, id), await kutu(IKINCI, id)], ['taslak', ['beklenmedi', 'verildi'], [], []]);
    assert.ok(o.hareketler.some((h) => h.metin === 'Talep onaylandı; planlama onayı beklenmedi: ORN tezgah duruyor'), JSON.stringify(o.hareketler));
  });

  test('ret: 1. onayda not zorunlu, talep sahibine döner; yeniden gönderim, 2. onayda ret ve onayı kaldırma 1. onaydan başlatır', async () => {
    const id = await ac('talep');
    hata(await ilk('planlama', id, { sonuc: 'ret' }), 400);
    tamam(await ilk('planlama', id, { sonuc: 'ret', notlar: 'ORN miktar fazla' }));
    const r = await satir('talep', id);
    assert.deepEqual([r.talepOnayiReddi, r.duzenlenebilir, await adimlar(id), await kutu(IKINCI, id)], ['ORN miktar fazla', true, ['ret', 'sirada'], []]);
    hata(await ikinci('mudur', id, { notlar: 'ORN' }), 422, ILETILER.talepOnayiSirasi);
    const gonder = async () => tamam(await istek('talep', 'POST', `/satin-alma-talepleri/${id}/onaya-gonder`, { surum: await surum(id) }));
    await gonder();
    assert.deepEqual([await adimlar(id), (await kutu(ILK, id)).includes('planlama')], [['bekliyor', 'sirada'], true]);
    tamam(await ilk('planlama', id));
    tamam(await ikinci('mudur', id, { sonuc: 'ret', notlar: 'ORN bekle' }));
    assert.deepEqual(await adimlar(id), ['verildi', 'ret']);
    await gonder();
    assert.deepEqual(await adimlar(id), ['bekliyor', 'sirada']);
    tamam(await ilk('planlama', id));
    tamam(await ikinci('mudur', id));
    tamam(await istek('mudur', 'POST', `/satin-alma-talepleri/${id}/onayi-kaldir`, { surum: await surum(id), gerekce: 'ORN yanlış malzeme' }));
    assert.deepEqual(await adimlar(id), ['kaldirildi', 'kaldirildi']);
    await gonder();
    assert.deepEqual(await adimlar(id), ['bekliyor', 'sirada']);
  });

  test('1. onay yetkisi olanın kendi talebi de 1. onayı bekler; onayı ayrıca verir, kayıt dört gözsüzdür ve "sayılır" görünmez', async () => {
    const id = await ac('planlama');
    assert.deepEqual([await adimlar(id), await defter(id)], [['bekliyor', 'sirada'], ['gonder/planlama_bekliyor']]);
    assert.deepEqual([await kendiGorevi('planlama', id), (await kutu(ILK, id)).includes('planlama2'), await kutu(IKINCI, id)], ['onaylayabilir', true, []]);
    tamam(await ilk('planlama', id));
    const p = (await satir('planlama', id)).onayAdimlari!.planlama;
    assert.deepEqual([p.hal, p.kisiAdi, p.acan, await defter(id)], ['verildi', 'Deneme planlama', false, ['gonder/planlama_bekliyor', 'gonder/planlama/dortgozsuz']]);
    const [gonderim, onay] = await ortam.sahip.sorgu<{ z: string }>("SELECT to_json(zaman) #>> '{}' AS z FROM satin_alma_talep_onayi WHERE talep_id = $1 ORDER BY id", [id]);
    assert.equal(p.zaman, onay!.z);
    assert.notEqual(p.zaman, gonderim!.z, 'zaman düğmeye basıldığı andır');
    assert.deepEqual([await kutu(ILK, id), (await kutu(IKINCI, id)).includes('mudur')], [[], true]);
  });

  test('iki onay yetkisi olan kendi talebine iki onayı ayrı ayrı verir; ilkinden sonra talep satın almaya düşmez', async () => {
    const id = await ac('ikirol');
    assert.deepEqual(await adimlar(id), ['bekliyor', 'sirada']);
    const p = tamam<Talep>(await ilk('ikirol', id));
    assert.deepEqual([p.durum, await adimlar(id)], ['talep_onayda', ['verildi', 'bekliyor']]);
    assert.equal(await kendiGorevi('ikirol', id, IKINCI), 'onaylayabilir', '2. onayın görevi de kendisine düşer');
    assert.equal(tamam<Talep>(await ikinci('ikirol', id)).durum, 'taslak');
    assert.deepEqual(await defter(id), ['gonder/planlama_bekliyor', 'gonder/planlama/dortgozsuz', 'onay/dortgozsuz']);
  });

  test('dört göz açıkken kendi talebinin 1. onayını veremez, görevi "başkası onaylar" görünür; vekil de adına veremez', async () => {
    await ayar('satin-alma.dort-goz', true);
    const id = await ac('planlama');
    assert.deepEqual([await adimlar(id), await kendiGorevi('planlama', id)], [['bekliyor', 'sirada'], 'baskasi-onaylar']);
    hata(await ilk('planlama', id), 403, ILETILER.talepOnayiDortGoz);
    hata(await ilk('vekil', id), 403, ILETILER.dortGozTalepEden);
    tamam(await ilk('planlama2', id));
    const vekilinki = await ac('vekil');
    assert.deepEqual(await adimlar(vekilinki), ['bekliyor', 'sirada'], 'vekaletle gelen yetki kendi talebini onaylatmaz');
  });

  test('1. onay yetkisi olan reddedilen talebini yeniden gönderince de 1. onay beklenir', async () => {
    const id = await ac('planlama');
    tamam(await ilk('planlama2', id, { sonuc: 'ret', notlar: 'ORN miktar fazla' }));
    tamam(await istek('planlama', 'POST', `/satin-alma-talepleri/${id}/onaya-gonder`, { surum: await surum(id) }));
    assert.deepEqual([await adimlar(id), (await defter(id)).at(-1), await kutu(IKINCI, id)], [['bekliyor', 'sirada'], 'gonder/planlama_bekliyor', []]);
  });

  test('gönderimle aynı anda yazılmış eski 1. onay geçerli kalır, "açan" görünür; talep 2. onayla sürer', async () => {
    const id = await ac('planlama');
    await ortam.sahip.sorgu(`INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id, asama, dort_gozsuz)
      VALUES ($1, 'gonder', $2, 'planlama_bekliyor', false), ($1, 'gonder', $2, 'planlama', true)`, [id, kisi.planlama]);
    assert.deepEqual([await adimlar(id), (await satir('planlama', id)).onayAdimlari!.planlama.acan], [['verildi', 'bekliyor'], true]);
    assert.equal(tamam<Talep>(await ikinci('mudur', id)).durum, 'taslak');
    assert.equal((await satir('planlama', id)).onayAdimlari!.planlama.acan, true);
  });

  test('dört göz: 1. onayı veren ve adına verilen 2. onayı veremez; kapalıyken verir ve dört gözsüz işaretlenir', async () => {
    const kapali = await ac('talep');
    tamam(await ilk('ikirol', kapali));
    tamam(await ikinci('ikirol', kapali));
    assert.deepEqual(await defter(kapali), ['gonder/planlama_bekliyor', 'gonder/planlama', 'onay/dortgozsuz']);
    await ayar('satin-alma.dort-goz', true);
    const acik = await ac('talep');
    tamam(await ilk('ikirol', acik));
    assert.equal((await satir('ikirol', acik)).planlayanOnaylayamaz, true);
    hata(await ikinci('ikirol', acik), 403, ILETILER.planlayanOnaylayamaz);
    tamam(await ikinci('mudur', acik));
    // İki rollünün vekili 1. onayı onun adına verdiyse o da 2. onayı veremez.
    const adina = await ac('talep');
    tamam(await ilk('vekil2', adina));
    assert.equal((await satir('talep', adina)).onayAdimlari!.planlama.vekaletenAdi, 'Deneme ikirol');
    hata(await ikinci('ikirol', adina), 403, ILETILER.planlayanOnaylayamaz);
    tamam(await ikinci('mudur', adina));
  });

  test('eş zamanlı 1. onay ile gerekçeli 2. onaydan yalnız biri yazılır', async () => {
    const id = await ac('talep');
    const gorulen = await surum(id);
    const kodlar = (await Promise.all([
      karar('planlama', id, { asama: 'planlama' }, gorulen), karar('mudur', id, { asama: 'onay', notlar: 'ORN acil' }, gorulen),
    ])).map((r) => r.statusCode).sort();
    assert.deepEqual([kodlar, (await defter(id)).length], [[200, 409], 2]);
  });

  test('1. onaydan sonra sahibi çizim eklerse 1. onay yeniden istenir; Planlama Müdürü\'nün kendi çizimi kendi onayını düşürmez', async () => {
    const icerik = Buffer.from('%PDF-1.7\nORN talep çizimi');
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const bagla = async (kim: string, id: string) => {
      tamam(await istek(kim, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
      tamam(await istek(kim, 'POST', `/satin-alma-talepleri/${id}/cizim-bagla`, { ozet, dosyaAdi: 'orn-cizim.pdf' }));
    };
    const id = await ac('talep');
    tamam(await ilk('planlama', id));
    const gorulen = await surum(id);
    await bagla('talep', id);
    assert.deepEqual([await adimlar(id), await kutu(IKINCI, id), (await kutu(ILK, id)).includes('planlama')], [['bekliyor', 'sirada'], [], true]);
    assert.equal((await karar('mudur', id, { asama: 'onay' }, gorulen)).statusCode, 409);
    tamam(await ilk('planlama', id));
    assert.ok((await kutu(IKINCI, id)).includes('mudur'));
    const kendi = await ac('planlama');
    tamam(await ilk('planlama', kendi));
    await bagla('planlama', kendi);
    assert.deepEqual(await adimlar(kendi), ['verildi', 'bekliyor']);
  });

  test('iptal görevi kapatır; geri alınan talep kaldığı onayda bekler ve görevi yeniden açılır', async () => {
    const iptalVeGeri = async (id: string, tur: string, kim: string) => {
      const t = await oku(id);
      const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, talepOnaylari: _t, ...govde } = t;
      tamam(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/kaydet`, { ...govde, durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
      assert.deepEqual([await kutu(ILK, id), await kutu(IKINCI, id)], [[], []]);
      tamam(await istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/iptali-geri-al`, { surum: await surum(id), gerekce: 'ORN gerekli' }));
      assert.ok((await kutu(tur, id)).includes(kim), `${tur} ${kim}`);
    };
    const id = await ac('talep');
    await iptalVeGeri(id, ILK, 'planlama');
    assert.deepEqual([await adimlar(id), await kutu(IKINCI, id)], [['bekliyor', 'sirada'], []]);
    tamam(await ilk('planlama', id));
    await iptalVeGeri(id, IKINCI, 'mudur');
    assert.deepEqual([await adimlar(id), await kutu(ILK, id)], [['verildi', 'bekliyor'], []]);
  });

  test('planlama onayı istemeyen kategoride talep doğrudan 2. onaya gider; yoldaki talep ayar değişse de yolunu değiştirmez', async () => {
    const yoldaki = await ac('talep');
    await planlamaIster('KLT', false);
    const id = await ac('talep');
    assert.deepEqual([await adimlar(id), await defter(id), await kutu(ILK, id), (await kutu(IKINCI, id)).includes('mudur')], [['gerekmedi', 'bekliyor'], ['gonder'], [], true]);
    assert.deepEqual(await adimlar(yoldaki), ['bekliyor', 'sirada']);
    await planlamaIster('KLT', true);
    assert.equal(tamam<Talep>(await karar('mudur', id)).durum, 'taslak');
    tamam(await ilk('planlama', yoldaki));
  });

  test('planlama onayı istemeyen kategoride onaylanan talep isteyen kategoriye geçirilemez; tersi serbesttir', async () => {
    const kategoriYaz = async (id: string, kategori: string) => {
      const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, talepOnaylari: _t, ...govde } = await oku(id);
      return istek('satinalma', 'POST', `/satin-alma-talepleri/${id}/kaydet`, { ...govde, kategori });
    };
    const baska = (await ortam.sahip.tek<{ ad: string }>("SELECT ad FROM satin_alma_kategori_kurali WHERE on_kod = 'SRF'"))!.ad;
    const iki = await ac('talep');
    tamam(await ilk('planlama', iki));
    tamam(await ikinci('mudur', iki));
    await planlamaIster('KLT', false);
    const tek = await ac('talep');
    tamam(await karar('mudur', tek));
    hata(await kategoriYaz(tek, baska), 422, ILETILER.kategoriPlanlamaIster);
    tamam(await kategoriYaz(iki, baska));
    // Birleştirmek kuralı atlatmaz: onay kaynakların defterinden okunur.
    const bir = await ac('talep');
    tamam(await karar('mudur', bir));
    await planlamaIster('KLT', true);
    const ikiOnayli = [await ac('talep'), await ac('talep'), await ac('talep')] as const;
    for (const id of ikiOnayli) { tamam(await ilk('planlama', id)); tamam(await ikinci('mudur', id)); }
    await planlamaIster('KLT', false);
    const birlestir = async (talepIdleri: string[]) => tamam<Talep>(await istek('satinalma', 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri })).id;
    const no = (await oku(bir)).no;
    hata(await kategoriYaz(await birlestir([ikiOnayli[0], bir]), baska), 422, ILETILER.kaynakPlanlamaIster(no));
    tamam(await kategoriYaz(await birlestir([ikiOnayli[1], ikiOnayli[2]]), baska));
    await planlamaIster('SRF', false);
    try { tamam(await kategoriYaz(tek, baska)); } finally { await planlamaIster('SRF', true); }
  });

  test('hatırlatma bekleyen onayı verecek kişiye gider: 1. onayda planlamaya, ondan sonra onaycıya', async () => {
    const geriAl = async (id: string) => {
      await ortam.sahip.sorgu('ALTER TABLE satin_alma_talep_onayi DISABLE TRIGGER satin_alma_talep_onayi_yalniz_ekleme');
      try { await ortam.sahip.sorgu('UPDATE satin_alma_talep_onayi SET zaman = zaman - make_interval(days => 20) WHERE talep_id = $1', [id]); }
      finally { await ortam.sahip.sorgu('ALTER TABLE satin_alma_talep_onayi ENABLE TRIGGER satin_alma_talep_onayi_yalniz_ekleme'); }
    };
    const [H1, H2] = ['satin-alma.hatirlatma-planlama-onayi', 'satin-alma.hatirlatma-taslak-bekliyor'];
    await ortam.sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) SELECT x, true FROM unnest($1::text[]) x ON CONFLICT (tur) DO UPDATE SET acik = true", [[H1, H2]]);
    const alan = async (tur: string, id: string) => (await ortam.sahip.sorgu<{ k: string }>(
      'SELECT DISTINCT k.kullanici_adi AS k FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id WHERE b.tur = $1 AND b.tekil_anahtar LIKE $2 ORDER BY 1', [tur, `%${id}%`])).map((r) => r.k);
    const id = await ac('talep');
    await geriAl(id);
    await ortam.vt.tx((db) => hatirlatmalariYenile(db));
    const planlama = await alan(H1, id);
    assert.ok(planlama.includes('planlama') && planlama.includes('vekil') && !planlama.includes('mudur'), planlama.join());
    assert.deepEqual(await alan(H2, id), []);
    tamam(await ilk('planlama', id));
    await ortam.vt.tx((db) => hatirlatmalariYenile(db));
    assert.deepEqual(await alan(H2, id), [], 'süre 1. onayın verilişinden sayılır');
    await geriAl(id);
    await ortam.vt.tx((db) => hatirlatmalariYenile(db));
    const onayci = await alan(H2, id);
    assert.ok(onayci.includes('mudur') && !onayci.includes('planlama'), onayci.join());
  });

  test('defter kısıtları: aşama yalnız gönderimde ve 1. onay reddinde; dört gözsüz işareti 1. onayda da yazılır', async () => {
    const id = await ac('talep');
    const yaz = (tur: string, asama: string | null, dortGozsuz: boolean) => ortam.sahip.sorgu(
      "INSERT INTO satin_alma_talep_onayi (talep_id, tur, kisi_id, notlar, asama, dort_gozsuz) VALUES ($1, $2, $3, 'ORN', $4, $5)", [id, tur, kisi.mudur, asama, dortGozsuz]);
    await assert.rejects(yaz('onay', 'planlama', false), /satin_alma_talep_onayi_asama/);
    await assert.rejects(yaz('ret', 'planlama_bekliyor', false), /satin_alma_talep_onayi_asama/);
    await assert.rejects(yaz('gonder', 'planlama_bekliyor', true), /satin_alma_talep_onayi_dort_gozsuz_onayda/);
    await assert.rejects(yaz('gonder', null, true), /satin_alma_talep_onayi_dort_gozsuz_onayda/);
    await yaz('gonder', 'planlama', true);
    await yaz('ret', 'planlama', false);
  });

  test('parçalı gönderimde ayrılan talebe onay defteri 1. onayıyla birlikte geçer', async () => {
    const id = await ac('talep');
    tamam(await ilk('planlama', id));
    tamam(await ikinci('mudur', id));
    const hedef = await ac('talep');
    const oku2 = (t: string) => ortam.sahip.sorgu<{ tur: string; asama: string | null; kisi: number }>(
      'SELECT tur, asama, kisi_id AS kisi FROM satin_alma_talep_onayi WHERE talep_id = $1 ORDER BY id', [t]);
    const kendi = await oku2(hedef);
    await ortam.vt.tx((db) => talepOnaylariniKopyala(db, id, hedef));
    assert.deepEqual(await oku2(hedef), [...kendi, ...await oku2(id)]);
    assert.deepEqual(await adimlar(hedef), ['verildi', 'verildi']);
  });
});
