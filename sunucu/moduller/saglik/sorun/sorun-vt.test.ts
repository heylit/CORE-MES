import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, test } from 'node:test';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { mesgul } from '#cekirdek/hata.ts';
import { istekBitti, izlemeyiSifirla } from '#cekirdek/istek-izleme.ts';
import { isHatasiDinle, sunucuHatasiDinle } from '#cekirdek/sorun-bildirimi.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uclariKaydet } from '#cekirdek/uc.ts';
import { hataYonetiminiKur, uygulamaKur } from '#cekirdek/uygulama.ts';
import { isTanimi, zamanlayiciKur } from '#cekirdek/zamanlayici.ts';
import { HATA_KODU_BASLIGI } from '#paylasilan/hata.ts';
import type { SorunAyrintisi, SorunPaketi, SorunlarCevabi, SurumlerCevabi } from '#paylasilan/sozlesme/sorun.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { saglikUclari } from '../uclar.ts';
import { surumBilgisiOku, type SurumBilgisi } from './calisan-surum.ts';
import { COMMIT_LISTESI_DOSYASI, ekranGorulmesi, isGorulmesi, sayiGorulmesi, sunucuGorulmesi } from './kurallar.ts';
import type { CalisanSurum, Gorulme } from './kurallar.ts';
import { DERLEME_EN_COK, KUYRUK_EN_COK, SorunKuyrugu } from './kuyruk.ts';
import { SorunYazici, acikSorunSayisi, sorunTemizligi } from './servis.ts';
import { SORUN_EN_COK } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
const [S1, S2, S3] = ['1', '2', '3'].map((k) => k.repeat(40)) as [string, string, string];
const GUN = 86_400_000;
const surum = (commit: string, commitler: readonly string[] | null = null): SurumBilgisi =>
  ({ commit, yayin: `yayin-${commit.slice(0, 1)}`, commitler: commitler === null ? null : new Set(commitler) });
const SESSIZ = { hata: () => undefined };

