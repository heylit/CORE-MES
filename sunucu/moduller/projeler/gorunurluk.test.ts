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

  test('PRJ-59: açık görevi olan proje gerekçesiz tamamlanmaz; gerekçeyle görülmeyen dahil açık görevler iptal olur, biten kalır', async () => {
    const p = await projeAc();
    const [kendi, gizli, biten] = [await gorevAc(planlama, p, { sorumluKisiId: kalite1.id }), await gorevAc(yonetici, p, { sorumluKisiId: operator.id }), await gorevAc(yonetici, p, { sorumluKisiId: operator.id })];
    await vt().sorgu("UPDATE projeler_gorev SET durum = 'bitti', gercek_baslangic = plan_baslangic, gercek_bitis = plan_bitis, ilerleme = 100, surum = surum + 1 WHERE id = $1", [biten.id]);
    assert.equal((await yonetimi(planlama, p)).acikGorevSayisi, 2, 'görülmeyen de sayılır');
    const durumlar = async () => (await vt().sorgu<{ id: number; durum: string }>('SELECT id, durum FROM projeler_gorev WHERE proje_id = $1 ORDER BY id', [p])).map((x) => x.durum);
    const kapat = async (ek: object) => {
      const s = (await vt().tek<{ surum: number; ad: string }>('SELECT surum, ad FROM projeler_proje WHERE id = $1', [p]))!;
      return gonder(planlama, `/projeler/${String(p)}/guncelle`, { ad: s.ad, firmaId: null, baslangic: null, bitis: null, aciklama: null, durum: 'tamamlandi', surum: s.surum, acikGorevDamgasi: (await yonetimi(planlama, p)).acikGorevDamgasi, ...ek });
    };
    const bos = await kapat({});
    assert.deepEqual([bos.statusCode, bos.json<{ alan: string }>().alan], [400, 'acikGorevIptalGerekcesi'], bos.body);
    assert.match(bos.json<{ mesaj: string }>().mesaj, /2 açık görev/);
    assert.equal((await kapat({ acikGorevIptalGerekcesi: 'ab' })).statusCode, 400, 'kısa gerekçe');
    assert.equal((await kapat({ acikGorevIptalGerekcesi: 'ORN gerek kalmadı', surum: 99 })).statusCode, 409);
    assert.deepEqual(await durumlar(), ['yapilacak', 'yapilacak', 'bitti'], 'ret hiçbir görevi değiştirmez');
    const tamam = await kapat({ acikGorevIptalGerekcesi: 'ORN gerek kalmadı' });
    assert.equal(tamam.statusCode, 200, tamam.body);
    assert.deepEqual(await durumlar(), ['iptal', 'iptal', 'bitti']);
    const olaylar = await vt().sorgu<{ gorev_id: number; kisi_id: number; gerekce: string }>(
      "SELECT gorev_id, kisi_id, gerekce FROM projeler_gorev_olayi WHERE olay = 'iptal' AND gorev_id = ANY($1::int[]) ORDER BY gorev_id", [[kendi.id, gizli.id]]);
    assert.deepEqual(olaylar, [kendi.id, gizli.id].map((id) => ({ gorev_id: id, kisi_id: planlama.id, gerekce: 'ORN gerek kalmadı' })));
    assert.equal((await yonetimi(planlama, p)).acikGorevSayisi, 0);
    assert.equal((await kapat({})).statusCode, 200, 'kapalı projenin öteki alanları gerekçesiz düzenlenir');
  });

  test('PRJ-59: önceden tamamlanmış projede kalan açık görev, öteki alanların düzenlenmesini durdurmaz ve iptal olmaz', async () => {
    const p = await projeAc();
    const g = await gorevAc(yonetici, p, { sorumluKisiId: operator.id });
    const s = (await vt().tek<{ surum: number }>("UPDATE projeler_proje SET durum = 'tamamlandi', surum = surum + 1 WHERE id = $1 RETURNING surum", [p]))!;
    const cevap = await gonder(planlama, `/projeler/${String(p)}/guncelle`, { ad: 'ORN yeni ad', firmaId: null, baslangic: null, bitis: null, aciklama: null, durum: 'tamamlandi', surum: s.surum });
    assert.equal(cevap.statusCode, 200, cevap.body);
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM projeler_gorev WHERE id = $1', [g.id]))!.durum, 'yapilacak');
  });

  test('PRJ-59: formda görülmeyen görev iptal olmaz: biri kapanıp biri eklenince sayı aynı kalsa da 409, damgasız istek de 409', async () => {
    const p = await projeAc();
    const eski = await gorevAc(yonetici, p, { sorumluKisiId: operator.id });
    const gorulen = (await yonetimi(planlama, p)).acikGorevDamgasi;
    await vt().sorgu("UPDATE projeler_gorev SET durum = 'iptal', surum = surum + 1 WHERE id = $1", [eski.id]);
    const yeni = await gorevAc(yonetici, p, { sorumluKisiId: operator.id });
    const s = (await vt().tek<{ surum: number; ad: string }>('SELECT surum, ad FROM projeler_proje WHERE id = $1', [p]))!;
    const kapat = (ek: object) => gonder(planlama, `/projeler/${String(p)}/guncelle`, {
      ad: s.ad, firmaId: null, baslangic: null, bitis: null, aciklama: null, durum: 'tamamlandi', surum: s.surum, acikGorevIptalGerekcesi: 'ORN gerek kalmadı', ...ek,
    });
    const ret = await kapat({ acikGorevDamgasi: gorulen });
    assert.deepEqual([ret.statusCode, ret.json<{ ayrinti: unknown }>().ayrinti], [409, { neden: 'acik-gorevler-degisti' }], ret.body);
    assert.equal((await kapat({})).statusCode, 409);
    const durum = async () => (await vt().tek<{ durum: string }>('SELECT durum FROM projeler_gorev WHERE id = $1', [yeni.id]))!.durum;
    assert.equal(await durum(), 'yapilacak');
    assert.equal((await kapat({ acikGorevDamgasi: (await yonetimi(planlama, p)).acikGorevDamgasi })).statusCode, 200);
    assert.equal(await durum(), 'iptal');
  });

  test('PRJ-59: kapanış projeyi beklerken görev eklenirse kapanış 409 olur, görev açık kalır', async () => {
    const p = await projeAc();
    const s = (await vt().tek<{ surum: number; ad: string }>('SELECT surum, ad FROM projeler_proje WHERE id = $1', [p]))!;
    let kapanis: ReturnType<typeof gonder> | undefined;
    await vt().tx(async (db) => {
      await db.sorgu('SELECT 1 FROM projeler_proje WHERE id = $1 FOR UPDATE', [p]);
      kapanis = gonder(planlama, `/projeler/${String(p)}/guncelle`, { ad: s.ad, firmaId: null, baslangic: null, bitis: null, aciklama: null, durum: 'tamamlandi', surum: s.surum });
      let bekleyen = 0;
      for (let i = 0; i < 100 && bekleyen === 0; i += 1) {
        await db.sorgu('SELECT pg_sleep(0.02)');
        bekleyen = (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))'))!.n;
      }
      assert.equal(bekleyen, 1, 'kapanış proje kilidini beklemeliydi');
      await db.sorgu("INSERT INTO projeler_gorev (proje_id, ad, sorumlu_kisi_id, plan_baslangic, plan_bitis, olusturan_id) VALUES ($1, 'ORN araya giren', $2, current_date, current_date, $2)", [p, planlama.id]);
    });
    const cevap = await kapanis!;
    assert.equal(cevap.statusCode, 409, cevap.body);
    const son = await vt().tek<{ proje: string; gorev: string }>('SELECT p.durum AS proje, g.durum AS gorev FROM projeler_proje p JOIN projeler_gorev g ON g.proje_id = p.id WHERE p.id = $1', [p]);
    assert.deepEqual([son!.proje === 'tamamlandi', son!.gorev], [false, 'yapilacak']);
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
