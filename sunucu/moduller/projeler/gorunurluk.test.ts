import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Gorev, ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kendiGoreviMi } from './kurallar.ts';
import type { GorevAtamasi } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';

interface Kisi { cerez: string; id: number }

// 3905: kendi görevi kuralı (saf).
describe('3905 kendi görevi (kural)', () => {
  const bos: GorevAtamasi & { olusturanId: number } = {
    durum: 'bitti', sorumluKisiId: null, yapanRolId: null, kontrolKisiId: null, kontrolRolId: null, yedekKontrolKisiId: null, yedekKontrolRolId: null, olusturanId: 1,
  };
  const ben = { kisiId: 7, rolIdleri: [3] };
  test('atanan, rol, kontrol, yedek kontrol, açan ve işleyen kendi görevidir; durumdan bağımsız', () => {
    assert.equal(kendiGoreviMi(bos, ben, false), false);
    assert.equal(kendiGoreviMi({ ...bos, sorumluKisiId: 7 }, ben, false), true);
    assert.equal(kendiGoreviMi({ ...bos, yapanRolId: 3, sorumluKisiId: 9 }, ben, false), true, 'role atanan görev, biri üstlense de roldekinindir');
    assert.equal(kendiGoreviMi({ ...bos, kontrolKisiId: 7 }, ben, false), true);
    assert.equal(kendiGoreviMi({ ...bos, kontrolRolId: 3 }, ben, false), true);
    assert.equal(kendiGoreviMi({ ...bos, yedekKontrolKisiId: 7 }, ben, false), true);
    assert.equal(kendiGoreviMi({ ...bos, yedekKontrolRolId: 3 }, ben, false), true);
    assert.equal(kendiGoreviMi({ ...bos, olusturanId: 7 }, ben, false), true);
    assert.equal(kendiGoreviMi(bos, ben, true), true);
    assert.equal(kendiGoreviMi({ ...bos, sorumluKisiId: 9, yapanRolId: 4, kontrolRolId: 4 }, ben, false), false);
  });
});