describe('sorun kaydı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let uyg: FastifyInstance;
  let yonetici = '';
  let bakan = '';
  let kuyruk = new SorunKuyrugu();
  let calisan: CalisanSurum = { commit: null, yayin: null, commitler: null, ilkAcilis: null };
  // Denemenin saati; süreye bağlı hiçbir kural gerçek saatle koşmaz.
  let an = new Date('2026-06-15T09:00:00Z');
  const acik = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  const oku = async (yol: string, cookie = yonetici) => uyg.inject({ method: 'GET', url: `/api/saglik/sorunlar${yol}`, headers: { cookie } });
  const yaz = async (yol: string, govde: object, cookie = yonetici) => uyg.inject({ method: 'POST', url: `/api/saglik/sorunlar${yol}`, headers: { cookie }, payload: govde });
  const liste = async (sorgu = '?suzgec=hepsi'): Promise<SorunlarCevabi> => (await oku(sorgu)).json();
  const ayrinti = async (id: number): Promise<SorunAyrintisi> => (await oku(`/${String(id)}`)).json();
  const tek = async (): Promise<SorunAyrintisi> => {
    const l = await liste();
    assert.equal(l.satirlar.length, 1, JSON.stringify(l.satirlar.map((s) => s.baslik)));
    return ayrinti(l.satirlar[0]?.id ?? 0);
  };
  // Sunucunun bu sürümle açılması: yeni süreç, yeni yazıcı.
  const ac = async (b: SurumBilgisi): Promise<SorunYazici> => {
    const y = new SorunYazici(kuyruk, async () => b, () => an);
    await y.tur(acik().vt, SESSIZ);
    calisan = y.calisan();
    return y;
  };
  const ekran = (ek: Partial<{ hata: string; commit: string | null; kisi: number }> = {}): Gorulme =>
    ekranGorulmesi({ sayfa: '/siparisler', hata: ek.hata ?? 'Error: deneme', yigin: 'Error: deneme\n    at f (http://s/a.js:1:1)', surum: '1', commit: ek.commit ?? null }, ek.kisi ?? 1, an);
  const gorul = async (y: SorunYazici, g: Gorulme, kez = 1): Promise<void> => {
    for (let i = 0; i < kez; i++) kuyruk.ekle(g);
    await y.tur(acik().vt, SESSIZ, true);
  };
  const duzelt = async (id: number, commit: string | null) => yaz(`/${String(id)}/durum`, { eylem: 'duzeltildi', commit, surum: (await ayrinti(id)).surum });
  const ilerle = (ms: number): void => { an = new Date(an.getTime() + ms); };

  before(async () => {
    ortam = await testVeritabaniKur('sorun');
    const tam = await uygulamaKur({ vt: acik().vt, ayar: acik().ayar, kimlik: kimlikCozucu(acik().vt), denetle: denetimYaz });
    await acik().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const bakanId = await acik().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Bakan', kullaniciAdi: 'bakan', parola: PAROLA }));
    await acik().vt.sorgu("INSERT INTO rol (kod, ad) VALUES ('bakan', 'Bakan')");
    await acik().vt.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'bakan') WHERE kisi_id = $1", [bakanId]);
    const giris = async (kullaniciAdi: string): Promise<string> => {
      const c = await tam.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(c.statusCode, 200, c.body);
      return String(c.headers['set-cookie'] ?? '').split(';')[0] ?? '';
    };
    yonetici = await giris('yonetici');
    bakan = await giris('bakan');
    await tam.close();
    uyg = Fastify();
    hataYonetiminiKur(uyg);
    const cozucu = kimlikCozucu(acik().vt);
    uclariKaydet(uyg, saglikUclari(30, { ayarOku: () => ({ commit: null, ortam: 'test' }), gitOku: async () => null, sorunKuyrugu: { ekle: (g) => { kuyruk.ekle(g); }, get kaydedilemeyen() { return kuyruk.kaydedilemeyen; } } as SorunKuyrugu, calisanSurum: () => calisan, simdi: () => an }), {
      vt: acik().vt, denetle: denetimYaz,
      // 'bakan' yalnız okuma işlemini taşır (K17), `x-okuyamaz` başlığı yalnız yönetme işlemini, `x-stoksuz` stok dışında ikisini; işlem listesi kimlikten gelir.
      kimlik: async (istek) => {
        const k = await cozucu(istek);
        if (k !== null && istek.headers['x-okuyamaz'] !== undefined) return { ...k, islemler: ['guvenlik.yonet'] };
        if (k !== null && istek.headers['x-stoksuz'] !== undefined) return { ...k, islemler: ['guvenlik.yonet', 'saglik.ayrinti-oku'] };
        return k !== null && istek.headers.cookie === bakan ? { ...k, islemler: ['saglik.ayrinti-oku'] } : k;
      },
    });
  });
  after(async () => {
    await uyg?.close();
    await ortam?.kaldir();
  });
  beforeEach(async () => {
    await acik().vt.sorgu('DELETE FROM saglik_sorun');
    await acik().vt.sorgu('DELETE FROM saglik_surum');
    kuyruk = new SorunKuyrugu();
    an = new Date('2026-06-15T09:00:00Z');
  });

  test('T7: bir dakikada aynı sorundan 100 görülme tek satırda 100 sayılır; ilki hemen, kalanı dakikada bir ya da kapanışta yazılır', async () => {
    const y = await ac(surum(S1));
    kuyruk.ekle(ekran());
    await y.tur(acik().vt, SESSIZ);
    assert.equal((await tek()).kez, 1);
    for (let i = 1; i < 100; i++) kuyruk.ekle(ekran({ kisi: i % 3 }));
    ilerle(10_000);
    await y.tur(acik().vt, SESSIZ);
    assert.equal((await tek()).kez, 1, 'dakika dolmadan yeniden yazılmaz');
    await y.tur(acik().vt, SESSIZ, true);
    const s = await tek();
    assert.deepEqual([s.kez, s.kisiSayisi, s.gunler.reduce((a, b) => a + b, 0), s.ornekler.length], [100, 3, 100, 2]);
    kuyruk.ekle(ekran());
    ilerle(60_000);
    await y.tur(acik().vt, SESSIZ);
    assert.equal((await tek()).kez, 101);
  });

  test('en yeni 5 örnek ve en çok 51 kişi tutulur', async () => {
    const y = await ac(surum(S1));
    for (let i = 0; i < 7; i++) { ilerle(1000); await gorul(y, { ...ekran(), hataKodu: `k${String(i)}` }); }
    for (let i = 0; i < 60; i++) kuyruk.ekle(ekran({ kisi: 100 + i }));
    await y.tur(acik().vt, SESSIZ, true);
    for (let i = 0; i < 5; i++) kuyruk.ekle(ekran({ kisi: 200 + i }));
    await y.tur(acik().vt, SESSIZ, true);
    const s = await tek();
    assert.deepEqual([s.ornekler.length, s.kisiSayisi], [5, 51]);
    assert.ok(!s.ornekler.some((o) => o.hataKodu === 'k0'));
  });

  test('K4, T1, T3: commit yazılan düzeltme yalnız onu içeren sürümde "geri geldi" olur; ilk an ve toplam kez korunur', async () => {
    let y = await ac(surum(S1, [S1]));
    await gorul(y, ekran({ commit: S1 }), 3);
    const ilk = await tek();
    assert.equal(ilk.durum, 'yeni');
    ilerle(1000);
    const c = await duzelt(ilk.id, S3.slice(0, 10));
    assert.deepEqual([c.statusCode, c.json().durum], [200, 'kurulum'], c.body);
    // Düzeltmeyi içermeyen paket kurulur ve hata gelir.
    ilerle(GUN);
    y = await ac(surum(S2, [S1, S2]));
    await gorul(y, ekran({ commit: S2 }));
    assert.equal((await tek()).durum, 'kurulum');
    // İçeren paket: önce izlenir, eski sekme yalnız sayılır, yeni sürümün hatası geri getirir.
    ilerle(GUN);
    y = await ac(surum(S3, [S1, S2, S3]));
    assert.equal((await tek()).durum, 'izleniyor');
    await gorul(y, ekran({ commit: S1 }));
    assert.equal((await tek()).durum, 'izleniyor');
    await gorul(y, ekran({ commit: S3 }));
    const geri = await tek();
    assert.deepEqual([geri.durum, geri.kez, geri.ilkAn, geri.sonSurum], ['geri', 6, ilk.ilkAn, 'yayin-3']);
    ilerle(1000);
    assert.equal((await duzelt(geri.id, null)).json().durum, 'kurulum');
    assert.deepEqual([(await tek()).kez, (await tek()).ilkAn], [6, ilk.ilkAn]);
  });

  test('commit yazılmayan düzeltme yeni sürümde görülürse sorulur; Hayır yeniden kurulum bekletir, Evet geri getirir', async () => {
    let y = await ac(surum(S1));
    await gorul(y, ekran({ commit: S1 }));
    const { id } = await tek();
    ilerle(1000);
    await duzelt(id, null);
    ilerle(1000);
    y = await ac(surum(S2));
    assert.equal((await tek()).durum, 'izleniyor');
    await gorul(y, ekran({ commit: S2 }));
    let s = await tek();
    assert.deepEqual([s.durum, s.surumSorusu, s.eylemler], ['izleniyor', true, ['yeniden-ac', 'surum-evet', 'surum-hayir']]);
    assert.equal((await liste('')).satirlar.length, 1, 'cevap bekleyen soru açık listesindedir');
    s = (await yaz(`/${String(id)}/durum`, { eylem: 'surum-hayir', surum: s.surum })).json();
    assert.deepEqual([s.durum, s.surumSorusu, s.duzeltmeCommit], ['kurulum', false, null]);
    await gorul(y, ekran({ commit: S2 }));
    assert.equal((await tek()).durum, 'kurulum', 'aynı sürümde yeniden sorulmaz');
    ilerle(GUN);
    y = await ac(surum(S3));
    await gorul(y, ekran({ commit: S3 }));
    s = await tek();
    assert.equal((await yaz(`/${String(id)}/durum`, { eylem: 'surum-evet', surum: s.surum })).json().durum, 'geri');
  });

  test('T2: izlenen gün yalnız düzeltmeyi içeren sürüm çalışırken artar; yedi gün dolunca kişi kapatır', async () => {
    let y = await ac(surum(S1, [S1]));
    await gorul(y, ekran({ commit: S1 }));
    const { id } = await tek();
    await duzelt(id, S2.slice(0, 7));
    ilerle(GUN);
    y = await ac(surum(S2, [S1, S2]));
    assert.equal((await tek()).izlenenGun, 0);
    for (let i = 0; i < 3; i++) { ilerle(GUN); await y.tur(acik().vt, SESSIZ); await y.tur(acik().vt, SESSIZ); }
    assert.equal((await tek()).izlenenGun, 3, 'günde bir artar');
    const eski = await ac(surum(S1, [S1]));
    for (let i = 0; i < 8; i++) { ilerle(GUN); await eski.tur(acik().vt, SESSIZ); }
    assert.equal((await tek()).izlenenGun, 3, 'eski sürümde geçen gün sayılmaz');
    await gorul(eski, ekran({ commit: S1 }));
    assert.deepEqual([(await tek()).durum, (await tek()).izlenenGun], ['izleniyor', 0], 'görülünce baştan sayılır');
    y = await ac(surum(S2, [S1, S2]));
    for (let i = 0; i < 6; i++) { ilerle(GUN); await y.tur(acik().vt, SESSIZ); }
    await gorul(y, ekran({ commit: S1 }));
    assert.deepEqual([(await tek()).durum, (await tek()).izlenenGun], ['izleniyor', 6], 'eski sekmenin hatası yalnız sayılır');
    let s = await tek();
    assert.equal((await yaz(`/${String(id)}/durum`, { eylem: 'coz', surum: s.surum })).statusCode, 409);
    ilerle(GUN);
    await y.tur(acik().vt, SESSIZ);
    s = await tek();
    assert.equal(s.izlenenGun, 7);
    assert.equal((await yaz(`/${String(id)}/durum`, { eylem: 'coz', surum: s.surum })).json().durum, 'cozuldu');
    await gorul(y, ekran({ commit: S2 }));
    assert.equal((await tek()).durum, 'geri');
  });

  test('T8: sayaç yazımı sürümü artırmaz; iki yönetici aynı anda: biri 409', async () => {
    const y = await ac(surum(S1));
    await gorul(y, ekran());
    const s = await tek();
    await gorul(y, ekran(), 20);
    const yol = `/${String(s.id)}/durum`;
    const c = await Promise.all([yaz(yol, { eylem: 'bak', surum: s.surum }), yaz(yol, { eylem: 'yok-say', neden: 'Deneme', surum: s.surum })]);
    assert.deepEqual(c.map((x) => x.statusCode).sort(), [200, 409]);
    assert.equal((await tek()).kez, 21);
  });

  test('yok sayılan: neden zorunlu, açık listesinde görünmez, eşikte yeniden açılır', async () => {
    const y = await ac(surum(S1));
    await gorul(y, ekran(), 5);
    const s = await tek();
    const yol = `/${String(s.id)}/durum`;
    assert.equal((await yaz(yol, { eylem: 'yok-say', neden: ' ', surum: s.surum })).statusCode, 400);
    const c: SorunAyrintisi = (await yaz(yol, { eylem: 'yok-say', neden: 'Zararsız', surum: s.surum })).json();
    assert.deepEqual([c.durum, c.not, c.yokEsik], ['yok', 'Zararsız', 20]);
    assert.equal((await yaz(yol, { eylem: 'duzeltildi', commit: null, surum: c.surum })).statusCode, 409, 'izinsiz geçiş');
    await gorul(y, ekran(), 19);
    assert.equal((await liste('')).satirlar.length, 0);
    assert.equal((await liste()).son24Saat, 0);
    await gorul(y, ekran());
    assert.equal((await tek()).durum, 'yeni');
  });

  test('K17: yalnız okuyan listeyi ve ayrıntıyı görür, durum ve not yazamaz; not sürümü yazılır', async () => {
    const y = await ac(surum(S1));
    await gorul(y, ekran());
    const s = await tek();
    assert.equal((await oku('', bakan)).statusCode, 200);
    assert.equal((await oku(`/${String(s.id)}`, bakan)).statusCode, 200);
    assert.equal((await yaz(`/${String(s.id)}/durum`, { eylem: 'bak', surum: s.surum }, bakan)).statusCode, 403);
    assert.equal((await yaz(`/${String(s.id)}/not`, { not: 'x', surum: s.surum }, bakan)).statusCode, 403);
    // Cevap kişilerin örneklerini taşır: okuma işlemi olmayan yazamaz da.
    for (const [yol, govde] of [['durum', { eylem: 'bak', surum: s.surum }], ['not', { not: 'x', surum: s.surum }]] as const) {
      const r = await uyg.inject({ method: 'POST', url: `/api/saglik/sorunlar/${String(s.id)}/${yol}`, headers: { cookie: yonetici, 'x-okuyamaz': '1' }, payload: govde });
      assert.equal(r.statusCode, 403, yol);
    }
    const c = await yaz(`/${String(s.id)}/not`, { not: ' Neden bulundu ', surum: s.surum });
    assert.deepEqual([c.statusCode, c.json().not, c.json().surum], [200, 'Neden bulundu', s.surum + 1]);
    assert.equal((await yaz(`/${String(s.id)}/not`, { not: 'x', surum: s.surum })).statusCode, 409);
    assert.equal((await oku('/999999')).statusCode, 404);
  });

  test('T10: hatadan önceki adımlar örneğe yazılır; paket görülür, alınınca deftere düşer; iki yetki de aranır', async () => {
    const y = await ac(surum(S1));
    izlemeyiSifirla();
    const kisi = await acik().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'yonetici'");
    const bitir = (yontem: string, kalip: string, durum: number) => { istekBitti(0, { yontem, adres: '/gizli/4123', kisiId: kisi?.id ?? 0, durum, sureMs: 30, hata: 'ORN Metal Sanayi', kalip }); };
    bitir('GET', '/saglik/sorunlar/:id', 200);
    bitir('POST', '/saglik/ekran-hatalari', 200);
    bitir('POST', '/saglik/sorunlar/:id/not', 409);
    const c = await uyg.inject({ method: 'POST', url: '/api/saglik/ekran-hatalari', headers: { cookie: yonetici }, payload: { sayfa: '/siparisler', hata: 'TypeError: ORN Metal Sanayi yok', yigin: 'TypeError: ORN Metal Sanayi yok\n    at Satir (http://s/assets/a.js:1:2)', surum: '1', commit: null } });
    assert.equal(c.statusCode, 200, c.body);
    await y.tur(acik().vt, SESSIZ, true);
    izlemeyiSifirla();
    const s = await tek();
    assert.deepEqual(s.ornekler[0]?.adimlar?.map((a) => [a.yontem, a.uc, a.durum, a.sureMs]), [['GET', '/saglik/sorunlar/:id', 200, 30], ['POST', '/saglik/sorunlar/:id/not', 409, 30]]);

    const yol = `/${String(s.id)}/paket`;
    const paket = (await oku(yol)).json<SorunPaketi>();
    assert.ok(paket.metin.includes('POST /saglik/sorunlar/:id/not, sonuç 409') && paket.metin.includes('at Satir (assets/a.js:1:2)'), paket.metin);
    assert.ok(!paket.metin.includes('ORN') && !paket.metin.includes('4123'), paket.metin);
    assert.ok((await oku(`${yol}?ileti=1`)).json<SorunPaketi>().metin.includes('ORN Metal Sanayi yok'));
    const defter = async (): Promise<number> => (await acik().sahip.sorgu("SELECT 1 FROM denetim_kaydi WHERE yol = '/saglik/sorunlar/:id/paket-al' AND kisi_id = $1", [kisi?.id])).length;
    assert.equal(await defter(), 0, 'görmek deftere yazılmaz');
    const alinan = await yaz(`${yol}-al`, { ileti: false, not: false });
    assert.deepEqual([alinan.statusCode, alinan.json<SorunPaketi>().metin], [200, paket.metin], 'alınan, görülenin aynısıdır');
    assert.equal(await defter(), 1);

    assert.equal((await oku(yol, bakan)).statusCode, 403);
    assert.equal((await yaz(`${yol}-al`, { ileti: false, not: false }, bakan)).statusCode, 403);
    for (const istek of [{ method: 'GET' as const, url: `/api/saglik/sorunlar${yol}` }, { method: 'POST' as const, url: `/api/saglik/sorunlar${yol}-al`, payload: { ileti: false, not: false } }]) {
      assert.equal((await uyg.inject({ ...istek, headers: { cookie: yonetici, 'x-okuyamaz': '1' } })).statusCode, 403, istek.url);
    }
    assert.equal((await oku('/999999/paket')).statusCode, 404);
  });

  test('pakete giren kısıt adı şemada aranır', async () => {
    const y = await ac(surum(S1));
    const g = (kisit: string): Gorulme => ({ ...ekran(), tur: 'sunucu', sayfa: null, uc: null, parmakIzi: kisit, ileti: `23505 ${kisit}: duplicate key` });
    const paketi = async (kisit: string): Promise<string> => {
      await gorul(y, g(kisit));
      const id = (await acik().sahip.tek<{ id: string }>('SELECT id FROM saglik_sorun WHERE parmak_izi = $1', [kisit]))?.id ?? '';
      return (await oku(`/${id}/paket`)).json<SorunPaketi>().metin;
    };
    assert.ok((await paketi('saglik_sorun_parmak_benzersiz')).includes('Kısıt: saglik_sorun_parmak_benzersiz'));
    assert.ok(!(await paketi('orn_metal_sanayi')).includes('orn_metal'));
  });

  test('liste: geri gelen önce, sayılar, arama deseni düz metindir, sayfalama', async () => {
    const y = await ac(surum(S1));
    for (const h of ['Error: a', 'Error: b', 'Error: c']) { ilerle(1000); await gorul(y, ekran({ hata: h })); }
    await acik().vt.sorgu("UPDATE saglik_sorun SET durum = 'geri', baslik = 'Oran 5% hata' WHERE id = (SELECT min(id) FROM saglik_sorun)");
    const l = await liste('');
    assert.equal(l.satirlar[0]?.durum, 'geri');
    assert.deepEqual(l.sayilar, { acik: 3, geri: 1, bekleyen: 0, bakilacak: 3 });
    await acik().vt.sorgu("UPDATE saglik_sorun SET durum = 'bakiliyor' WHERE durum = 'yeni'");
    assert.deepEqual((await liste('')).sayilar, { acik: 3, geri: 1, bekleyen: 0, bakilacak: 1 }, 'birinin baktığı sorun bekleyen iş değildir');
    assert.equal(l.son24Saat, 3);
    assert.equal((await liste('?ara=5%25')).satirlar.length, 1);
    assert.equal((await liste('?ara=%25')).satirlar.length, 1);
    assert.equal((await liste('?suzgec=geri')).satirlar.length, 1);
    assert.equal(l.satirlar[0]?.gunler.length, 14);
    assert.equal(l.satirlar[0]?.gunler.at(-1), 1);
  });

  test('kurulumlar: yeni sorun ilk görüldüğü sürüme yazılır, çalışan sürümde düzelen ve geri gelen sayılır; menü sayısı açık sorundur', async () => {
    const surumler = async (cookie = yonetici) => uyg.inject({ method: 'GET', url: '/api/saglik/surumler', headers: { cookie } });
    assert.equal((await surumler('')).statusCode, 401);
    calisan = { commit: null, yayin: null, commitler: null, ilkAcilis: null };
    assert.deepEqual((await surumler()).json(), { calisan: null, geriGelen: null, duzelen: null, satirlar: [] }, 'sürüm bilinmiyorsa sayı uydurulmaz');
    let y = await ac(surum(S1, [S1]));
    ilerle(1000);
    for (const h of ['Error: a', 'Error: b', 'Error: c']) await gorul(y, ekran({ hata: h, commit: S1 }));
    const [a, b, c] = (await liste()).satirlar.map((x) => x.id).sort((x, z) => x - z) as [number, number, number];
    ilerle(1000);
    await duzelt(a, S2);
    await duzelt(b, S2);
    await yaz(`/${String(c)}/durum`, { eylem: 'yok-say', neden: 'Deneme', surum: (await ayrinti(c)).surum });
    ilerle(GUN);
    y = await ac(surum(S2, [S1, S2]));
    ilerle(1000);
    await gorul(y, ekran({ hata: 'Error: b', commit: S2 }));
    await gorul(y, ekran({ hata: 'Error: d', commit: S2 }));
    const v = (await surumler()).json<SurumlerCevabi>();
    assert.deepEqual({ ...v, satirlar: v.satirlar.map((x) => [x.commit, x.yayin, x.yeniSorun]) }, {
      calisan: S2, geriGelen: 1, duzelen: 1, satirlar: [[S2, 'yayin-2', 1], [S1, 'yayin-1', 2]],
    });
    ilerle(GUN);
    await ac(surum(S3, [S1, S2, S3]));
    const { geriGelen, duzelen } = (await surumler()).json<SurumlerCevabi>();
    assert.deepEqual([geriGelen, duzelen], [0, 0], 'önceki sürümde olan yeni kuruluma yazılmaz');
    assert.equal(await acik().vt.tx((db) => acikSorunSayisi(db, [])), 2, 'geri gelen ile yeni; izlenen ve yok sayılan girmez');
  });

  test('K23: stok farkı stok yetkisi olmayana satırıyla, sayısıyla ve adresiyle görünmez; art arda denetim tek sorundur', async () => {
    const y = await ac(surum(S1));
    ilerle(1000);
    await gorul(y, sayiGorulmesi({ denetim: 'stok-defter', farkSayisi: 1 }, an));
    await gorul(y, sayiGorulmesi({ denetim: 'stok-defter', farkSayisi: 3 }, an));
    const s = await tek();
    assert.deepEqual([s.tur, s.neden, s.baslik, s.kez, s.ornekler[0]?.ileti], ['sayi', 'stok-defter', 'Stok sayıları hareketlerle uyuşmuyor', 2, '3 stok satırı hareketlerin toplamını tutmuyor.']);
    const bakanGozu = async (yol: string) => (await uyg.inject({ method: 'GET', url: `/api/saglik${yol}`, headers: { cookie: bakan } }));
    const l = (await bakanGozu('/sorunlar?suzgec=hepsi')).json<SorunlarCevabi>();
    assert.deepEqual([l.satirlar, l.toplam, l.son24Saat, l.sayilar], [[], 0, 0, { acik: 0, geri: 0, bekleyen: 0, bakilacak: 0 }]);
    assert.deepEqual([(await liste()).sayilar.acik, (await liste()).son24Saat], [1, 1]);
    assert.equal((await bakanGozu(`/sorunlar/${String(s.id)}`)).statusCode, 404);
    assert.deepEqual([(await bakanGozu('/surumler')).json<SurumlerCevabi>().satirlar[0]?.yeniSorun, (await uyg.inject({ method: 'GET', url: '/api/saglik/surumler', headers: { cookie: yonetici } })).json<SurumlerCevabi>().satirlar[0]?.yeniSorun], [0, 1]);
    assert.deepEqual(await acik().vt.tx(async (db) => [await acikSorunSayisi(db, ['saglik.ayrinti-oku']), await acikSorunSayisi(db, ['stok.eksi-onayla'])]), [0, 1]);
    // Yönetme yetkisi olan ama stok farkını göremeyen de değiştiremez.
    const yonetenBakan = { cookie: yonetici, 'x-stoksuz': '1' };
    for (const [uc, govde] of [['durum', { eylem: 'bak', surum: s.surum }], ['not', { not: 'x', surum: s.surum }], ['paket-al', { ileti: false, not: false }]] as const) {
      assert.equal((await uyg.inject({ method: 'POST', url: `/api/saglik/sorunlar/${String(s.id)}/${uc}`, headers: yonetenBakan, payload: govde })).statusCode, 404, uc);
    }
    // Eski sürüm numarası da kaydın varlığını ele vermez.
    assert.equal((await uyg.inject({ method: 'POST', url: `/api/saglik/sorunlar/${String(s.id)}/durum`, headers: yonetenBakan, payload: { eylem: 'bak', surum: s.surum + 1 } })).statusCode, 404);
    assert.equal((await yaz(`/${String(s.id)}/not`, { not: 'Sayım yapılacak', surum: s.surum })).statusCode, 200);
    const paket = (await yaz(`/${String(s.id)}/paket-al`, { ileti: false, not: false })).json<{ metin: string }>().metin;
    assert.match(paket, /stok bakiyesi hareketlerin toplamını tutmuyor[\s\S]*Tutmayan satır: 3[\s\S]*## Stok farkları/);
  });

  test('dolu liste: en eski kapanmış sorun yer açar; hepsi açıksa yeni sorun yazılmaz, sayılır ve söylenir', async () => {
    const y = await ac(surum(S1));
    await acik().vt.sorgu(
      `INSERT INTO saglik_sorun (parmak_izi, tur, neden, baslik, kez, ilk_an, son_an)
       SELECT 'p' || n, 'ekran', 'beklenmeyen', 'Sorun ' || n, 1, $2, $2 FROM generate_series(1, $1::int) AS n`, [SORUN_EN_COK, an]);
    await gorul(y, ekran(), 3);
    let l = await liste();
    assert.deepEqual([l.dolu, l.kaydedilemeyen, l.toplam], [true, 3, SORUN_EN_COK]);
    await acik().vt.sorgu("UPDATE saglik_sorun SET durum = 'cozuldu', duzeltme_an = now() WHERE parmak_izi = 'p7'");
    await gorul(y, ekran());
    l = await liste('?suzgec=hepsi&ara=Sipari');
    assert.equal(l.satirlar.length, 1);
    assert.equal((await acik().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM saglik_sorun WHERE parmak_izi = 'p7'"))?.n, 0);
  });

  test('K21: 91 günlük örnek silinir, açık sorun durur; kapanmış sorun 90 günde silinir', async () => {
    const y = await ac(surum(S1));
    await gorul(y, ekran({ hata: 'Error: a' }));
    await gorul(y, ekran({ hata: 'Error: b' }));
    await acik().vt.sorgu("UPDATE saglik_sorun SET durum = 'cozuldu', duzeltme_an = now() WHERE id = (SELECT max(id) FROM saglik_sorun)");
    const son = new Date(an.getTime() + 91 * GUN);
    assert.deepEqual(await acik().vt.tx((db) => sorunTemizligi(db, new Date(an.getTime() + 89 * GUN))), { ornek: 0, sorun: 0 });
    assert.deepEqual(await acik().vt.tx((db) => sorunTemizligi(db, son)), { ornek: 2, sorun: 1 });
    assert.deepEqual((await tek()).ornekler, []);
  });

  test('K19: gerçek benzersizlik ihlalindeki değer sorun tablolarına girmez, kısıt adı girer', async () => {
    const y = await ac(surum(S1));
    const hata = await acik().vt.tx(async (db) => {
      await db.sorgu("INSERT INTO saglik_surum (commit, ilk_acilis) VALUES ('gizlideger', now()), ('gizlideger', now())");
    }).then(() => null, (h: unknown) => h);
    assert.ok(hata !== null);
    await gorul(y, sunucuGorulmesi({ hata, yontem: 'POST', uc: '/x', kisiId: null, istekKodu: 'k' }, an));
    const metin = JSON.stringify(await acik().vt.sorgu('SELECT s.*, o.* FROM saglik_sorun s JOIN saglik_sorun_ornek o ON o.sorun_id = s.id'));
    assert.ok(!metin.includes('gizlideger'), metin);
    assert.ok(metin.includes('saglik_surum_pk'), metin);
  });

  test('K5: veritabanı yokken görülme kuyrukta kalır ve sonra yazılır; veri hatası düşer, sayılır ve günlüğe yazılır', async () => {
    const y = await ac(surum(S1));
    kuyruk.ekle(ekran());
    const yok = { tx: async () => { throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); } };
    await y.tur(yok, SESSIZ);
    kuyruk.ekle(ekran({ kisi: 2 }));
    await y.tur(acik().vt, SESSIZ);
    assert.deepEqual([(await tek()).kez, (await tek()).kisiSayisi, kuyruk.kaydedilemeyen], [2, 2, 0]);
    const iletiler: string[] = [];
    await y.tur(acik().vt, SESSIZ, true);
    kuyruk.ekle({ ...ekran({ hata: 'Error: bozuk' }), baslik: '' });
    await y.tur(acik().vt, { hata: (m) => { iletiler.push(m); } }, true);
    assert.deepEqual([iletiler, kuyruk.kaydedilemeyen], [['Sorun kaydı yazılamadı'], 1]);
    assert.equal((await tek()).kez, 2);
  });
});

