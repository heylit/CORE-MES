import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TakimOlaylariCevabi } from '#paylasilan/sozlesme/cnc-kurulum.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
const OLAYLAR = '/cnc-kurulum/takimlar/olaylar';

// 5316 T: "Takım değiştirildi" onayında kutu işaretliyse, deftere giren her değişim stoktan 1 adet düşer.
describe('takım değişiminde depodan 1 adet (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '', yoneticiId = 0, bakim = '', bakimId = 0, ikinci = '';
  let istasyonId = 0, isEmriId = 0, uretimEmriId = 0, kartSirasi = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };

  const gonder = (cerez: string, yol: string, govde: object, kimlik: string = randomUUID()) =>
    app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: govde });
  const girisCerezi = async (kullaniciAdi: string): Promise<string> => {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  };
  async function kisiAc(kullaniciAdi: string, islemler: string[]): Promise<{ cerez: string; id: number }> {
    const rol = (await o().vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]))!;
    for (const islem of islemler) await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, yeni, rol.id);
      for (const r of kisi.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, yeni, r.id);
      return yeni;
    });
    return { cerez: await girisCerezi(kullaniciAdi), id };
  }
  // Kütüphane kimliği bağlı sarf kartı ve stoğu.
  async function kartAc(kimlik: string | null, adet: number): Promise<number> {
    const sira = ++kartSirasi;
    const no = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'sarf', 'CNC-STK-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`orn-stk-${String(sira)}`, sira, JSON.stringify({ id: `orn-stk-${String(sira)}`, com: { ad: `ORN Freze ${String(sira)}`, birim: 'adet' } }), yoneticiId]))!.no;
    if (kimlik !== null) {
      const c = await gonder(yonetici, '/cnc-kurulum/takimlar/stok-karti', { kimlik, malzemeId: no });
      assert.equal(c.statusCode, 200, c.body);
    }
    if (adet > 0) await stokEkle(no, adet);
    return no;
  }
  async function stokEkle(malzemeId: number, adet: number): Promise<void> {
    const c = await gonder(yonetici, '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar: String(adet) }] });
    assert.equal(c.statusCode, 200, c.body);
  }
  const yukle = async (takimlar: Record<number, string>): Promise<void> => {
    await o().sahip.sorgu('DELETE FROM cnc_kurulum_takim_yuku WHERE istasyon_id = $1', [istasyonId]);
    for (const [cep, kimlik] of Object.entries(takimlar)) {
      await o().sahip.sorgu('INSERT INTO cnc_kurulum_takim_yuku (istasyon_id, cep, takim_kimligi, takim_ad, guncelleyen_kisi_id) VALUES ($1, $2, $3, $3, $4)', [istasyonId, Number(cep), kimlik, yoneticiId]);
    }
  };
  const degisim = (cep: number, takimKimligi: string, depodanDus?: boolean) => ({ tur: 'degisim', cep, takimKimligi, ...(depodanDus === undefined ? {} : { depodanDus }) });
  const olay = async (cerez: string, olaylar: object[], kimlik?: string): Promise<TakimOlaylariCevabi> => {
    const c = await gonder(cerez, OLAYLAR, { olaylar, isEmriId }, kimlik);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<TakimOlaylariCevabi>();
  };
  const kodlar = (c: TakimOlaylariCevabi) => c.stok?.map((s) => [s.cep, s.kod, s.mevcut === null ? null : Number(s.mevcut)]);
  const cikislar = (malzemeId: number) => o().sahip.sorgu<{ miktar: string; kisi: number; aciklama: string; konum: number }>(
    "SELECT miktar::text, kisi_id AS kisi, aciklama, kaynak_konum_id AS konum FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'cikis' ORDER BY id", [malzemeId]);
  const bakiye = async (malzemeId: number): Promise<number> =>
    Number((await o().sahip.tek<{ t: string }>('SELECT coalesce(sum(miktar), 0)::text AS t FROM stok_bakiye WHERE malzeme_id = $1', [malzemeId]))!.t);
  const degisimler = async (): Promise<[number, string, number][]> => (await o().sahip.sorgu<{ cep: number; kimlik: string; kisi: number }>(
    "SELECT cep, takim_kimligi AS kimlik, kisi_id AS kisi FROM cnc_kurulum_takim_olayi WHERE istasyon_id = $1 AND tur = 'degisim' ORDER BY id", [istasyonId])).map((r) => [r.cep, r.kimlik, r.kisi]);

  before(async () => {
    ortam = await testVeritabaniKur('cnc_takim_stogu');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('CNC-STK-', 0) ON CONFLICT (onek) DO NOTHING");
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = await girisCerezi('yonetici');
    // Bakım rolünün CNC işlemleri: kurulum kaydını yazamaz, stoktan düşme işlemi yoktur.
    ({ cerez: bakim, id: bakimId } = await kisiAc('bakimci', ['sayfa.cnc-kurulum', 'cnc-kurulum.oku', 'cnc-kurulum.takim-degistir']));
    ({ cerez: ikinci } = await kisiAc('ikinci', ['sayfa.cnc-kurulum', 'cnc-kurulum.oku', 'cnc-kurulum.takim-degistir']));
    await malKabulAlaniCiz(ortam.vt);
    const im = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNTAK', 'Takim Merkezi') RETURNING id"))!.id;
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ORNTAKI', 'Takim istasyonu', $1, true) RETURNING id", [im]))!.id;
    const tip = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    uretimEmriId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('ORN-TAKIM', 'Deneme parca', 5, $1, $2, 'planli') RETURNING id", [istasyonId, yoneticiId]))!.id;
    isEmriId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, 10, 10, $2, 'OP10', $3) RETURNING id", [uretimEmriId, tip, istasyonId]))!.id;
    // İşi yönetici seçer; Bakım seçemez, son seçileni kullanır.
    const sec = await gonder(yonetici, '/cnc-kurulum/emir-sec', { isEmriId, beklenenSurum: null });
    assert.equal(sec.statusCode, 200, sec.body);
  });
  beforeEach(async () => {
    await o().sahip.sorgu('ALTER TABLE cnc_kurulum_takim_olayi DISABLE TRIGGER USER');
    await o().sahip.sorgu('DELETE FROM cnc_kurulum_takim_olayi');
    await o().sahip.sorgu('ALTER TABLE cnc_kurulum_takim_olayi ENABLE TRIGGER USER');
  });
  after(async () => { await ortam?.kaldir(); });

  test('CK-27: işaretli değişim 1 adet düşer, işaretsiz ve düzeltme düşmez; istekteki adet yok sayılır; stok-dus Bakım\'a 403', async () => {
    const kart = await kartAc('orn-a', 5);
    await yukle({ 0: 'orn-a' });
    assert.deepEqual(kodlar(await olay(bakim, [{ ...degisim(0, 'orn-a', true), miktar: 4 }])), [[0, 'dustu', 4]]);
    assert.deepEqual((await cikislar(kart)).map((h) => [Number(h.miktar), h.kisi, h.aciklama]), [[1, bakimId, `CNC kurulum · orn-a · T1 değişimi · iş emri ${String(isEmriId)}`]]);
    assert.deepEqual(await olay(bakim, [degisim(0, 'orn-a')]), { yazilan: 1 });
    assert.deepEqual(await olay(bakim, [degisim(0, 'orn-a', false)]), { yazilan: 1 });
    assert.deepEqual(await olay(bakim, [{ tur: 'duzeltme', cep: 0, takimKimligi: 'orn-a', farkDk: 3, farkAdet: 2, depodanDus: true }]), { yazilan: 1 });
    assert.equal(await bakiye(kart), 4);
    assert.equal((await gonder(bakim, '/cnc-kurulum/takimlar/stok-dus', { kimlik: 'orn-a', miktar: 1, isEmriId })).statusCode, 403);
    assert.equal((await gonder(bakim, OLAYLAR, { olaylar: [degisim(0, 'orn-a', true)], isEmriId: isEmriId + 999 })).statusCode, 409, 'seçim değişmişse');
    assert.deepEqual([await bakiye(kart), (await degisimler()).length], [4, 3]);
  });

  test('CK-28: yinelenen istek ikinci kez düşmez ve aynı cevabı alır; aynı cep iki kez gelirse 400, değişim de hareket de yok', async () => {
    const kart = await kartAc('orn-b', 3);
    await yukle({ 0: 'orn-b' });
    const kimlik = randomUUID();
    const ilk = await olay(bakim, [degisim(0, 'orn-b', true)], kimlik);
    assert.deepEqual(await olay(bakim, [degisim(0, 'orn-b', true)], kimlik), ilk);
    assert.deepEqual([kodlar(ilk), await bakiye(kart), (await degisimler()).length], [[[0, 'dustu', 2]], 2, 1]);
    assert.equal((await gonder(bakim, OLAYLAR, { olaylar: [degisim(0, 'orn-b', true), degisim(0, 'orn-b', true)], isEmriId })).statusCode, 400);
    assert.deepEqual([await bakiye(kart), (await degisimler()).length], [2, 1]);
    // Değişimden sonraki düzeltme aynı cepte geçerlidir.
    assert.equal((await olay(bakim, [degisim(0, 'orn-b'), { tur: 'duzeltme', cep: 0, takimKimligi: 'orn-b', farkDk: 1, farkAdet: 1 }])).yazilan, 2);
  });

  test('CK-29: deftere girmeyen değişim düşmez: yüklü olmayan cep, başka kimlik, kapalı iş emri', async () => {
    const kart = await kartAc('orn-c', 3);
    await yukle({ 0: 'orn-baska' });
    const c = await olay(bakim, [degisim(0, 'orn-c', true), degisim(7, 'orn-c', true)]);
    assert.deepEqual([c.yazilan, kodlar(c)], [0, [[0, 'yazilmadi', 3], [7, 'yazilmadi', 3]]]);
    assert.match(c.stok?.[0]?.neden ?? '', /kurulumunda yok/);
    await yukle({ 0: 'orn-c' });
    await o().sahip.sorgu('UPDATE uretim_emri SET arsiv = true WHERE id = $1', [uretimEmriId]);
    try {
      const kapali = await olay(bakim, [degisim(0, 'orn-c', true)]);
      assert.deepEqual([kapali.yazilan, kodlar(kapali), kapali.stok?.[0]?.neden], [0, [[0, 'yazilmadi', 3]], 'Seçili iş emri yok ya da kapandı.']);
    } finally { await o().sahip.sorgu('UPDATE uretim_emri SET arsiv = false WHERE id = $1', [uretimEmriId]); }
    assert.deepEqual([await bakiye(kart), await cikislar(kart), await degisimler()], [3, [], []]);
  });

  test('CK-30: stok yetmez, başka emre ayrılı ya da kart bağsızsa değişim kalır, stok değişmez, neden döner', async () => {
    const bos = await kartAc('orn-d1', 0), ayrili = await kartAc('orn-d2', 2);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 2)', [ayrili, uretimEmriId]);
    await yukle({ 0: 'orn-d1', 1: 'orn-d2', 2: 'orn-bagsiz' });
    const c = await olay(bakim, [degisim(2, 'orn-bagsiz', true), degisim(1, 'orn-d2', true), degisim(0, 'orn-d1', true)]);
    assert.equal(c.yazilan, 3);
    assert.deepEqual(c.stok?.map((s) => [s.cep, s.kod]), [[0, 'dusmedi'], [1, 'dusmedi'], [2, 'bagsiz']]);
    assert.ok(c.stok?.every((s) => (s.neden ?? '').length > 5));
    assert.deepEqual((await degisimler()).map(([cep]) => cep).sort(), [0, 1, 2]);
    assert.deepEqual([await bakiye(bos), await bakiye(ayrili), await cikislar(bos), await cikislar(ayrili)], [0, 2, [], []]);
  });

  test('CK-31: iki cep aynı kalem, stok 1: iki değişim, bir hareket; düşmeyen cep yazar', async () => {
    const kart = await kartAc('orn-e', 1);
    await yukle({ 0: 'orn-e', 4: 'orn-e' });
    const c = await olay(bakim, [degisim(4, 'orn-e', true), degisim(0, 'orn-e', true)]);
    assert.deepEqual([c.yazilan, kodlar(c)], [2, [[0, 'dustu', 0], [4, 'dusmedi', 0]]]);
    assert.deepEqual([await bakiye(kart), (await cikislar(kart)).length], [0, 1]);
  });

  test('CK-32: canlı takımın öneki atılır; önce işin istasyonundaki stoktan düşer', async () => {
    const kart = await kartAc('orn-f', 2);
    const depo = (await o().sahip.tek<{ konum: number }>('SELECT konum_id AS konum FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [kart]))!.konum;
    const istKonumu = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-ORN', 'istasyon', 'ORN tezgah', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [istasyonId]))!.id;
    const t = await gonder(yonetici, '/stok/tasima', { malzemeId: kart, kaynakKonumId: depo, hedefKonumId: istKonumu, miktar: '1' });
    assert.equal(t.statusCode, 200, t.body);
    await yukle({ 0: 'lv_orn-f' });
    await olay(bakim, [degisim(0, 'lv_orn-f', true)]);
    await olay(bakim, [degisim(0, 'lv_orn-f', true)]);
    assert.deepEqual((await cikislar(kart)).map((h) => [Number(h.miktar), h.konum]), [[1, istKonumu], [1, depo]]);
  });

  test('CK-33: son adedi iki kişi aynı anda alır, iki kalemi birlikte değiştirir: değişimler kalır, stok eksiye inmez', async () => {
    const tek = await kartAc('orn-g', 1);
    await yukle({ 0: 'orn-g' });
    const son = await Promise.all([olay(bakim, [degisim(0, 'orn-g', true)]), olay(ikinci, [degisim(0, 'orn-g', true)])]);
    assert.deepEqual(son.map((c) => [c.yazilan, c.stok?.[0]?.kod]).sort(), [[1, 'dusmedi'], [1, 'dustu']]);
    assert.deepEqual([await bakiye(tek), (await degisimler()).length], [0, 2]);
    const x = await kartAc('orn-h1', 10), y = await kartAc('orn-h2', 10);
    await yukle({ 0: 'orn-h1', 1: 'orn-h2' });
    const turlar = await Promise.all(Array.from({ length: 5 }, () => [
      olay(bakim, [degisim(0, 'orn-h1', true), degisim(1, 'orn-h2', true)]), olay(ikinci, [degisim(0, 'orn-h2'), degisim(1, 'orn-h2', true), degisim(3, 'orn-h1')]),
    ]).flat());
    assert.ok(turlar.every((c) => c.stok?.every((s) => s.kod === 'dustu')));
    assert.deepEqual([await bakiye(x), await bakiye(y)], [5, 0]);
    // Kilit sırası cep sırasından bağımsızdır: önce no'su küçük kart düşer.
    await stokEkle(y, 1);
    await yukle({ 0: 'orn-h2', 1: 'orn-h1' });
    await olay(bakim, [degisim(0, 'orn-h2', true), degisim(1, 'orn-h1', true)]);
    const sira = await o().sahip.sorgu<{ no: number }>("SELECT malzeme_id AS no FROM stok_hareketi WHERE tur = 'cikis' AND malzeme_id = ANY($1) ORDER BY id DESC LIMIT 2", [[x, y]]);
    assert.deepEqual(sira.map((r) => r.no), [y, x]);
  });

  test('CK-34: düşüşte beklenmeyen hata bütün isteği geri alır; aynı kimlikle yeniden denenince bir kez yazılır', async () => {
    const kart = await kartAc('orn-i', 2);
    await yukle({ 0: 'orn-i' });
    const kimlik = randomUUID();
    await o().sahip.sorgu("CREATE FUNCTION orn_kopar() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'orn' USING ERRCODE = '57014'; END $f$");
    await o().sahip.sorgu('CREATE TRIGGER orn_kopar BEFORE INSERT ON stok_hareketi FOR EACH ROW EXECUTE FUNCTION orn_kopar()');
    try {
      const c = await gonder(bakim, OLAYLAR, { olaylar: [degisim(0, 'orn-i', true)], isEmriId }, kimlik);
      assert.ok(c.statusCode >= 500, c.body);
      assert.deepEqual(await degisimler(), []);
    } finally { await o().sahip.sorgu('DROP TRIGGER orn_kopar ON stok_hareketi; DROP FUNCTION orn_kopar()'); }
    assert.deepEqual(kodlar(await olay(bakim, [degisim(0, 'orn-i', true)], kimlik)), [[0, 'dustu', 1]]);
    assert.deepEqual([await bakiye(kart), await degisimler()], [1, [[0, 'orn-i', bakimId]]]);
  });
});
