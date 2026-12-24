import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { gorevlerimCevabi, projeYonetimiCevabi, sablonListesiCevabi, statuListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kabulSuresiDolanlariDusur } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const ACILIS = '2026-12-01T10:00:00+03:00';
const DUZENLEME = '2026-12-02T11:30:00+03:00';

describe('projeler: listelerde kaydı açan ve son düzenleyen (5047; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let projeId = 0;

  const oku = async (yol: string): Promise<unknown> => {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json();
  };

  before(async () => {
    ortam = await testVeritabaniKur('projeler_liste_izi');
    const { vt, sahip } = ortam;
    const [acan, duzenleyen] = await vt.tx(async (db) => [
      await yoneticiOlustur(db, { ad: 'Örnek Açan', kullaniciAdi: 'acan', parola: PAROLA }),
      await yoneticiOlustur(db, { ad: 'Örnek Düzenleyen', kullaniciAdi: 'duzenleyen', parola: PAROLA }),
    ]);
    app = await uygulamaKur({ vt, ayar: ortam.ayar, kimlik: kimlikCozucu(vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'acan', parola: PAROLA } });
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    projeId = (await sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.IZ', 'Örnek proje', $1) RETURNING id", [acan]))!.id;
    const iz = [acan, ACILIS, duzenleyen, DUZENLEME];
    const SUTUN = 'olusturan_id, olusturma, guncelleyen_id, guncelleme';
    await sahip.sorgu(`INSERT INTO projeler_statu (${SUTUN}, ad, ton, sira) VALUES ($1, $2, $3, $4, 'ORN statü', 'bilgi', 1)`, iz);
    await sahip.sorgu(`INSERT INTO projeler_kilometre_tasi (${SUTUN}, proje_id, ad, sira, taban_tarih) VALUES ($1, $2, $3, $4, $5, 'ORN taş', 1, '2026-12-20')`, [...iz, projeId]);
    await sahip.sorgu(`INSERT INTO projeler_gorev_sablonu (${SUTUN}, ad) VALUES ($1, $2, $3, $4, 'ORN şablon')`, iz);
    const gorev = `INSERT INTO projeler_gorev (${SUTUN}, proje_id, ad, sorumlu_kisi_id, plan_baslangic, plan_bitis) VALUES ($1, $2, $3, $4, $5, $6, $1, '2026-12-10', '2026-12-11')`;
    await sahip.sorgu(gorev, [...iz, projeId, 'ORN düzenlenmiş']);
    await sahip.sorgu(gorev, [acan, ACILIS, null, null, projeId, 'ORN dokunulmamış']);
    await sahip.sorgu(gorev, [acan, ACILIS, null, DUZENLEME, projeId, 'ORN sistemin değiştirdiği']);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const acan = { ad: 'Örnek Açan', zaman: ACILIS };
  const beklenen: KayitIzi = { acan, duzenleyen: { ad: 'Örnek Düzenleyen', zaman: DUZENLEME } };

  test('PRJ-56: statü, şablon ve kilometre taşı listesi kaydı açanı ve son düzenleyeni verir', async () => {
    const statuler = statuListesiCevabi.parse(await oku('/projeler/statuler')).statuler;
    assert.deepEqual(statuler.find((x) => x.ad === 'ORN statü')?.iz, beklenen);
    const sablonlar = sablonListesiCevabi.parse(await oku('/projeler/sablonlar/liste')).sablonlar;
    assert.deepEqual(sablonlar.find((x) => x.ad === 'ORN şablon')?.iz, beklenen);
    const yonetim = projeYonetimiCevabi.parse(await oku(`/projeler/${String(projeId)}/yonetim`));
    assert.deepEqual(yonetim.kilometreTaslari.map((x) => x.iz), [beklenen]);
  });

  test('PRJ-57: görevde dokunulmamış kaydın düzenleyeni, sistemin değiştirdiğinin kişisi yoktur; iki listede aynı iz', async () => {
    const beklenenler = [
      ['ORN düzenlenmiş', beklenen],
      ['ORN dokunulmamış', { acan, duzenleyen: null }],
      ['ORN sistemin değiştirdiği', { acan, duzenleyen: { ad: null, zaman: DUZENLEME } }],
    ];
    const yonetim = projeYonetimiCevabi.parse(await oku(`/projeler/${String(projeId)}/yonetim`));
    assert.deepEqual(yonetim.gorevler.map((x) => [x.ad, x.iz]), beklenenler);
    const benim = gorevlerimCevabi.parse(await oku('/projeler/gorevlerim/liste')).gorevler;
    assert.deepEqual(new Map(benim.map((x) => [x.ad, x.iz])), new Map(beklenenler as [string, KayitIzi][]));
  });

  test('PRJ-57: düzenlenmiş görevin kabul süresi dolunca onu role sistem taşır; önceki düzenleyenin adı kalmaz, zamanı yazılır', async () => {
    const { vt, sahip } = ortam!;
    await sahip.sorgu("UPDATE projeler_gorev SET kabul_son = current_date - 1, ustlenilen_rol_id = (SELECT min(id) FROM rol) WHERE ad = 'ORN düzenlenmiş'");
    assert.equal(await vt.tx((db) => kabulSuresiDolanlariDusur(db)), 1);
    const yonetim = projeYonetimiCevabi.parse(await oku(`/projeler/${String(projeId)}/yonetim`));
    const iz = yonetim.gorevler.find((x) => x.ad === 'ORN düzenlenmiş')?.iz;
    assert.deepEqual(iz?.acan, acan);
    assert.equal(iz?.duzenleyen?.ad, null);
    assert.notEqual(iz?.duzenleyen?.zaman ?? DUZENLEME, DUZENLEME);
  });
});
