import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import {
  onRotaAktarCevabi, onRotaAktarimCevabi, onRotaCevabi, onRotaListeCevabi, onRotaSecenekleriCevabi, type OnRotaEkleGovdesi, type OnRotaOperasyonGirdisi,
} from '#paylasilan/sozlesme/proses-on-rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { onRotaOzeti } from './disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 3958 dilim 1: ön rota (matris + operasyon sırası). Okuma proses.oku, yazma ve onay proses.on-rota-yaz (3958-3 a).
describe('proses: ön rota (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let parca = 0;
  let istasyonA = 0;
  let istasyonB = 0;
  let makineA1 = 0;
  let makineA2 = 0;
  let makineB1 = 0;
  const cerez: Record<string, string> = {};

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez[kim] ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function tamam<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek<T>(kim, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yontem} ${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  }
  async function giris(ad: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez[ad] = String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yoneticiId, id, r.id);
    });
    await giris(ad);
  }
  const op = (ek: Partial<OnRotaOperasyonGirdisi> & Pick<OnRotaOperasyonGirdisi, 'opNo' | 'sinif'>): OnRotaOperasyonGirdisi => ({
    operasyonTipiId: null, tanim: null, disIslem: null, disTur: null, standart: null, istasyonId: null, makineIdleri: [], aparat: null, takim: null, takimNotu: null,
    olcumAleti: null, ayarDk: null, birimDk: null, onerilenAyarDk: null, onerilenBirimDk: null, ...ek,
  });
  const govde = (ek: Partial<OnRotaEkleGovdesi> = {}): OnRotaEkleGovdesi => ({
    tanim: 'ORN mil', malzemeNo: null, hamMalzeme: 'ORN-AL-7075', hamOlcu: 'Ø40 x 120', sartnameNotu: null,
    ustId: null, balonNo: null, miktar: null, teminTipi: 'uretim', sertifikalar: [], notlar: null,
    operasyonlar: [
      op({ opNo: 10, sinif: 'torna', istasyonId: istasyonA, makineIdleri: [makineA1, makineA2], aparat: 'mevcut', takim: 'yeni', ayarDk: 30, birimDk: 4.5 }),
      op({ opNo: 20, sinif: 'freze', makineIdleri: [makineB1], aparat: 'yeni', takim: 'bilinmiyor', olcumAleti: 'gerekli', ayarDk: 45 }),
      op({ opNo: 30, sinif: 'dis', disIslem: 'Eloksal', disTur: 'yuzey-kaplama', standart: 'ORN-STD-01' }),
    ],
    ...ek,
  });

  before(async () => {
    ortam = await testVeritabaniKur('proses_onrota');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('planlama', 'planlama_muduru');
    await kisi('kalite', 'kalite');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-OR-', 0) ON CONFLICT (onek) DO NOTHING");
    parca = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('or-parca', 'mamul', 'ORN-OR-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'or-parca', com: { ad: 'ORN parça' } }), yoneticiId]))!.no;
    const merkez = await tamam<{ id: number }>('yonetici', 'POST', '/is-merkezleri', { kod: 'OR-IM', ad: 'Deneme merkez', aciklama: null });
    istasyonA = (await tamam<{ id: number }>('yonetici', 'POST', '/istasyonlar', { kod: 'OR-TORNA', ad: 'Deneme torna', isMerkeziId: merkez.id })).id;
    istasyonB = (await tamam<{ id: number }>('yonetici', 'POST', '/istasyonlar', { kod: 'OR-FREZE', ad: 'Deneme freze', isMerkeziId: merkez.id })).id;
    makineA1 = (await tamam<{ id: number }>('yonetici', 'POST', '/makineler', { kod: 'ORN-T-01', ad: 'Deneme torna 1', istasyonId: istasyonA })).id;
    makineA2 = (await tamam<{ id: number }>('yonetici', 'POST', '/makineler', { kod: 'ORN-T-02', ad: 'Deneme torna 2', istasyonId: istasyonA })).id;
    makineB1 = (await tamam<{ id: number }>('yonetici', 'POST', '/makineler', { kod: 'ORN-F-01', ad: 'Deneme freze 1', istasyonId: istasyonB })).id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yetki (3958-3 a): proses mühendisi ve planlama yazar; kalite okur ama ekleyemez ve kaydedemez (403); oturumsuz 401', async () => {
    assert.equal((await istek('kalite', 'POST', '/proses/on-rotalar/ekle', govde())).durum, 403);
    assert.equal((await istek('yok', 'GET', '/proses/on-rotalar')).durum, 401);
    const p = await tamam<{ id: number }>('planlama', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN planlama parçası' }));
    const kalitedenKaydet = await istek('kalite', 'POST', `/proses/on-rotalar/${String(p.id)}/kaydet`, { surum: 1, ...govde({ tanim: 'ORN kalite' }) });
    assert.equal(kalitedenKaydet.durum, 403, 'kaydet yazma yetkisi ister');
    const l = onRotaListeCevabi.parse(await tamam('kalite', 'GET', '/proses/on-rotalar')).onRotalar;
    assert.deepEqual(l.map((x) => [x.id, x.tanim, x.durum, x.guncelleyen]), [[p.id, 'ORN planlama parçası', 'taslak', 'Deneme planlama']]);
    const s = onRotaSecenekleriCevabi.parse(await tamam('kalite', 'GET', '/proses/on-rota-secenekleri'));
    assert.deepEqual(s.makineler.filter((m) => m.kod.startsWith('ORN-')).map((m) => [m.kod, m.istasyonId]),
      [['ORN-F-01', istasyonB], ['ORN-T-01', istasyonA], ['ORN-T-02', istasyonA]].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
  });

  test('matris (3958-4 a): sayılar operasyonlardan; istasyon makineden dolar; kartsız parçada yeni NC null, kartlıda sayılır', async () => {
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde());
    const r = onRotaCevabi.parse(await tamam('proses', 'GET', `/proses/on-rotalar/${String(id)}`)).onRota;
    assert.deepEqual(r.operasyonlar.map((x) => [x.opNo, x.istasyon?.kod ?? null, x.makineler.map((m) => m.kod), x.onayliNc]),
      [[10, 'OR-TORNA', ['ORN-T-01', 'ORN-T-02'], null], [20, 'OR-FREZE', ['ORN-F-01'], null], [30, null, [], null]]);
    assert.deepEqual(r.ozet, {
      operasyon: 3, torna: 1, freze: 1, besEksen: 0, dis: { sayi: 1, islemler: ['Eloksal'] }, isilIslem: [], yuzeyKaplama: ['Eloksal'], yeniAparat: 1, yeniTakim: 1, yeniNc: null,
      olcumAleti: 1, bilinmiyor: 1, ayarDk: '75.00', birimDk: '4.50', sureEksik: 2,
      makineler: [{ id: makineB1, kod: 'ORN-F-01' }, { id: makineA1, kod: 'ORN-T-01' }, { id: makineA2, kod: 'ORN-T-02' }], standartlar: ['ORN-STD-01'],
    });
    await tamam('proses', 'POST', `/proses/on-rotalar/${String(id)}/kaydet`, { surum: r.surum, ...govde({ malzemeNo: parca }) });
    const k = onRotaCevabi.parse(await tamam('proses', 'GET', `/proses/on-rotalar/${String(id)}`)).onRota;
    assert.deepEqual([k.malzeme?.kod, k.ozet.yeniNc, k.operasyonlar.map((x) => x.onayliNc)], ['ORN-OR-00001', 2, [false, false, null]]);
  });

  test('kurallar: dış operasyonun istasyonu, iç operasyonun dış işlemi, başka istasyonun makinesi ve aynı OP reddedilir (400)', async () => {
    const red = async (operasyonlar: OnRotaOperasyonGirdisi[]) => (await istek('proses', 'POST', '/proses/on-rotalar/ekle', govde({ operasyonlar }))).durum;
    assert.equal(await red([op({ opNo: 10, sinif: 'dis', istasyonId: istasyonA })]), 400);
    assert.equal(await red([op({ opNo: 10, sinif: 'torna', disIslem: 'Eloksal' })]), 400);
    assert.equal(await red([op({ opNo: 10, sinif: 'torna', istasyonId: istasyonA, makineIdleri: [makineB1] })]), 400);
    assert.equal(await red([op({ opNo: 10, sinif: 'torna' }), op({ opNo: 10, sinif: 'freze' })]), 400);
    assert.equal(await red([op({ opNo: 10, sinif: 'torna', makineIdleri: [makineA1, makineA1] })]), 400);
    assert.equal(await red([op({ opNo: 10, sinif: 'torna', takimNotu: 'ORN not' })]), 400);
  });

  test('sürüm ve onay: eski sürüm 409; operasyonsuz onaylanmaz; onaylı düzenlenince taslağa döner, onay düşer', async () => {
    const bos = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde({ operasyonlar: [] }));
    assert.equal((await istek('proses', 'POST', `/proses/on-rotalar/${String(bos.id)}/onayla`, { surum: bos.surum })).durum, 400);

    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde());
    const yol = `/proses/on-rotalar/${String(e.id)}`;
    assert.equal((await istek('kalite', 'POST', `${yol}/onayla`, { surum: e.surum })).durum, 403);
    assert.equal((await istek('proses', 'POST', `${yol}/onayla`, { surum: e.surum + 1 })).durum, 409);
    const onay = await tamam<{ surum: number }>('planlama', 'POST', `${yol}/onayla`, { surum: e.surum });
    const a = onRotaCevabi.parse(await tamam('proses', 'GET', yol)).onRota;
    assert.deepEqual([a.durum, a.onaylayan, a.onay !== null, a.surum], ['onayli', 'Deneme planlama', true, onay.surum]);
    assert.equal((await istek('proses', 'POST', `${yol}/onayla`, { surum: onay.surum })).durum, 400, 'onaylı yeniden onaylanmaz');

    assert.equal((await istek('proses', 'POST', `${yol}/kaydet`, { surum: e.surum, ...govde() })).durum, 409);
    await tamam('proses', 'POST', `${yol}/kaydet`, { surum: onay.surum, ...govde({ sartnameNotu: 'ORN not' }) });
    const t = onRotaCevabi.parse(await tamam('proses', 'GET', yol)).onRota;
    assert.deepEqual([t.durum, t.onaylayan, t.onay, t.sartnameNotu, t.operasyonlar.length], ['taslak', null, null, 'ORN not', 3]);
  });

  test('ağaç (3958-5 b): alt parça üst başına miktarla bağlanır; liste ağaç sırasında, seviyeli; döngü ve alım operasyonu reddedilir', async () => {
    const kok = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN pompa grubu', operasyonlar: [] }));
    const alt = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle',
      govde({ tanim: 'ORN gövde', ustId: kok.id, balonNo: 1, miktar: 2, sertifikalar: ['en10204-3.1', 'fai'] }));
    const civata = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle',
      govde({ tanim: 'ORN cıvata', ustId: kok.id, balonNo: 3, miktar: 6, teminTipi: 'alim', operasyonlar: [] }));
    assert.equal((await istek('proses', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN alım', ustId: kok.id, miktar: 1, teminTipi: 'alim' }))).durum, 400, 'alım operasyonsuz');
    assert.equal((await istek('proses', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN eksik', ustId: kok.id, operasyonlar: [] }))).durum, 400, 'miktarsız alt');
    assert.equal((await istek('proses', 'POST', `/proses/on-rotalar/${String(kok.id)}/kaydet`,
      { surum: kok.surum, ...govde({ tanim: 'ORN pompa grubu', ustId: alt.id, miktar: 1, operasyonlar: [] }) })).durum, 400, 'döngü');
    const l = onRotaListeCevabi.parse(await tamam('proses', 'GET', '/proses/on-rotalar')).onRotalar;
    const i = l.findIndex((x) => x.id === kok.id);
    assert.deepEqual(l.slice(i, i + 3).map((x) => [x.id, x.seviye, x.balonNo, x.miktar, x.teminTipi]),
      [[kok.id, 0, null, null, 'uretim'], [alt.id, 1, 1, '2.000', 'uretim'], [civata.id, 1, 3, '6.000', 'alim']]);
    const a = onRotaCevabi.parse(await tamam('proses', 'GET', `/proses/on-rotalar/${String(alt.id)}`)).onRota;
    assert.deepEqual([a.seviye, a.ustId, a.sertifikalar], [1, kok.id, ['en10204-3.1', 'fai']]);
  });

  test('NC yalnız talaşlıda (4183): talaşlı olmayan tipteki iç operasyon NC istemez, yeni NC saymaz; seçenekler tip grubunu verir', async () => {
    const tipler = onRotaSecenekleriCevabi.parse(await tamam('proses', 'GET', '/proses/on-rota-secenekleri')).operasyonTipleri;
    const talasli = tipler.find((t) => t.grup === 'TAL');
    const kaynak = tipler.find((t) => t.grup === 'KYN');
    assert.ok(talasli !== undefined && kaynak !== undefined, 'katalogda talaşlı ve kaynak tipi olmalı');
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde({
      tanim: 'ORN kaynaklı parça', malzemeNo: parca,
      operasyonlar: [
        op({ opNo: 10, sinif: 'freze', operasyonTipiId: talasli.id, istasyonId: istasyonB }),
        op({ opNo: 20, sinif: 'diger', operasyonTipiId: kaynak.id, istasyonId: istasyonA }),
        op({ opNo: 30, sinif: 'olcum' }),
      ],
    }));
    const r = onRotaCevabi.parse(await tamam('proses', 'GET', `/proses/on-rotalar/${String(id)}`)).onRota;
    assert.deepEqual(r.operasyonlar.map((x) => [x.opNo, x.ncGerekir, x.onayliNc]), [[10, true, false], [20, false, null], [30, false, null]]);
    assert.equal(r.ozet.yeniNc, 1);
  });

  test('seçenekler (4313-8): tipin varsayılan istasyonu verilir; varsayılansız tipte ve pasif istasyonda null', async () => {
    const pasif = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) SELECT 'OR-PASIF', 'Deneme pasif', is_merkezi_id, false FROM istasyon WHERE id = $1 RETURNING id", [istasyonA]))!.id;
    for (const [kod, varsayilan] of [['ORN-VI-A', istasyonA], ['ORN-VI-YOK', null], ['ORN-VI-PAS', pasif]] as const) {
      await o().sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup, aktif, varsayilan_istasyon_id) VALUES ($1, $1, 'TAL', true, $2)", [kod, varsayilan]);
    }
    const s = onRotaSecenekleriCevabi.parse(await tamam('proses', 'GET', '/proses/on-rota-secenekleri'));
    assert.deepEqual(s.operasyonTipleri.filter((t) => t.kod.startsWith('ORN-VI-')).map((t) => [t.kod, t.varsayilanIstasyonId]).sort(),
      [['ORN-VI-A', istasyonA], ['ORN-VI-PAS', null], ['ORN-VI-YOK', null]]);
    assert.equal(s.istasyonlar.some((i) => i.id === pasif), false, 'pasif istasyon seçenek değildir');
  });

  test('rotaya aktarım (3958-6 b): yalnız onaylı ve kartlı; önizleme taslağın kendisi; aktarınca rota taslağı açılır, ön rota donar', async () => {
    const tip = onRotaSecenekleriCevabi.parse(await tamam('proses', 'GET', '/proses/on-rota-secenekleri')).operasyonTipleri[0];
    assert.ok(tip !== undefined, 'katalogda operasyon tipi olmalı');
    const ops = [
      op({ opNo: 10, sinif: 'torna', operasyonTipiId: tip.id, tanim: 'Kaba torna', istasyonId: istasyonA, makineIdleri: [makineA1], ayarDk: 30, birimDk: 4.5 }),
      op({ opNo: 20, sinif: 'dis', operasyonTipiId: tip.id, disIslem: 'ORN eloksal', disTur: 'yuzey-kaplama' }),
    ];
    const kartsiz = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN kartsız', operasyonlar: ops }));
    const k1 = await tamam<{ id: number; surum: number }>('proses', 'POST', `/proses/on-rotalar/${String(kartsiz.id)}/onayla`, { surum: kartsiz.surum });
    assert.match(onRotaAktarimCevabi.parse(await tamam('proses', 'GET', `/proses/on-rotalar/${String(kartsiz.id)}/aktarim`)).red ?? '', /kart/);
    assert.equal((await istek('proses', 'POST', `/proses/on-rotalar/${String(kartsiz.id)}/aktar`, { surum: k1.surum })).durum, 400);

    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN aktarılan', malzemeNo: parca, operasyonlar: ops }));
    await tamam('proses', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN alt kartsız', ustId: e.id, miktar: 2, operasyonlar: [] }));
    const yol = `/proses/on-rotalar/${String(e.id)}`;
    assert.match(onRotaAktarimCevabi.parse(await tamam('proses', 'GET', `${yol}/aktarim`)).red ?? '', /onaylı/, 'taslak aktarılmaz');
    assert.equal((await istek('kalite', 'GET', `${yol}/aktarim`)).durum, 403);
    const onay = await tamam<{ id: number; surum: number }>('proses', 'POST', `${yol}/onayla`, { surum: e.surum });
    const on = onRotaAktarimCevabi.parse(await tamam('proses', 'GET', `${yol}/aktarim`));
    assert.deepEqual([on.red, on.hatalar, on.hedef?.acikTaslakVar], [null, [], false]);
    assert.deepEqual(on.adimlar.map((a) => [a.ad, a.kaynak, a.ayarDk, a.islemDk, a.makineler]), [
      ['Kaba torna', 'OR-TORNA', 30, 4.5, ['ORN-T-01']], ['ORN eloksal', 'Fason', null, null, []],
    ]);
    assert.deepEqual(on.uyarilar, ['ORN alt kartsız: parça kartı yok, girdi olarak aktarılmaz.']);

    assert.equal((await istek('kalite', 'POST', `${yol}/aktar`, { surum: onay.surum })).durum, 403);
    assert.equal((await istek('proses', 'POST', `${yol}/aktar`, { surum: onay.surum - 1 })).durum, 409);
    const a = onRotaAktarCevabi.parse(await tamam('proses', 'POST', `${yol}/aktar`, { surum: onay.surum }));
    const rev = await o().sahip.tek<{ kaynak_on_rota_id: number; kaynak_on_rota_surumu: number; rota_id: number }>(
      'SELECT kaynak_on_rota_id, kaynak_on_rota_surumu, rota_id FROM rota_revizyonu WHERE id = $1', [a.revizyonId]);
    assert.deepEqual([rev?.kaynak_on_rota_id, rev?.kaynak_on_rota_surumu, rev?.rota_id], [e.id, onay.surum, a.rotaId]);
    const t = onRotaCevabi.parse(await tamam('proses', 'GET', yol)).onRota;
    assert.deepEqual([t.durum, t.surum], ['aktarildi', a.surum]);
    assert.equal((await istek('proses', 'POST', `${yol}/kaydet`, { surum: a.surum, ...govde({ malzemeNo: parca }) })).durum, 400, 'aktarılan düzenlenmez');
    assert.equal((await istek('proses', 'POST', `${yol}/aktar`, { surum: a.surum })).durum, 400, 'ikinci kez aktarılmaz');
  });

  // 4298 D1c: GKK ve kaynağında muayene ön rotada dış tür olarak kaydedilir (göç kısıtı genişledi); aktarımda GKK "Dış kontrol",
  // kaynağında muayene rotadaki yeriyle "Firmada muayene" görünür (5526).
  test('4298 D1c: dış kontrol türlü operasyon kaydedilir ve aktarım önizlemesinde yeriyle görünür; bilinmeyen tür reddedilir', async () => {
    const tipler = onRotaSecenekleriCevabi.parse(await tamam('proses', 'GET', '/proses/on-rota-secenekleri')).operasyonTipleri;
    const gkk = tipler.find((t) => t.kod === 'GKK');
    const kym = tipler.find((t) => t.kod === 'KYM');
    assert.ok(gkk !== undefined && kym !== undefined, 'katalogda GKK ve KYM olmalı');
    const ops = [
      op({ opNo: 10, sinif: 'torna', operasyonTipiId: tipler[0]!.id, tanim: 'Kaba torna', istasyonId: istasyonA, makineIdleri: [makineA1], ayarDk: 30, birimDk: 4.5 }),
      op({ opNo: 20, sinif: 'dis', operasyonTipiId: gkk.id, disIslem: 'ORN giriş kontrol', disTur: 'gkk' }),
      op({ opNo: 30, sinif: 'dis', operasyonTipiId: kym.id, disIslem: 'ORN muayene', disTur: 'kaynaginda-muayene' }),
    ];
    assert.equal((await istek('proses', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN tür', operasyonlar: [{ ...ops[1]!, disTur: 'bilinmez' as never }] }))).durum, 400);
    const e = await tamam<{ id: number; surum: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde({ tanim: 'ORN dış kontrol', malzemeNo: parca, operasyonlar: ops }));
    const yol = `/proses/on-rotalar/${String(e.id)}`;
    assert.deepEqual(onRotaCevabi.parse(await tamam('proses', 'GET', yol)).onRota.operasyonlar.map((x) => x.disTur), [null, 'gkk', 'kaynaginda-muayene']);
    await tamam('proses', 'POST', `${yol}/onayla`, { surum: e.surum });
    const on = onRotaAktarimCevabi.parse(await tamam('proses', 'GET', `${yol}/aktarim`));
    assert.deepEqual(on.adimlar.map((a) => [a.kaynak, a.ayarDk, a.islemDk]), [['OR-TORNA', 30, 4.5], ['Dış kontrol', null, null], ['Firmada muayene', null, null]]);
  });

  test('APQP özeti (4205-D5b): kartın en son ön rotası sürüm ve durumla, tarih tesis günü; ön rotası olmayan kart null', async () => {
    const kart = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('or-ozet', 'mamul', 'ORN-OR-', 90, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'or-ozet', com: { ad: 'ORN özet parçası' } }), yoneticiId]))!.no;
    assert.equal(await onRotaOzeti(o().vt, kart), null);
    const { id } = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde({ malzemeNo: kart }));
    await o().sahip.sorgu("UPDATE proses_on_rota SET guncelleme = '2026-03-04T22:30:00Z' WHERE id = $1", [id]);
    assert.deepEqual(await onRotaOzeti(o().vt, kart), { revizyon: 'Sürüm 1 (taslak)', tarih: '2026-03-05' });
    // Aynı kartın daha yeni ön rotası esastır.
    const ikinci = await tamam<{ id: number }>('proses', 'POST', '/proses/on-rotalar/ekle', govde({ malzemeNo: kart, tanim: 'ORN özet 2' }));
    await tamam('proses', 'POST', `/proses/on-rotalar/${String(ikinci.id)}/kaydet`, { surum: 1, ...govde({ malzemeNo: kart, tanim: 'ORN özet 2' }) });
    await o().sahip.sorgu("UPDATE proses_on_rota SET guncelleme = '2026-04-01T08:00:00Z' WHERE id = $1", [ikinci.id]);
    assert.deepEqual(await onRotaOzeti(o().vt, kart), { revizyon: 'Sürüm 2 (taslak)', tarih: '2026-04-01' });
  });
});
