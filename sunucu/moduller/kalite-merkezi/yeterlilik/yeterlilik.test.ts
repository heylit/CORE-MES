import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { KmYeterlilikCevabi } from '#paylasilan/sozlesme/kalite-merkezi-yeterlilik.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { ornekMalzemeNo } from '../../malzemeler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { resimMerkezdenEkle } from '../studyo.ts';

// Proses yeterliliği (3848-5): resmin balon başına sayısal ölçümleri (son 250, eski önce); hesap istemcide, eşikler ayardan.
const PAROLA = 'dogru-parola-1';

async function zincir(modul: string): Promise<OrnekVeriTanimi[]> {
  const hepsi = new Map((await modulOrnekVerileriniKesfet()).map((t) => [t.modul, t]));
  const secilen = new Map<string, OrnekVeriTanimi>();
  const ekle = (ad: string): void => {
    const t = hepsi.get(ad);
    if (!t || secilen.has(ad)) return;
    secilen.set(ad, t);
    t.gerekir.forEach(ekle);
  };
  ekle(modul);
  return [...secilen.values()];
}

describe('Yeterlilik ölçümleri (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let yonetici = '';
  let kalite = '';
  let yazar = '';
  let operator = '';
  let flans = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = (cerez: string, url: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerez } });
  const yaz = (cerez: string | null, url: string, govde: unknown, kimlik: string | null = randomUUID()): Promise<LightMyRequestResponse> => app.inject({
    method: 'POST', url: `/api${url}`, payload: govde as object,
    headers: { ...(cerez === null ? {} : { cookie: cerez }), ...(kimlik === null ? {} : { [ISTEK_KIMLIGI_BASLIGI]: kimlik }) },
  });

  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<string> {
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    if (rolKodu !== null) {
      await o().vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
        await rolAta(db, yonId, yeni, await rol(rolKodu));
        await rolAl(db, yonId, yeni, await rol('yonetici'));
      });
    }
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function merkez<T>(yol: string, govde: unknown): Promise<T> {
    const c = await yaz(yonetici, yol, govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }
  async function belgeAc(ad: string): Promise<number> {
    const icerik = Buffer.from(`%PDF-1.4\n% ${ad}\n%%EOF\n`), ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const b = await merkez<{ id: number; surum: number; revizyonlar: { id: number }[] }>('/cizimler', { ad, tur: 'teknik-resim', ozet, dosyaAdi: `${ad}.pdf` });
    await merkez(`/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]?.id}/yayinla`, { surum: b.surum });
    return b.id;
  }
  async function resimAc(ad: string): Promise<KmResim> {
    const id = (await o().vt.tx(async (db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: await belgeAc(ad) }))).id;
    for (const no of [1, 2]) {
      await o().sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, no, `Ø${String(no)}0`, '9.9', '10.1', yonId]);
    }
    return resimOku(id);
  }
  async function resimOku(id: number): Promise<KmResim> {
    const r = await oku(kalite, `/kalite-merkezi/studyo/parcalar/${String(flans)}`);
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as KmStudyoParcaCevabi).resimler.find((x) => x.id === id)!;
  }

  before(async () => {
    ortam = await testVeritabaniKur('km_yeterlilik');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kmy-yon', parola: PAROLA }));
    const yukle = await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined });
    assert.equal(yukle.durum, 'yuklendi');
    yonetici = await girisYap('kmy-yon', null);
    kalite = await girisYap('kmy-kalite', 'kalite');
    operator = await girisYap('kmy-operator', 'operator');
    // Yazar kalite kaydı girer ama planı ve balonu değiştirmez (603 a).
    const yazarRolu = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kms_yazar', 'Deneme yazar') RETURNING id"))!.id;
    for (const islem of ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz']) {
      await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [yazarRolu, islem]);
    }
    yazar = await girisYap('kmy-yazar', 'kms_yazar');
    flans = (await o().vt.tx((db) => ornekMalzemeNo(db, 'flans')))!;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  let dakika = 100000;
  const olcumEkle = async (balonId: number, emir: number, degerler: readonly (string | null)[], nitel: 'gecer' | null = null): Promise<void> => {
    for (const d of degerler) {
      dakika -= 1;
      await o().sahip.sorgu(
        `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, nitel, uygun, kaynak, kisi_id, zaman)
         VALUES ($1, $2, $3, $4, true, 'kalite', $5, now() - make_interval(mins => $6))`,
        [balonId, emir, d, d === null ? nitel ?? 'gecer' : null, yonId, dakika],
      );
    }
  };
  const yeterlilikOku = (cerez: string | null, resimId: number): Promise<LightMyRequestResponse> =>
    cerez === null ? app.inject({ method: 'GET', url: `/api/kalite-merkezi/yeterlilik?resimId=${String(resimId)}` }) : oku(cerez, `/kalite-merkezi/yeterlilik?resimId=${String(resimId)}`);

  test('KM-YT-1 balon başına sayısal ölçümler eski önce; nitel ve kaldırılan balon yok; son 250 ve kırpıldı; eşikler ayardan; işlemi olmayan 403, oturumsuz 401', async () => {
    const r0 = await resimAc('Yeterlilik resmi');
    const balon = async (no: number) => (await o().vt.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = $2', [r0.id, no]))!.id;
    const emirler = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emri ORDER BY id LIMIT 2')).map((e) => e.id);
    assert.equal(emirler.length, 2, 'örnek veride iki emir');
    await olcumEkle(await balon(1), emirler[0]!, ['10.01', '9.99', null]);
    await olcumEkle(await balon(1), emirler[1]!, ['10.02']);
    const r = await yeterlilikOku(kalite, r0.id);
    assert.equal(r.statusCode, 200, r.body);
    const c = r.json() as KmYeterlilikCevabi;
    assert.deepEqual(c.balonlar.map((b) => [b.no, b.degerler, b.emirSayisi, b.kirpildi]), [[1, [10.01, 9.99, 10.02], 2, false], [2, [], 0, false]]);
    assert.ok(c.balonlar[0]!.ilk !== null && c.balonlar[0]!.son !== null && c.balonlar[0]!.ilk < c.balonlar[0]!.son);
    assert.deepEqual([c.balonlar[1]!.ilk, c.balonlar[1]!.son], [null, null]);
    assert.deepEqual(c.esikler, { ppkEnAz: null, enAzOlcum: 25 });

    await olcumEkle(await balon(2), emirler[0]!, Array.from({ length: 260 }, (_, i) => (10 + i / 1000).toFixed(3)));
    const b2 = ((await yeterlilikOku(kalite, r0.id)).json() as KmYeterlilikCevabi).balonlar[1]!;
    assert.deepEqual([b2.degerler.length, b2.degerler[0], b2.degerler.at(-1), b2.kirpildi], [250, 10.01, 10.259, true], 'son 250, eski önce');

    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('kalite-merkezi.yeterlilik-ppk-en-az', '1.67', $1)", [yonId]);
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET aktif = false WHERE id = $1', [await balon(2)]);
    const c2 = (await yeterlilikOku(yazar, r0.id)).json() as KmYeterlilikCevabi;
    assert.deepEqual([c2.balonlar.map((b) => b.no), c2.esikler.ppkEnAz], [[1], 1.67], 'kaldırılan balon gelmez; okuma yetkisi yeter');

    assert.equal((await yeterlilikOku(operator, r0.id)).statusCode, 403);
    assert.equal((await yeterlilikOku(null, r0.id)).statusCode, 401);
    assert.equal((await yeterlilikOku(kalite, 2147483000)).statusCode, 404);
  });
});
