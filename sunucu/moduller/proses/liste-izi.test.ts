import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { kesmeDegerleriCevabi } from '#paylasilan/sozlesme/proses-kesme.ts';
import { operasyonKurallariCevabi } from '#paylasilan/sozlesme/proses-kural.ts';
import { onRotaCevabi, onRotaListeCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { ncKutuphaneCevabi, prosesPanoCevabi } from '#paylasilan/sozlesme/proses.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
const ACILIS = '2026-12-01T10:00:00+03:00';
const DUZENLEME = '2026-12-02T11:30:00+03:00';

describe('proses: listelerde kaydı açan ve son düzenleyen (5047; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';

  const oku = async (yol: string): Promise<unknown> => {
    const c = await app.inject({ method: 'GET', url: `/api/proses${yol}`, headers: { cookie: cerez } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json();
  };

  before(async () => {
    ortam = await testVeritabaniKur('proses_liste_izi');
    const { vt, sahip } = ortam;
    const [acan, duzenleyen] = await vt.tx(async (db) => [
      await yoneticiOlustur(db, { ad: 'Örnek Açan', kullaniciAdi: 'acan', parola: PAROLA }),
      await yoneticiOlustur(db, { ad: 'Örnek Düzenleyen', kullaniciAdi: 'duzenleyen', parola: PAROLA }),
    ]);
    app = await uygulamaKur({ vt, ayar: ortam.ayar, kimlik: kimlikCozucu(vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'acan', parola: PAROLA } });
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    const iz = [acan, ACILIS, duzenleyen, DUZENLEME];
    const SUTUN = 'olusturan_kisi_id, olusturma, guncelleyen_kisi_id, guncelleme';
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-IZ-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('iz-yari', 'yarimamul', 'ORN-IZ-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'iz-yari', com: { ad: 'Örnek parça' } }), acan]);
    await sahip.sorgu(
      `INSERT INTO proses_kesme_degeri (${SUTUN}, malzeme_grubu, takim_sinifi, takim_malzemesi, isleme, vc, ilerleme, kaynak)
       VALUES ($1, $2, $3, $4, 'P', 'kesici-uc', 'karbur', 'ayrimsiz', 80, 0.15, 'ORN deneme')`, iz);
    await sahip.sorgu(
      `INSERT INTO proses_operasyon_kurali (${SUTUN}, sira, kosul, esik, operasyon_tipi_id)
       VALUES ($1, $2, $3, $4, 10, 'delik-cap-alti', 3, (SELECT min(id) FROM istasyonlar_operasyon_tipi))`, iz);
    await sahip.sorgu(`INSERT INTO proses_nc_programi (${SUTUN}, malzeme_id, ad, program_kimligi) VALUES ($1, $2, $3, $4, $5, 'ORN-NC-1', 'ORN-NC-1')`, [...iz, kart!.no]);
    await sahip.sorgu(`INSERT INTO proses_on_rota (${SUTUN}, tanim) VALUES ($1, $2, $3, $4, 'ORN parça')`, iz);
    await sahip.sorgu(`INSERT INTO proses_pfmea (${SUTUN}, malzeme_id) VALUES ($1, $2, $3, $4, $5)`, [...iz, kart!.no]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const beklenen: KayitIzi = { acan: { ad: 'Örnek Açan', zaman: ACILIS }, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: DUZENLEME } };

  test('PRS-IZ-1: beş liste kaydı açanı ve son düzenleyeni verir', async () => {
    assert.deepEqual(kesmeDegerleriCevabi.parse(await oku('/kesme-degerleri')).degerler.map((x) => x.iz), [beklenen]);
    assert.deepEqual(operasyonKurallariCevabi.parse(await oku('/operasyon-kurallari')).kurallar.map((x) => x.iz), [beklenen]);
    assert.deepEqual(ncKutuphaneCevabi.parse(await oku('/nc-programlari')).programlar.map((x) => x.iz), [beklenen]);
    assert.deepEqual(prosesPanoCevabi.parse(await oku('/pano')).satirlar.map((x) => x.pfmeaIzi), [beklenen]);
    const onRotalar = onRotaListeCevabi.parse(await oku('/on-rotalar')).onRotalar;
    assert.deepEqual(onRotalar.map((x) => x.iz), [beklenen]);
    // Tekil cevap taşımaz: form ve ayrıntı listenin sütununa bağlı değildir.
    const tekil = await oku(`/on-rotalar/${String(onRotalar[0]!.id)}`);
    onRotaCevabi.parse(tekil);
    assert.equal('iz' in (tekil as { onRota: object }).onRota, false);
  });
});