describe('3905 görev görünürlüğü (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kisi;
  let planlama: Kisi;
  let kalite1: Kisi;
  let kalite2: Kisi;
  let operator: Kisi;
  const rol = new Map<string, number>();
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const rolId = (kod: string): number => {
    const id = rol.get(kod);
    if (id === undefined) throw new Error(`rol yok: ${kod}`);
    return id;
  };
  async function giris(kullaniciAdi: string, id: number): Promise<Kisi> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  async function girisYap(rolKodu: string | null): Promise<Kisi> {
    const kullaniciAdi = `ggr-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        await rolAta(db, yonetici.id, yeni, rolId(rolKodu));
        await rolAl(db, yonetici.id, yeni, rolId('yonetici'));
      }
      return yeni;
    });
    return giris(kullaniciAdi, id);
  }
  // Rol üstüne tek işlem: yönetici başkasının görevini görmeyi bir role matristen verir.
  async function islemEkle(rolKodu: string, islem: string): Promise<Kisi> {
    const ad = `ggr-ek-${(sayac += 1)}`;
    const gecici = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${ad.replaceAll('-', '_')}`, ad]);
    if (!gecici) throw new Error('rol kurulamadı');
    await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yonetici.id, yeni, rolId(rolKodu));
      await rolAta(db, yonetici.id, yeni, gecici.id);
      await rolAl(db, yonetici.id, yeni, rolId('yonetici'));
      return yeni;
    });
    return giris(ad, id);
  }

  const gonder = (k: Kisi, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: k.cerez, 'istek-kimligi': randomUUID() } });
  const oku = (k: Kisi, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: k.cerez } });

  async function projeAc(): Promise<number> {
    const s = await vt().tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, durum, baslangic, bitis, olusturan_id) VALUES ($1, 'Deneme görünürlük projesi', 'aktif', '2026-12-01', '2026-12-31', $2) RETURNING id",
      [`GG.${(sayac += 1)}`, yonetici.id],
    );
    return s?.id ?? 0;
  }
  async function gorevAc(acan: Kisi, projeId: number, govde: Record<string, unknown>): Promise<Gorev> {
    const c = await gonder(acan, `/projeler/${projeId}/gorevler`, { ad: 'Görünürlük görevi', planBaslangic: '2026-12-01', planBitis: '2026-12-05', ...govde });
    assert.equal(c.statusCode, 200, c.body);
    const g = (await yonetimi(yonetici, projeId)).gorevler.at(-1);
    if (!g) throw new Error('görev yok');
    return g;
  }
  async function yonetimi(k: Kisi, projeId: number): Promise<ProjeYonetimiCevabi> {
    const c = await oku(k, `/projeler/${projeId}/yonetim`);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<ProjeYonetimiCevabi>();
  }
  const gorulenler = async (k: Kisi, projeId: number): Promise<number[]> => (await yonetimi(k, projeId)).gorevler.map((g) => g.id).sort((a, b) => a - b);
  const sirala = (...x: number[]): number[] => [...x].sort((a, b) => a - b);

  before(async () => {
    ortam = await testVeritabaniKur('gorev_gorunurlugu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const r of await ortam.vt.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')) rol.set(r.kod, r.id);
    const kullaniciAdi = `ggr-${(sayac += 1)}`;
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
    yonetici = await giris(kullaniciAdi, id);
    planlama = await girisYap('planlama_proje');
    kalite1 = await girisYap('kalite');
    kalite2 = await girisYap('kalite');
    operator = await girisYap('operator');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('proje yönetimi: yönetici hepsini, öteki yalnız kendi görevini görür; ilerleme herkese aynı', async () => {
    const p = await projeAc();
    const kaliteye = await gorevAc(planlama, p, { sorumluKisiId: kalite1.id });
    const role = await gorevAc(yonetici, p, { yapanRolId: rolId('kalite') });
    const kontrolu = await gorevAc(yonetici, p, { sorumluKisiId: operator.id, kontrolKisiId: kalite2.id });
    const baskasi = await gorevAc(yonetici, p, { sorumluKisiId: operator.id });

    assert.deepEqual(await gorulenler(yonetici, p), sirala(kaliteye.id, role.id, kontrolu.id, baskasi.id));
    assert.deepEqual(await gorulenler(planlama, p), [kaliteye.id], 'açan kendi açtığını görür, başkasının açtığını görmez');
    assert.deepEqual(await gorulenler(kalite1, p), sirala(kaliteye.id, role.id), 'kendine ve rolüne atanan');
    assert.deepEqual(await gorulenler(kalite2, p), sirala(role.id, kontrolu.id), 'rolüne atanan ve kontrolü kendisine düşen');
    const ilerlemeler = await Promise.all([yonetici, planlama, kalite1, kalite2].map(async (k) => (await yonetimi(k, p)).ilerleme));
    assert.equal(new Set(ilerlemeler).size, 1, 'ilerleme bütün görevlerden (3905-4 a)');
    assert.deepEqual([(await yonetimi(yonetici, p)).gizliGorevVar, (await yonetimi(kalite1, p)).gizliGorevVar], [false, true], 'gizli görev var bilgisi');

    const yeni = await gonder(planlama, `/projeler/${p}/gorevler`, { ad: 'Yazma cevabı', planBaslangic: '2026-12-01', planBitis: '2026-12-02', sorumluKisiId: operator.id });
    assert.equal(yeni.statusCode, 200, yeni.body);
    assert.equal(yeni.json<ProjeYonetimiCevabi>().gorevler.some((g) => g.id === baskasi.id), false, 'yazma cevabı da süzülür');
  });

  test('ayrıntı, kanıt, kademe, iptal, düzenle: başkasının görevi 404; işleyen sonradan da görür', async () => {
    const p = await projeAc();
    const g = await gorevAc(yonetici, p, { yapanRolId: rolId('kalite') });
    const ayrinti = `/projeler/gorevler/${g.id}/ayrinti`;
    assert.equal((await oku(planlama, ayrinti)).statusCode, 404);
    assert.equal((await oku(operator, ayrinti)).statusCode, 404);
    assert.equal((await oku(planlama, `/projeler/gorevler/${g.id}/kademeler`)).statusCode, 404, 'kademe geçmişi');
    assert.equal((await oku(planlama, `/projeler/gorevler/${g.id}/kanitlar/${'0'.repeat(64)}/dosya`)).statusCode, 404, 'kanıt dosyası');
    assert.equal((await gonder(planlama, `/projeler/gorevler/${g.id}/iptal`, { surum: g.surum, gerekce: 'Deneme' })).statusCode, 404, 'tekli iptal');
    const toplu = await gonder(planlama, '/projeler/gorevler/toplu-iptal', { gorevler: [{ id: g.id, surum: g.surum }], gerekce: 'Deneme' });
    assert.equal(toplu.statusCode, 200, toplu.body);
    assert.equal(toplu.json<{ sonuclar: { tamam: boolean }[] }>().sonuclar[0]?.tamam, false, 'toplu iptal görmediğini iptal etmez');
    const duzenle = await gonder(planlama, `/projeler/gorevler/${g.id}/guncelle`, {
      ad: g.ad, aciklama: null, kilometreTasiId: null, sorumluKisiId: operator.id, planBaslangic: g.planBaslangic, planBitis: g.planBitis,
      gercekBaslangic: null, gercekBitis: null, ilerleme: 0, durum: 'yapilacak', oncekiGorevId: null, surum: g.surum,
    });
    assert.equal(duzenle.statusCode, 404, `düzenleme: ${duzenle.body}`);
    assert.equal((await oku(kalite1, ayrinti)).statusCode, 200, 'roldeki görür');
    assert.equal((await oku(yonetici, ayrinti)).statusCode, 200, 'yönetici görür');

    const ustlen = await gonder(kalite1, `/projeler/gorevler/${g.id}/ustlen`, { surum: g.surum });
    assert.equal(ustlen.statusCode, 200, ustlen.body);
    await vt().sorgu('UPDATE projeler_gorev SET yapan_rol_id = NULL, sorumlu_kisi_id = $2 WHERE id = $1', [g.id, operator.id]);
    assert.equal((await oku(kalite1, ayrinti)).statusCode, 200, 'üzerinde işlem yapan, görev başkasına geçse de görür');
    assert.equal((await oku(kalite2, ayrinti)).statusCode, 404, 'rolden çıkan görev roldeki ötekine görünmez');
  });

  test('yetki matrisi: `projeler.gorev-tumu` verilen rol başkasının görevini de görür', async () => {
    const p = await projeAc();
    const g = await gorevAc(yonetici, p, { sorumluKisiId: operator.id });
    const sef = await islemEkle('kalite', 'projeler.gorev-tumu');
    assert.deepEqual(await gorulenler(sef, p), [g.id]);
    assert.equal((await oku(sef, `/projeler/gorevler/${g.id}/ayrinti`)).statusCode, 200);
    assert.deepEqual(await gorulenler(kalite1, p), [], 'aynı roldeki işlemsiz kişi görmez');
  });
});
