import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SoruListesiCevabi } from '#paylasilan/sozlesme/denetim-sorulari.ts';
import type { IcDenetimCevabi } from '#paylasilan/sozlesme/ic-denetimler.ts';
import { kablola } from './kablolama.ts';
import { denetimYaz } from './moduller/denetim/disari.ts';
import { tekrarDeposu } from './moduller/istek-kimligi/disari.ts';
import { acikDofler } from './moduller/kalite-merkezi/disari.ts';
import * as kalite from './moduller/kalite-merkezi/servis.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from './moduller/kisiler/disari.ts';
import { kimlikCozucu } from './moduller/oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
const YOL = '/denetim-hazirlik/ic-denetimler';
const TERMIN = '2099-01-10';
type DofGovdesi = Record<string, unknown> & { no: string; durum: string };

// 4881 D3a: bulgudan DÖF'e uzanan yol gerçek Kalite Merkezi, kişiler ve bildirimle.
describe('denetim bulgusu DÖF açar (gerçek PostgreSQL, gerçek bağlar)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let bolumNo = 0;
  const kisiler = new Map<string, { id: number; cerez: string }>();
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const k = (ad: string) => { const x = kisiler.get(ad); if (!x) throw new Error(ad); return x; };
  async function kisiAc(kullaniciAdi: string, islemler: string[], ad = `Deneme ${kullaniciAdi}`): Promise<void> {
    const rol = (await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]))!.id;
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad, kullaniciAdi, parola: PAROLA });
      for (const r of (await rolAta(db, yoneticiId, yeni, rol)).roller) if (r.id !== rol) await rolAl(db, yoneticiId, yeni, r.id);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    kisiler.set(kullaniciAdi, { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' });
  }
  const istek = async <T>(method: 'GET' | 'POST', yol: string, govde?: object, kim = 'denetci'): Promise<T> => {
    const c = await app.inject({ method, url: `/api${yol}`, headers: { cookie: k(kim).cerez, 'istek-kimligi': crypto.randomUUID() }, ...(govde ? { payload: govde } : {}) });
    assert.equal(c.statusCode, 200, `${method} ${yol}: ${c.body}`);
    return c.json<T>();
  };
  const oku = (id: number, kim = 'denetci') => istek<IcDenetimCevabi>('GET', `${YOL}/${String(id)}`, undefined, kim);
  async function listeAc(sorular: string[], maddeler = [{ belge: 'iso9001', madde: '8.4' }]): Promise<number> {
    const L = '/denetim-hazirlik/soru-listeleri';
    const l = await istek<SoruListesiCevabi>('POST', L, { ad: `Örnek ${crypto.randomUUID()}`, departmanNo: null });
    const t = await istek<SoruListesiCevabi>('POST', `${L}/${String(l.id)}/taslak`, { surum: l.surum, sorular: sorular.map((metin) => ({ metin, maddeler })) });
    await istek('POST', `${L}/${String(l.id)}/yayimla`, { surum: t.surum });
    return l.id;
  }
  async function cevapliDenetim(listeId: number, sorumlu: string, ek: object = {}): Promise<IcDenetimCevabi> {
    const p = await istek<IcDenetimCevabi>('POST', YOL, { departmanNo: bolumNo, listeId, denetciId: k('denetci').id, planTarihi: '2030-03-10' });
    const d = await istek<IcDenetimCevabi>('POST', `${YOL}/${String(p.id)}/baslat`, { surum: p.surum });
    for (const s of d.sorular) {
      await istek('POST', `${YOL}/${String(d.id)}/cevapla`, {
        soruId: s.id, sonuc: 'uygun_degil', gorulen: 'Örnek kayıt eksikti', bakilmamaNedeni: null, sorumluId: k(sorumlu).id, takipTarihi: TERMIN, seviye: 'minor', surum: 0, ...ek,
      });
    }
    return d;
  }
  const bitir = (id: number) => istek<IcDenetimCevabi>('POST', `${YOL}/${String(id)}/bitir`);
  const bitmis = async (sorumlu: string, sorular = ['Örnek soru'], ek: object = {}) => bitir((await cevapliDenetim(await listeAc(sorular), sorumlu, ek)).id);
  const dof = (no: string) => vt().tek<{ kimlik: string; govde: DofGovdesi; surum: number }>(
    "SELECT kimlik, govde, surum::int FROM kalite_merkezi_belge WHERE koleksiyon = 'capa' AND govde ->> 'no' = $1", [no]);
  const dofu = async (d: IcDenetimCevabi, i = 0) => (await dof(d.sorular[i]?.cevap?.dof?.no ?? ''))!;
  const yaz = async (kayit: { kimlik: string; govde: DofGovdesi; surum: number }, ek: object, onay = false) => vt().tx(async (db) => {
    const kim = (await kullaniciYukle(db, yoneticiId))!;
    return (onay ? kalite.onayla : kalite.yaz)(db, kim, 'capa', kayit.kimlik, { ...kayit.govde, ...ek }, kayit.surum);
  });
  const HAZIR = { adim: 8, kokNeden: 'Örnek neden', aksiyon: 'Örnek faaliyet', etkinlik: 'Etkin', etkinlikKanit: 'Örnek kanıt' };
  const kapatIstegi = async (no: string, kim = 'mudur', ek: object = {}) => {
    const { kimlik, surum } = (await dof(no))!;
    return app.inject({
      method: 'POST', url: `/api/kalite-merkezi/dof/${kimlik}/kapat`, headers: { cookie: k(kim).cerez, 'istek-kimligi': crypto.randomUUID() }, payload: { surum, not: null, ...ek },
    });
  };
  const kapat = async (kayit: { kimlik: string; govde: DofGovdesi; surum: number }) => {
    await yaz(kayit, HAZIR);
    const c = await kapatIstegi(kayit.govde.no);
    assert.equal(c.statusCode, 200, c.body);
  };
  const bildirimler = (kim: string, kimlik: string) => vt().sorgu<{ tur: string; yol: string | null; metin: string }>(
    `SELECT tur, yol, metin FROM bildirim_kaydi WHERE kisi_id = $1 AND strpos(tekil_anahtar, $2) > 0 AND yapildi IS NULL AND arsivlendi IS NULL ORDER BY id`, [k(kim).id, kimlik]);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('denetim_bulgu_dofu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await kisiAc('denetci', ['denetim-hazirlik.oku', 'denetim-hazirlik.yaz']);
    await kisiAc('kalitegoren', ['denetim-hazirlik.oku', 'kalite-merkezi.oku']);
    await kisiAc('mudur', ['kalite-merkezi.oku', 'kalite-merkezi.onayla', 'kalite-merkezi.denetim-dofu-kapat']);
    await kisiAc('kalite', ['kalite-merkezi.oku', 'kalite-merkezi.yaz', 'kalite-merkezi.onayla']);
    await kisiAc('ustabir', [], 'Örnek Adaş');
    await kisiAc('ustaiki', [], 'Örnek Adaş');
    bolumNo = (await ortam.vt.tek<{ no: number }>("INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('orn-1', 'Örnek Bölüm', $1, $1) RETURNING no", [yoneticiId]))!.no;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('K1, K6, K13, T-f: Kalite izni olmayan denetçi bitirir; DÖF tam metin, doğru kişi ve terminle açılır, bağlantıyı yalnız Kalite izni olan görür', async () => {
    const metin = `Örnek ${'s'.repeat(490)}`;
    const gorulen = `Örnek ${'g'.repeat(1990)}`;
    const b = await bitmis('ustaiki', [metin], { gorulen, seviye: 'major' });
    const d = await dofu(b);
    assert.match(d.govde.no, /^DOF-\d{4}-\d{4}$/);
    const { baslik, sorumlu, sorumluKisi, termin, durum, kaynakAnahtari, kaynakMadde, kaynakSeviye, kaynakAciklama } = d.govde;
    assert.deepEqual({ baslik, sorumlu, sorumluKisi, termin, durum, kaynakAnahtari, kaynakMadde, kaynakSeviye, kaynakAciklama }, {
      baslik: `8.4 ${metin}`, sorumlu: 'Örnek Adaş', sorumluKisi: { id: k('ustaiki').id, ad: 'Örnek Adaş' }, termin: TERMIN, durum: 'Açık',
      kaynakAnahtari: `${b.no}|${String(b.sorular[0]?.id)}`, kaynakMadde: '8.4', kaynakSeviye: 'major', kaynakAciklama: gorulen,
    });
    assert.deepEqual(b.sorular[0]?.cevap?.dof, { durum: 'acik', no: d.govde.no, kimlik: null });
    assert.deepEqual((await oku(b.id, 'kalitegoren')).sorular[0]?.cevap?.dof, { durum: 'acik', no: d.govde.no, kimlik: d.kimlik });
    assert.deepEqual((await acikDofler(vt())).filter((x) => x.kimlik === d.kimlik).map((x) => [x.termin, x.sorumluId]), [[TERMIN, k('ustaiki').id]]);
  });

  test('K10, T-i: 12 bulgu 12 ardışık numara; aynı soru başka denetimde ayrı DÖF', async () => {
    const liste = await listeAc(Array.from({ length: 12 }, (_, i) => `Örnek soru ${String(i + 1)}`));
    const [bir, iki] = [await bitir((await cevapliDenetim(liste, 'ustabir')).id), await bitir((await cevapliDenetim(liste, 'ustabir')).id)];
    const nolar = [bir, iki].flatMap((d) => d.sorular.map((s) => Number(s.cevap?.dof?.no?.slice(-4))));
    assert.deepEqual(nolar, Array.from({ length: 24 }, (_, i) => (nolar[0] ?? NaN) + i));
  });

  test('sorumluya görev: Kalite göreni sayfaya bağlanır, görmeyene yalnız metin; DÖF kapanınca ve sorumlu değişince görev kalkar', async () => {
    const a = await dofu(await bitmis('ustabir'));
    assert.deepEqual((await bildirimler('ustabir', a.kimlik)).map((x) => [x.tur, x.yol]), [['kalite-merkezi.dof-verildi', null]]);
    assert.deepEqual(await bildirimler('ustaiki', a.kimlik), [], 'aynı adlı öteki kişiye gitmez');
    await kapat(a);
    assert.deepEqual(await bildirimler('ustabir', a.kimlik), []);

    const b = await dofu(await bitmis('kalitegoren'));
    assert.deepEqual((await bildirimler('kalitegoren', b.kimlik)).map((x) => x.yol), [`/kalite-merkezi/dof?ac=${b.kimlik}`]);
    await yaz(b, { sorumlu: 'Örnek Başka' });
    assert.deepEqual(await bildirimler('kalitegoren', b.kimlik), []);
    assert.equal((await acikDofler(vt())).find((x) => x.kimlik === b.kimlik)?.sorumluId, null, 'adı elle değişen DÖF eski kişiye bağlı kalmaz');
  });

  test('termin değişince sorumlunun görevi yeni günü söyler; yanlışlıkla başkasına yazılıp geri verilince görev geri gelir', async () => {
    const gorevler = async (kimlik: string) => (await bildirimler('ustabir', kimlik)).filter((b) => b.tur === 'kalite-merkezi.dof-verildi').map((b) => b.metin.split('. ')[0]);
    const ilk = await dofu(await bitmis('ustabir'));
    await yaz(ilk, { termin: '2099-06-30' });
    assert.deepEqual(await gorevler(ilk.kimlik), ['Son gün 30.06.2099']);
    await yaz((await dof(ilk.govde.no))!, { kokNeden: 'Örnek neden' });
    assert.equal((await gorevler(ilk.kimlik)).length, 1, 'başka alan görevi yenilemez');
    await yaz((await dof(ilk.govde.no))!, { sorumlu: 'Başka Kişi' });
    assert.deepEqual(await gorevler(ilk.kimlik), []);
    await yaz((await dof(ilk.govde.no))!, { sorumlu: ilk.govde.sorumlu });
    assert.deepEqual(await gorevler(ilk.kimlik), ['Son gün 30.06.2099']);
  });

  test('termini sorumlunun kendisi değiştirince görevi yeni günüyle kalır', async () => {
    const d = await dofu(await bitmis('kalite'));
    await vt().tx(async (db) => kalite.yaz(db, (await kullaniciYukle(db, k('kalite').id))!, 'capa', d.kimlik, { ...d.govde, termin: '2099-06-30' }, d.surum));
    const gorevler = (await bildirimler('kalite', d.kimlik)).filter((b) => b.tur === 'kalite-merkezi.dof-verildi');
    assert.deepEqual(gorevler.map((b) => b.metin.split('. ')[0]), ['Son gün 30.06.2099']);
  });

  test('K7, K11, K18, T-e, T-h: denetim sayfası DÖF\'ün güncel durumunu, cevap ilk kararı gösterir; eski denetimin cevabı boş kalır', async () => {
    const b = await bitmis('ustabir', ['Örnek kapanan', 'Örnek silinen']);
    const durum = async (i: number) => { const { durum: d, no } = (await oku(b.id)).sorular[i]!.cevap!.dof!; return [d, no]; };
    const sil = (x: { kimlik: string; surum: number }) => vt().tx(async (db) => kalite.sil(db, (await kullaniciYukle(db, yoneticiId))!, 'capa', x.kimlik, x.surum));
    const ilk = await dofu(b);
    await yaz(ilk, { termin: '2099-02-10', sorumlu: 'Örnek Başka' });
    const cevap = (await oku(b.id)).sorular[0]!.cevap!;
    assert.deepEqual([cevap.takipTarihi, cevap.sorumlu?.id], [TERMIN, k('ustabir').id]);
    await kapat(await dofu(b));
    assert.deepEqual(await durum(0), ['kapali', ilk.govde.no]);
    const kapali = (await dof(ilk.govde.no))!;
    for (const is of [() => yaz(kapali, { durum: 'Açık' }), () => yaz(kapali, { durum: 'Açık' }, true), () => sil(kapali)]) {
      await assert.rejects(is(), { kod: 'CAKISMA' }, 'kapanmış DÖF yeniden açılmaz, silinmez');
    }
    const silinen = await dofu(b, 1);
    await sil(silinen);
    assert.deepEqual(await durum(1), ['silinmis', null]);
    assert.deepEqual(await bildirimler('ustabir', silinen.kimlik), []);
    // Aynı kimlikle sonradan açılan kaynaksız kayıt bulgunun DÖF'ü değildir; kapanması bulguyu kapatmaz.
    const { surum } = await vt().tx(async (db) => kalite.yaz(db, (await kullaniciYukle(db, yoneticiId))!, 'capa', silinen.kimlik, { no: 'ORN-DOF-YABANCI', durum: 'Açık' }, null));
    await yaz({ kimlik: silinen.kimlik, govde: { no: 'ORN-DOF-YABANCI' } as DofGovdesi, surum }, { ...HAZIR, durum: 'Kapalı' }, true);
    assert.deepEqual(await durum(1), ['silinmis', null]);
    // DÖF bağından önce bitmiş denetim: bitmiş denetimin cevabı değişmediğinden tetik yalnız bu satır için kapatılır.
    await ortam!.sahip.sorgu('ALTER TABLE denetim_hazirlik_cevap DISABLE TRIGGER USER');
    await ortam!.sahip.sorgu('UPDATE denetim_hazirlik_cevap SET dof_kimlik = NULL WHERE dof_kimlik = $1', [silinen.kimlik]);
    await ortam!.sahip.sorgu('ALTER TABLE denetim_hazirlik_cevap ENABLE TRIGGER USER');
    assert.equal((await oku(b.id)).sorular[1]?.cevap?.dof, null);
  });

  test('K12: sorumlunun hesabı kapanmışsa denetim yine biter, adı DÖF\'te durur', async () => {
    await kisiAc('ayrilan', [], 'Örnek Ayrılan');
    const d = await cevapliDenetim(await listeAc(['Örnek ayrılan sorusu']), 'ayrilan');
    await ortam!.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [k('ayrilan').id]);
    assert.equal((await dofu(await bitir(d.id))).govde.sorumlu, 'Örnek Ayrılan');
  });

  test('K17: aynı kimlikle elle açılmış yabancı kayıt bulgunun DÖF\'ü sayılmaz; denetim bitmez, kayıt değişmez', async () => {
    const d = await cevapliDenetim(await listeAc(['Örnek yabancı kayıt']), 'ustabir');
    const kimlik = `capa-${createHash('sha256').update(`denetim-hazirlik\n${d.no}|${String(d.sorular[0]!.id)}`).digest('hex').slice(0, 40)}`;
    const { surum } = await vt().tx(async (db) => kalite.yaz(db, (await kullaniciYukle(db, yoneticiId))!, 'capa', kimlik, { no: 'ORN-DOF-ELLE', durum: 'Açık' }, null));
    const c = await app.inject({ method: 'POST', url: `/api${YOL}/${String(d.id)}/bitir`, headers: { cookie: k('denetci').cerez, 'istek-kimligi': crypto.randomUUID() } });
    assert.equal(c.statusCode, 409, c.body);
    assert.equal((await oku(d.id)).durum, 'suruyor');
    assert.equal((await dof('ORN-DOF-ELLE'))?.surum, surum);
  });

  test('K14, K16, T-k: Kalite denetim DÖF\'ünü kapatamaz, kaynağını değiştiremez; yetkili de eksik varken kapatamaz ve eksiği adıyla görür', async () => {
    const { govde: { no } } = await dofu(await bitmis('ustabir'));
    const kayit = async () => (await dof(no))!;
    const genel = async (uc: 'yaz' | 'onayla', ek: object) => {
      const x = await kayit();
      return app.inject({
        method: 'POST', url: `/api/kalite-merkezi/kayitlar/capa/${x.kimlik}/${uc}`, headers: { cookie: k('kalite').cerez, 'istek-kimligi': crypto.randomUUID() },
        payload: { govde: { ...x.govde, ...HAZIR, ...ek }, surum: x.surum },
      });
    };
    const once = await kayit();
    const c = await genel('onayla', { durum: 'Kapalı' });
    assert.equal(c.statusCode, 403);
    assert.match(c.body, /Genel Müdür ya da yardımcısı kapatır/);
    assert.equal((await kapatIstegi(no, 'kalite')).statusCode, 403);
    for (const ek of [{ kaynak: undefined }, { kaynak: 'elle' }, { kaynakAnahtari: 'x|1' }, { kaynakSeviye: 'major' }, { sorumluKisi: { id: 1, ad: 'Örnek Adaş' } }]) {
      assert.equal((await genel('yaz', ek)).statusCode, 409, JSON.stringify(ek));
      assert.equal((await genel('onayla', { ...ek, durum: 'Kapalı' })).statusCode, 409, JSON.stringify(ek));
    }
    assert.deepEqual(await kayit(), once);
    for (const [alan, deger, ad] of [
      ['adim', 7, '8 adımın tamamı'], ['kokNeden', ' ', 'kök neden'], ['aksiyon', '', 'yapılan faaliyet'], ['etkinlik', 'Doğrulanmadı', 'etkinlik doğrulaması "Etkin"'],
      ['etkinlikKanit', '', 'doğrulama kanıtı (yazı ya da ek)'],
    ] as const) {
      await yaz(await kayit(), { ...HAZIR, [alan]: deger });
      const y = await kapatIstegi(no);
      assert.equal(y.statusCode, 409);
      assert.equal(y.json<{ mesaj: string }>().mesaj, `Kapatmadan önce tamamlanacak: ${ad}.`);
    }
  });

  test('T-l: kapatan yalnız gördüğü sürümü kapatır; iki kapatma aynı anda gelirse biri kapatır, kapatan ve notu kayda geçer', async () => {
    const { govde: { no } } = await dofu(await bitmis('ustabir'));
    const kayit = async () => (await dof(no))!;
    await yaz(await kayit(), HAZIR);
    const gorulen = await kayit();
    await yaz(gorulen, { aksiyon: 'Örnek değişen faaliyet' });
    assert.equal((await kapatIstegi(no, 'mudur', { surum: gorulen.surum })).statusCode, 409);
    assert.equal((await kayit()).govde.durum, 'Açık');
    const kodlar = (await Promise.all([kapatIstegi(no, 'mudur', { not: 'Örnek not' }), kapatIstegi(no, 'mudur', { not: 'Örnek not' })])).map((c) => c.statusCode).sort();
    assert.deepEqual(kodlar, [200, 409]);
    const { durum, kapatan, kapanisNotu, kapanis, aksiyon } = (await kayit()).govde;
    assert.deepEqual([durum, kapatan, kapanisNotu, aksiyon], ['Kapalı', 'Deneme mudur', 'Örnek not', 'Örnek değişen faaliyet']);
    assert.match(String(kapanis), /^\d{4}-\d{2}-\d{2}$/);
  });

  test('kapanış notu yalnız kapatanındır: not girilmezse önceden yazılmış not kalmaz', async () => {
    const { govde: { no } } = await dofu(await bitmis('ustabir'));
    await yaz((await dof(no))!, { ...HAZIR, kapanisNotu: 'Örnek önceden yazılmış not' });
    assert.equal((await kapatIstegi(no)).statusCode, 200);
    assert.equal((await dof(no))!.govde.kapanisNotu ?? null, null);
  });

  test('kapanmış denetim DÖF\'ünün eki silinmez, başka kayda taşınmaz, dosyası kaldırılmaz; açıkken serbesttir', async () => {
    const { govde: { no }, kimlik } = await dofu(await bitmis('ustabir'));
    const belge = { ad: 'ornek.pdf', assetId: 'dosya-orn-kanit', bagli: { col: 'capa', id: kimlik } };
    const kisi = async (is: (kim: NonNullable<Awaited<ReturnType<typeof kullaniciYukle>>>, db: Parameters<typeof kullaniciYukle>[0]) => Promise<unknown>) => vt().tx(async (db) => is((await kullaniciYukle(db, yoneticiId))!, db));
    let surum: number | null = null;
    const ekYaz = (ek: object) => kisi(async (kim, db) => { surum = (await kalite.yaz(db, kim, 'belge', 'belge-kanit', { ...belge, ...ek }, surum)).surum; });
    await ekYaz({});
    await ekYaz({ tur: 'Örnek tür' });
    await assert.rejects(kisi((_, db) => kalite.dosyaSil(db, belge.assetId, () => undefined)), { kod: 'BULUNAMADI' }, 'açık DÖF\'te ek denetimi durdurmaz');
    await yaz((await dof(no))!, { ...HAZIR, etkinlikKanit: '' });
    assert.equal((await kapatIstegi(no)).statusCode, 200);
    for (const [ad, is] of [
      ['taşıma', () => ekYaz({ bagli: { col: 'capa', id: 'capa-baska' } })],
      ['silme', () => kisi((kim, db) => kalite.sil(db, kim, 'belge', 'belge-kanit', surum))],
      ['dosya', () => kisi((_, db) => kalite.dosyaSil(db, belge.assetId, () => undefined))],
      ['dosya değiştirme', () => kisi((kim, db) => kalite.dosyaBagi(db, kim, belge.assetId, 'a'.repeat(64), 'ornek.pdf', () => undefined))],
    ] as const) await assert.rejects(is(), { kod: 'CAKISMA', message: /Kapanmış denetim DÖF'ünün eki/ }, ad);
  });

  test('kapanış görevi: her şey tamamlanınca kapatabilene bir kez gider, eksik doğunca kalkar, ek kanıt sayılır', async () => {
    const { govde: { no }, kimlik } = await dofu(await bitmis('ustabir'));
    const kayit = async () => (await dof(no))!;
    const gorevi = async () => (await bildirimler('mudur', kimlik)).map((x) => x.tur);
    await yaz(await kayit(), { ...HAZIR, etkinlikKanit: '' });
    assert.deepEqual(await gorevi(), []);
    const ek = async (is: 'yaz' | 'sil') => vt().tx(async (db) => {
      const kim = (await kullaniciYukle(db, yoneticiId))!;
      if (is === 'yaz') return kalite.yaz(db, kim, 'belge', 'belge-ek1', { ad: 'ornek.pdf', bagli: { col: 'capa', id: kimlik } }, null);
      return kalite.sil(db, kim, 'belge', 'belge-ek1', (await db.tek<{ surum: number }>("SELECT surum::int FROM kalite_merkezi_belge WHERE kimlik = 'belge-ek1'"))!.surum);
    });
    await ek('yaz');
    assert.deepEqual(await gorevi(), ['kalite-merkezi.dof-kapanis-bekliyor']);
    assert.deepEqual(await bildirimler('kalite', kimlik), []);
    await ek('sil');
    assert.deepEqual(await gorevi(), []);
    await yaz(await kayit(), HAZIR);
    await yaz(await kayit(), { etkinlikKanit: 'Örnek başka kanıt' });
    assert.equal((await gorevi()).length, 1);
    assert.equal((await kapatIstegi(no)).statusCode, 200);
    assert.deepEqual(await gorevi(), []);
  });

  test('denetimden gelmeyen DÖF bugünkü gibi kapanır; yeni uç onu kapatmaz', async () => {
    const ac = async (kimlik: string, no: string) => vt().tx(async (db) => kalite.yaz(db, (await kullaniciYukle(db, yoneticiId))!, 'capa', kimlik, { no, ...HAZIR, etkinlikKanit: '', durum: 'Açık' }, null));
    await ac('capa-orn-a', 'ORN-DOF-A');
    assert.equal((await kapatIstegi('ORN-DOF-A')).statusCode, 409);
    await yaz((await dof('ORN-DOF-A'))!, { durum: 'Kapalı' }, true);
    assert.equal((await dof('ORN-DOF-A'))?.govde.durum, 'Kapalı');
  });
});
