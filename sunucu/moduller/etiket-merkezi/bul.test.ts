import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { bul } from './bul.ts';

// 4871 D3: tek arama ve okutma kutusu (gerçek PostgreSQL). Veriler ORN-.
describe('etiket-merkezi: bul', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  let kisi: Kullanici;
  let malzeme = 0;
  let malzemeKodu = '';
  let lot = 0;
  let yoldaki = 0;
  let iptal = 0;
  const ara = (q: string) => o().vt.tx((db) => bul(db, kisi, q));
  const kisa = async (q: string) => (await ara(q)).kayitlar.map((k) => `${k.tur}:${String(k.id)}`);

  before(async () => {
    ortam = await testVeritabaniKur('etiket_merkezi_bul');
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Örnek Arayan', kullaniciAdi: 'ornek.arayan', parola: 'dogru-parola-1' }));
    kisi = { id, ad: 'Örnek Arayan', islemler: ['etiket-merkezi.oku'] } as unknown as Kullanici;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EBU-', 0)");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ebu-1', 'hammadde', 'EBU-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ebu-1', com: { ad: 'Örnek flanş çubuğu' } }), id]))!.no;
    malzemeKodu = (await ara('flans')).kayitlar.find((k) => k.tur === 'malzeme')?.baslik ?? '';
    // Lot numarası malzeme kodunun aynısıyla başlar: aynı metin iki türe de uyar.
    lot = (await ortam.sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int AS id', [malzeme, `${malzemeKodu}-LT`, id]))!.id;
    const kabul = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const hedef = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod <> 'KABUL' ORDER BY id LIMIT 1"))!.id;
    const teslim = async (no: string, durum: string) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, kaynak_konum_id, hedef_konum_id, gonderen_kisi_id, gonderim, durum, kapatan_kisi_id, kapanis)
       VALUES ($1, $2, $3, 4, $4, $5, $6, now(), $7, CASE WHEN $7 = 'iptal' THEN $6::int END, CASE WHEN $7 = 'iptal' THEN now() END) RETURNING id`,
      [no, `orn-${randomUUID()}`, malzeme, kabul, hedef, id, durum]))!.id;
    yoldaki = await teslim('TS-920001', 'yolda');
    iptal = await teslim('TS-920002', 'iptal');
  });
  after(async () => { await ortam?.kaldir(); });

  test('yazılan metin her türde aranır; aynı metin iki türe uyuyorsa ikisi de listelenir', async () => {
    assert.notEqual(malzemeKodu, '');
    assert.deepEqual((await kisa(malzemeKodu)).sort(), [`lot:${String(lot)}`, `malzeme:${String(malzeme)}`].sort());
    assert.deepEqual(await kisa('ts-920001'), [`teslim:${String(yoldaki)}`]);
    const t = (await ara('920001')).kayitlar[0]!;
    assert.deepEqual({ baslik: t.baslik, basim: t.basim }, { baslik: 'TS-920001', basim: null });
    assert.ok(t.ayrinti.includes('Örnek flanş çubuğu'), t.ayrinti);
    assert.ok((await kisa('kabul')).some((x) => x.startsWith('konum:')));
  });

  test('okutulan kod yalnız gösterdiği kaydı bulur; el okuyucunun Türkçe klavye kayması da çözülür', async () => {
    assert.deepEqual(await kisa(`TS:${String(yoldaki)}`), [`teslim:${String(yoldaki)}`]);
    assert.deepEqual(await kisa(`TSŞ${String(yoldaki)}`), [`teslim:${String(yoldaki)}`]);
    assert.deepEqual(await kisa(`CM1/TS:${String(yoldaki)}/ADT:4/BT:261223`), [`teslim:${String(yoldaki)}`]);
    assert.deepEqual(await kisa(`LOT:${malzemeKodu}-LT`), [`lot:${String(lot)}`]);
    assert.deepEqual(await kisa(`LOT:${malzemeKodu}`), [], 'numaranın bir parçası başka lotu göstermez');
    assert.deepEqual(await kisa(`MLZ:${String(malzeme)}`), [`malzeme:${String(malzeme)}`]);
    assert.deepEqual((await ara('LOC:KABUL')).kayitlar.map((k) => k.baslik), ['KABUL']);
  });

  test('üretimden doğan lot: kartı numarasızsa lot etiketi, kartı lot numarası taşıyorsa malzeme kartı bulunur; yazınca da okutunca da', async () => {
    const tek = async (sql: string, p: unknown[]) => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
    const merkez = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-EBU', 'Deneme') RETURNING id", []);
    const ist = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORN-EBU', 'Deneme', $1) RETURNING id", [merkez]);
    const emir = await tek("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-P1', 'Deneme', 10, $1, $2) RETURNING id", [ist, kisi.id]);
    const kart = (sira: number, lotNo: string | null) => tek(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, $2, $3, $4, $5, 5) RETURNING id', [emir, sira, malzeme, kisi.id, lotNo]);
    const parti = (kartId: number, lotNo: string) => tek(
      'INSERT INTO stok_parti (malzeme_id, uretim_emri_id, refakat_partisi_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4, $5) RETURNING id::int AS id', [malzeme, emir, kartId, kisi.id, lotNo]);
    const dogan = await parti(await kart(1, null), 'ORN-DOGAN-1');
    const numarali = await kart(2, 'ORN-DOGAN-2');
    const numaraliParti = await parti(numarali, 'ORN-DOGAN-2');
    assert.deepEqual(await ara('orn-dogan-2'), { kayitlar: [], neden: 'ORN-DOGAN-2 için stok yok; adet bilinmiyor.' }, '5346: stoksuz lotun kartı basılmaz');
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) SELECT $1, id, $2, 5, now() FROM stok_konum WHERE kod = 'KABUL'", [malzeme, numaraliParti]);
    for (const q of ['orn-dogan-1', 'LOT:ORN-DOGAN-1']) assert.deepEqual(await kisa(q), [`lot:${String(dogan)}`], q);
    for (const q of ['orn-dogan-2', 'LOT:ORN-DOGAN-2']) assert.deepEqual(await kisa(q), [`malzeme-karti:${String(numarali)}`], q);
  });

  test('basılamayan ve bulunamayan kayıtta neden yazılır', async () => {
    assert.deepEqual(await ara(`TS:${String(iptal)}`), { kayitlar: [], neden: 'TS-920002 iptal edildi.' });
    assert.deepEqual((await ara('TS-920002')).kayitlar, []);
    assert.deepEqual(await ara('CMD:KAYDET'), { kayitlar: [], neden: 'Bu bir komut kartı; etiketi buradan basılmaz.' });
    assert.deepEqual(await ara('ZZ:9'), { kayitlar: [], neden: 'Bu kod bir etiket kaydı göstermiyor.' });
    assert.deepEqual(await ara('ORN-YOK-99'), { kayitlar: [], neden: 'Etiketi basılacak kayıt bulunamadı.' });
    assert.deepEqual((await ara('%%')).kayitlar, [], 'joker karakter herkesi bulmaz');
  });
});