describe('çalışan sürüm', () => {
  test('paketin listesi okunur; git ve ortam yokken commit listeden bilinir; başka sürümün listesi kullanılmaz', async () => {
    const kok = await mkdtemp(join(tmpdir(), 'sorun-surum-'));
    try {
      assert.deepEqual((({ commit, commitler }) => ({ commit, commitler }))(await surumBilgisiOku(kok, async () => null)), { commit: null, commitler: null });
      await writeFile(join(kok, COMMIT_LISTESI_DOSYASI), `${S2}\n${S1}\n`);
      const b = await surumBilgisiOku(kok, async () => null);
      assert.deepEqual([b.commit, b.commitler?.has(S1)], [S2, true]);
      assert.equal((await surumBilgisiOku(kok, async () => S3)).commitler, null);
    } finally {
      await rm(kok, { recursive: true, force: true });
    }
  });
});

describe('sorun kuyruğu ve çekirdek bildirimi', () => {
  test('veritabanı yokken yinelenen denemeler ve değişen commit kaydı büyütmez', () => {
    const k = new SorunKuyrugu();
    const g = (i: number): Gorulme => ekranGorulmesi({ sayfa: '/siparisler', hata: 'Error: a', yigin: null, surum: '1', commit: i.toString(16).padStart(40, '0') }, i, new Date(i));
    for (let i = 0; i < 500; i++) {
      k.ekle(g(i));
      const [s] = k.siradakiler(0, true);
      const b = k.al(s?.parmakIzi ?? '');
      k.ekle(g(i));
      if (b !== null) k.geriKoy(s?.parmakIzi ?? '', b);
    }
    const [son] = k.siradakiler(0, true);
    assert.deepEqual([son?.sorun.kez, son?.sorun.derlemeler.length, son?.sorun.kisiler.size], [1000, DERLEME_EN_COK, 51]);
    assert.deepEqual(son?.sorun.derlemeler.map((d) => d.an.getTime()).sort((a, b) => a - b), Array.from({ length: DERLEME_EN_COK }, (_, i) => 500 - DERLEME_EN_COK + i), 'en eski derlemeler atılır');
  });

  test('dolu kuyruk yeni sorunu düşürür ve sayar, var olanın sayısı artar', () => {
    const k = new SorunKuyrugu();
    const g = (n: number): Gorulme => ({ ...sunucuGorulmesi({ hata: new Error('x'), yontem: 'GET', uc: '/x', kisiId: null, istekKodu: null }, new Date(0)), parmakIzi: `p${String(n)}` });
    for (let i = 0; i < KUYRUK_EN_COK + 5; i++) k.ekle(g(i));
    k.ekle(g(0));
    assert.deepEqual([k.siradakiler(0).length, k.kaydedilemeyen, k.al('p0')?.kez], [KUYRUK_EN_COK, 5, 2]);
  });

  test('K5, K20: 50 meşgul cevap tek görülme kümesidir; dinleyici hata verse de cevap değişmez; 4xx bildirilmez', async () => {
    const k = new SorunKuyrugu();
    const uyg = Fastify();
    hataYonetiminiKur(uyg);
    uyg.get('/api/deneme/:id', () => { throw mesgul(); });
    uyg.get('/api/patlar/:id', () => { throw new Error('beklenmedik'); });
    try {
      sunucuHatasiDinle((h) => { k.ekle(sunucuGorulmesi(h, new Date(0))); });
      const cevaplar = await Promise.all(Array.from({ length: 50 }, (_, i) => uyg.inject(`/api/deneme/${String(i)}?ara=gizli`)));
      assert.ok(cevaplar.every((c) => c.statusCode === 503));
      await uyg.inject('/api/yok');
      const [tek, ...baska] = k.siradakiler(0);
      assert.deepEqual([baska.length, tek?.sorun.kez, tek?.sorun.son.baslik], [0, 50, 'Sunucu meşgul']);
      const c = await uyg.inject('/api/patlar/4123');
      const patlar = k.siradakiler(0).find((s) => s.sorun.son.uc === 'GET /patlar/:id');
      assert.equal(patlar?.sorun.son.hataKodu, c.headers[HATA_KODU_BASLIGI]);
      sunucuHatasiDinle(() => { throw new Error('dinleyici'); });
      const d = await uyg.inject('/api/patlar/4123');
      assert.deepEqual([d.statusCode, d.json()], [c.statusCode, c.json()]);
    } finally {
      sunucuHatasiDinle(null);
      await uyg.close();
    }
  });

  test('K3: düşen zamanlanmış iş bildirilir', async () => {
    const k = new SorunKuyrugu();
    const bitti = new Promise<void>((coz) => { isHatasiDinle((h) => { k.ekle(isGorulmesi(h, new Date(0))); coz(); }); });
    const z = zamanlayiciKur({
      vt: { tx: async (is: (db: never) => Promise<unknown>) => is({ tek: async () => ({ alindi: true }) } as never) } as never,
      gunluk: { warn: () => undefined, error: () => undefined },
      isler: [isTanimi({ ad: 'deneme-isi', aralikMs: 1000, ilkGecikmeMs: 0, calis: async () => { throw new Error('düştü'); } })],
    });
    // Zamanlayıcının saati süreci ayakta tutmaz; bu saat olmadan son test, iş koşmadan biten süreçle yarıda kalabilir.
    const ayakta = setInterval(() => undefined, 1000);
    try {
      z.baslat();
      await bitti;
      assert.deepEqual(k.siradakiler(0).map((s) => [s.sorun.son.tur, s.sorun.son.uc]), [['is', 'deneme-isi']]);
    } finally {
      clearInterval(ayakta);
      await z.durdur(1000);
      isHatasiDinle(null);
    }
  });
});
