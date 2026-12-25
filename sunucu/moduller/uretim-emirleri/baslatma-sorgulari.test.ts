import assert from 'node:assert/strict';
import { after, afterEach, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kayitNoktasi } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { baslatmaDenetimi, baslatmaDenetle } from './baslatma-denetimi.ts';
import type { BaslatmaDenetcisi, BaslatmaOlayi } from './baslatma-denetimi.ts';
import { emirBaslat, uretimEmriAc } from './disari.ts';
import * as s from './sorgular.ts';
import { denetimKapsaminda, emirBirKez } from './sorgular/ortak/denetim-bellegi.ts';

// 4983: başlatma denetimi süresince başlatılan emrin tanımı bir kez okunur. Karar ve yazılan satır değişmez; bellek denetimle biter ve
// yalnız kilidi tutulan emri tutar. Veriler uydurmadır.
class GeriAl extends Error {}
interface Kosan { sql: string; deger: string }

describe('başlatma denetiminin okumaları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let k: Kullanici;
  let [projeId, tipId, istasyonId, sira] = [0, 0, 0, 0];
  const birakilacak: (() => void)[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const denetci = (d: BaslatmaDenetcisi): void => { birakilacak.push(baslatmaDenetle(d)); };

  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'BSQ-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [`bsq-${String(sira)}`, tur, sira, JSON.stringify({ id: `bsq-${String(sira)}`, com: { ad: `ORN kart ${String(sira)}`, birim: 'adet' } }), k.id]);
  }
  interface Kurulan { emir: number; adim: number; ikinciAdim: number; makine: number; olay: BaslatmaOlayi }
  async function emirKur(): Promise<Kurulan> {
    const [no, hammadde] = [await kart('mamul'), await kart('hammadde')];
    const revizyon = await ekle(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [no, k.id]);
    const makine = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`BSQ-${String(sira)}`, 'ORN tezgah', istasyonId]);
    const acik = await o().vt.tx((db) => uretimEmriAc(db, k, {
      malzemeNo: no, adet: 12, teslim: null, kaynakRotaRevizyonId: revizyon, projeId,
      isEmirleri: [10, 20].map((op, i) => ({
        sira: i + 1, opNo: op, ad: `Adım ${String(op)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [{ ad: 'ORN madde', aciklama: null }],
        bilesenler: i === 0 ? [{ malzemeNo: hammadde, miktar: '1' }] : [],
      })),
    }));
    const [adim, ikinciAdim] = [acik.isEmriIdleri[0]!, acik.isEmriIdleri[1]!];
    return { emir: acik.uretimEmriId, adim, ikinciAdim, makine, olay: { uretimEmriId: acik.uretimEmriId, isEmriId: adim, istasyonId, kisiId: k.id } };
  }

  // İşlem nesnesi bellek anahtarıdır; sarmalanmaz, sorguları yerinde sayılır.
  function say(db: Db): Kosan[] {
    const kosan: Kosan[] = [];
    const hedef = db as { sorgu: Db['sorgu']; tek: Db['tek'] };
    const [sorgu, tek] = [hedef.sorgu, hedef.tek];
    hedef.sorgu = (sql, deger) => { kosan.push({ sql, deger: JSON.stringify(deger ?? []) }); return sorgu.call(db, sql, deger) as never; };
    hedef.tek = (sql, deger) => { kosan.push({ sql, deger: JSON.stringify(deger ?? []) }); return tek.call(db, sql, deger) as never; };
    return kosan;
  }
  const baslat = (db: Db, e: Kurulan) => emirBaslat(db, k, e.emir, [e.makine], undefined, e.adim);
  const geriAlinan = (is: (db: Db) => Promise<void>): Promise<void> =>
    assert.rejects(o().vt.tx(async (db) => { await is(db); throw new GeriAl(); }), GeriAl);
  const adDegistir = (db: Db, id: number, ad: string) => db.sorgu('UPDATE uretim_emirleri_is_emri SET ad = $2 WHERE id = $1', [id, ad]);
  const adlari = async (db: Db, emir: number): Promise<string[]> => (await s.isEmirleriGetir(db, [emir])).map((x) => x.ad);

  // Kapsamın saklayabildiği okumalar; yeni bir okuma belleğe alınırsa buraya da eklenir.
  const okumalar = (e: Kurulan): Record<string, (db: Db) => Promise<unknown>> => ({
    isEmirleriGetir: (db) => s.isEmirleriGetir(db, [e.emir]),
    isEmirleriBul: (db) => s.isEmirleriBul(db, [e.adim]),
    bilesenleriGetir: (db) => s.bilesenleriGetir(db, [e.adim]),
    dugumleriGetir: (db) => s.dugumleriGetir(db, [e.emir]),
    ustEmirlerBul: (db) => s.ustEmirlerBul(db, [e.emir]),
    adimGirdileriGetir: (db) => s.adimGirdileriGetir(db, e.adim),
    adimGirdileriTopluGetir: (db) => s.adimGirdileriTopluGetir(db, [e.adim]),
    tasinanGirdiGetir: (db) => s.tasinanGirdiGetir(db, e.emir),
    tasinanGirdileriGetir: (db) => s.tasinanGirdileriGetir(db, [e.emir]),
    muafiyetler: (db) => s.muafiyetler(db, e.emir),
    isEmriPlanBilgileriGetir: (db) => s.isEmriPlanBilgileriGetir(db, [e.adim]),
    hazirlikMaddeSatirlari: (db) => s.hazirlikMaddeSatirlari(db),
    etkinSurumler: (db) => s.etkinSurumler(db),
    ozelFarklar: (db) => s.ozelFarklar(db, [e.emir]),
    hazirlikOnayDefteri: (db) => s.hazirlikOnayDefteri(db, [e.adim]),
  });

  before(async () => {
    ortam = await testVeritabaniKur('ue_baslatma_sorgulari');
    const { sahip, vt } = ortam;
    k = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }))))!;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('BSQ-', 0)");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.BSQ', 'ORN proje', $1) RETURNING id", [k.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('BSQ', 'ORN tip', 'TAL') RETURNING id");
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('BSQM', 'ORN merkez') RETURNING id");
    istasyonId = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('BSQ1', 'ORN BSQ1', $1, true) RETURNING id", [merkez]);
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [k.id, istasyonId]);
  });
  afterEach(() => { for (const b of birakilacak.splice(0)) b(); });
  after(async () => { await ortam?.kaldir(); });

  test('kapsamda her tanım okuması bir kez sorguya gider, boş cevap da saklanır; denetim dışında her çağrı sorgudur', async () => {
    const e = await emirKur();
    let bakti = false;
    const denetimsiz = new Map<string, unknown>();
    denetci(async (db) => {
      for (const [ad, oku] of Object.entries(okumalar(e))) {
        const ilk = await oku(db);
        assert.deepEqual(ilk, denetimsiz.get(ad), `${ad} denetimde başka okumanın cevabını aldı`);
        const l = say(db);
        assert.deepEqual(await oku(db), ilk, ad);
        assert.equal(l.length, 0, `${ad} ikinci kez sorguya gitti`);
      }
      assert.deepEqual(await s.muafiyetler(db, e.emir), [], 'boş cevap sınandı');
      bakti = true;
      return null;
    });
    await geriAlinan(async (db) => {
      for (const [ad, oku] of Object.entries(okumalar(e))) denetimsiz.set(ad, await oku(db));
      await baslatmaDenetimi(db, e.olay);
      assert.ok(bakti);
      for (const [ad, oku] of Object.entries(okumalar(e))) {
        const l = say(db);
        await oku(db); await oku(db);
        assert.equal(l.length, 2, `${ad} denetim dışında saklandı`);
      }
    });
  });

  test('yalnız başlatılan emir ve adım saklanır; başka emir, öteki adım, çoklu soru, kilitli okuma ve kalite sorusu her seferinde sorulur', async () => {
    const [e, baska] = [await emirKur(), await emirKur()];
    let bakti = false;
    denetci(async (db) => {
      const sorulan: Record<string, () => Promise<unknown>> = {
        'başka emir': () => s.isEmirleriGetir(db, [baska.emir]),
        'iki emir': () => s.isEmirleriGetir(db, [e.emir, baska.emir]),
        'ters sıra': () => s.isEmirleriGetir(db, [baska.emir, e.emir]),
        'öteki adım': () => s.isEmirleriBul(db, [e.ikinciAdim]),
        'iki adım': () => s.isEmirleriBul(db, [e.adim, e.ikinciAdim]),
        'stok zinciri (üst emir ve hatalı kaydı)': () => s.zincirAdimlariGetir(db, [e.emir]),
        'zincirin düğümleri (üst emir)': () => s.zincirDugumleriGetir(db, [e.emir]),
        'kilitli emir': () => s.ustEmirBul(db, e.emir, true),
        'kalite adımı': () => s.acikKaliteAdimiMi(db, e.adim),
      };
      await s.isEmirleriGetir(db, [e.emir]); await s.isEmirleriBul(db, [e.adim]); await s.ustEmirlerBul(db, [e.emir]);
      for (const [ad, sor] of Object.entries(sorulan)) {
        const l = say(db);
        await sor(); await sor();
        assert.equal(l.length, 2, ad);
      }
      assert.deepEqual((await s.isEmirleriGetir(db, [baska.emir])).map((x) => x.uretimEmriId), [baska.emir, baska.emir]);
      assert.deepEqual((await s.isEmirleriBul(db, [e.ikinciAdim])).map((x) => x.id), [e.ikinciAdim]);
      bakti = true;
      return null;
    });
    await geriAlinan(async (db) => { await baslatmaDenetimi(db, e.olay); });
    assert.ok(bakti);
  });

  test('aynı anda sorulan soru tek sorgudur; her soran kendi kopyasını alır, iç alanı değiştirmek ötekini etkilemez', async () => {
    const e = await emirKur();
    await geriAlinan((db) => denetimKapsaminda(db, e.olay, async () => {
      const l = say(db);
      const [x, y] = await Promise.all([s.isEmirleriGetir(db, [e.emir]), s.isEmirleriGetir(db, [e.emir])]);
      assert.equal(l.length, 1);
      x.pop();
      (x[0] as { ad: string }).ad = 'ORN bozuk';
      assert.deepEqual(y.map((i) => i.ad), ['Adım 10', 'Adım 20']);
      assert.deepEqual(await s.isEmirleriGetir(db, [e.emir]), y, 'bellekteki satır bozulmaz');
      const an = new Date(0);
      const ic = () => emirBirKez(db, 'orn-ic', [e.emir], () => Promise.resolve([{ onculler: [{ opNo: 10 }], an }]));
      const [p, r] = [await ic(), await ic()];
      p[0]!.onculler.push({ opNo: 99 });
      assert.deepEqual(r, [{ onculler: [{ opNo: 10 }], an }]);
      assert.deepEqual(await ic(), r);
    }));
  });

  test('denetim uyarıyla, engelle ya da hatayla bitince aynı işlemdeki sonraki soru ve sonraki denetim günceli okur', async () => {
    const e = await emirKur();
    let sonuc: 'gec' | 'engel' | 'hata' = 'gec';
    const gorulen: string[] = [];
    denetci(async (db) => {
      gorulen.push((await adlari(db, e.emir))[0]!);
      if (sonuc === 'hata') throw cakisma('ORN ret');
      return sonuc === 'engel' ? { engel: 'ORN engel' } : null;
    });
    await geriAlinan(async (db) => {
      await baslatmaDenetimi(db, e.olay);
      await adDegistir(db, e.adim, 'ORN iki');
      assert.equal((await adlari(db, e.emir))[0], 'ORN iki');
      sonuc = 'engel';
      assert.equal((await baslatmaDenetimi(db, e.olay)).engel, 'ORN engel');
      await adDegistir(db, e.adim, 'ORN üç');
      sonuc = 'hata';
      const r = await kayitNoktasi(db, () => baslatmaDenetimi(db, e.olay));
      assert.equal(r.tamam, false);
      await adDegistir(db, e.adim, 'ORN dört');
      sonuc = 'gec';
      await baslatmaDenetimi(db, e.olay);
      assert.equal((await adlari(db, e.emir))[0], 'ORN dört');
    });
    assert.deepEqual(gorulen, ['Adım 10', 'ORN iki', 'ORN üç', 'ORN dört']);
  });

  test('denetim içinden açılan ikinci denetim belleği ne siler ne açık bırakır; başka emrin denetimi kilitli emri değiştirmez', async () => {
    const [e, baska] = [await emirKur(), await emirKur()];
    let derinlik = 0;
    denetci(async (db) => {
      if (derinlik > 0) return null;
      derinlik += 1;
      await s.isEmirleriGetir(db, [e.emir]);
      await baslatmaDenetimi(db, e.olay);
      const l = say(db);
      await s.isEmirleriGetir(db, [e.emir]);
      assert.equal(l.length, 0, 'iç denetim dıştakinin belleğini sildi');
      await baslatmaDenetimi(db, baska.olay);
      const m = say(db);
      assert.deepEqual((await s.isEmirleriGetir(db, [e.emir])).map((x) => x.uretimEmriId), [e.emir, e.emir]);
      assert.equal(m.length, 0, 'başka emrin denetimi dıştakinin emrini değiştirdi');
      return null;
    });
    await geriAlinan(async (db) => {
      await baslatmaDenetimi(db, e.olay);
      assert.equal(derinlik, 1);
      const l = say(db);
      await s.isEmirleriGetir(db, [e.emir]);
      assert.equal(l.length, 1, 'kapsam açık kaldı');
    });
  });

  test('hata veren soru saklanmaz: kayıt noktası geri alınınca aynı kapsamda yeniden okunur', async () => {
    const e = await emirKur();
    await geriAlinan((db) => denetimKapsaminda(db, e.olay, async () => {
      const hedef = db as { sorgu: Db['sorgu'] };
      const asil = hedef.sorgu;
      hedef.sorgu = () => Promise.reject(cakisma('ORN okuma hatası'));
      const denemeler = await Promise.allSettled([s.isEmirleriGetir(db, [e.emir]), s.isEmirleriGetir(db, [e.emir])]);
      hedef.sorgu = asil;
      assert.deepEqual(denemeler.map((d) => d.status), ['rejected', 'rejected']);
      assert.equal((await s.isEmirleriGetir(db, [e.emir])).length, 2);
    }));
  });

  test('iki işlem birbirinin belleğini görmez; aynı işlemdeki ikinci başlatma ilkinin yazdığını görür', async () => {
    const e = await emirKur();
    await geriAlinan(async (a) => {
      await adDegistir(a, e.adim, 'ORN a');
      await denetimKapsaminda(a, e.olay, async () => {
        assert.equal((await adlari(a, e.emir))[0], 'ORN a');
        await o().vt.tx((b) => denetimKapsaminda(b, e.olay, async () => { assert.equal((await adlari(b, e.emir))[0], 'Adım 10'); }));
      });
    });
    const durumlar: string[] = [];
    denetci(async (db) => { durumlar.push((await s.isEmirleriGetir(db, [e.emir])).map((x) => x.durum).join()); return null; });
    await geriAlinan(async (db) => {
      await baslat(db, e);
      await emirBaslat(db, k, e.emir, [await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`BSQ-I${String(e.emir)}`, 'ORN tezgah', istasyonId])], undefined, e.ikinciAdim);
    });
    assert.deepEqual(durumlar, ['bekliyor,bekliyor', 'calisiyor,bekliyor']);
  });

  test('denetim kilitte beklerken başkasının yazdığı: başka emrin adımı ve kalite kaydı güncel okunur; hazırlık işareti sonucu değiştirmez', async () => {
    const [e, ust] = [await emirKur(), await emirKur()];
    const neden = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('BSQ-HN', 'ORN neden', 993) RETURNING id");
    const sayac = "SELECT kod FROM is_merkezi WHERE kod = 'BSQM' FOR UPDATE";
    const once: unknown[] = [];
    const sonra: unknown[] = [];
    denetci(async (db) => {
      const oku = async (): Promise<unknown[]> => [
        (await s.isEmirleriGetir(db, [ust.emir]))[0]!.ad, await s.acikKaliteAdimiMi(db, ust.adim), (await s.hazirlikOnayDefteri(db, [e.adim])).length,
      ];
      once.push(...await oku());
      await db.sorgu(sayac);
      sonra.push(...await oku());
      return null;
    });
    let birak = (): void => undefined;
    let tutuldu = (): void => undefined;
    const tutuluyor = new Promise<void>((t) => { tutuldu = t; });
    const devam = new Promise<void>((t) => { birak = t; });
    let tutan = 0;
    const oteki = o().vt.tx(async (db) => {
      tutan = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      await db.sorgu(sayac);
      tutuldu();
      await devam;
      await adDegistir(db, ust.adim, 'ORN güncel');
      await db.sorgu(
        `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id)
         VALUES ($1, $2, $1, $2, $3, 1, $4)`, [ust.emir, ust.adim, neden, k.id]);
      await s.hazirlikOnayiEkle(db, { isEmriId: e.adim, madde: 'takim-hazirla', olay: 'eksik', sistemHali: 'gerekmez', gerekce: 'ORN', onaylananSurum: null, kisiId: k.id });
    });
    await tutuluyor;
    const baslatma = o().vt.tx((db) => baslat(db, e));
    const bekleyen = async (): Promise<boolean> => (await o().sahip.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [tutan]))!.n > 0;
    for (let i = 0; i < 500 && !(await bekleyen()); i++) await new Promise((t) => { setTimeout(t, 10); });
    assert.ok(await bekleyen(), 'başlatma kilitte bekliyor');
    birak();
    await oteki;
    await baslatma;
    assert.deepEqual(once, ['Adım 10', false, 0]);
    assert.deepEqual(sonra, ['ORN güncel', true, 0]);
    assert.equal((await o().vt.tx((db) => s.isEmirleriGetir(db, [e.emir])))[0]!.durum, 'calisiyor');
  });

  test('denetimin yazdığı hiçbir tablo saklanan okumalarda geçmez', async () => {
    const e = await emirKur();
    const okunan = new Set<string>();
    const yazilan = new Set<string>();
    await geriAlinan(async (db) => {
      const l = say(db);
      for (const oku of Object.values(okumalar(e))) await oku(db);
      for (const q of l) for (const m of q.sql.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]+)/gu)) okunan.add(m[1]!);
    });
    const kart = { refakatPartisiId: null, gerekce: null };
    for (const olay of [e.olay, { ...e.olay, kart }, { ...e.olay, isEmriId: e.ikinciAdim }, { ...e.olay, isEmriId: e.ikinciAdim, kart }]) {
      await geriAlinan(async (db) => {
        if (olay.isEmriId !== e.adim) await baslat(db, e);
        const l = say(db);
        await baslatmaDenetimi(db, olay);
        for (const q of l) for (const m of q.sql.matchAll(/\b(?:INSERT INTO|UPDATE|DELETE FROM)\s+([a-z_]+)/gu)) yazilan.add(m[1]!);
      });
    }
    assert.ok(okunan.has('uretim_emirleri_is_emri') && okunan.size > 8, [...okunan].join());
    // Malzemesi eksik başlatma istek açar, teslimsiz ikinci adım kural geçişi yazar; ikisi de koşmazsa kesişim boş yere boş çıkar.
    assert.ok(yazilan.has('stok_malzeme_istegi') && yazilan.has('emir_adimi_kural_gecisi'), [...yazilan].join());
    assert.deepEqual([...yazilan].filter((t) => okunan.has(t)), []);
  });

  test('olağan başlatmada tanım okuması denetim boyunca yinelenmez', async () => {
    const e = await emirKur();
    const metinler = new Set<string>();
    let zincir = '';
    await geriAlinan(async (db) => {
      const l = say(db);
      for (const oku of Object.values(okumalar(e))) await oku(db);
      for (const q of l) metinler.add(`${q.sql} ${q.deger}`);
      const z = say(db);
      await s.zincirAdimlariGetir(db, [e.emir]);
      zincir = `${z[0]!.sql} ${z[0]!.deger}`;
    });
    await geriAlinan(async (db) => {
      const l = say(db);
      await baslatmaDenetimi(db, e.olay);
      const sayi = new Map<string, number>();
      for (const q of l) { const a = `${q.sql} ${q.deger}`; sayi.set(a, (sayi.get(a) ?? 0) + 1); }
      // Stok zinciri üst emri ve hatalı kaydını da okur; ikisi de kilitsizdir, bu yüzden bilerek saklanmaz. Sayısı ayrıca sınırlıdır.
      const zincirSayisi = sayi.get(zincir) ?? 0;
      assert.ok(zincirSayisi >= 1 && zincirSayisi <= 3, `stok zinciri ${String(zincirSayisi)} kez okundu`);
      const yinelenen = [...sayi].filter(([a, n]) => n > 1 && a !== zincir);
      assert.deepEqual(yinelenen.filter(([a]) => metinler.has(a)), []);
      const fazla = yinelenen.reduce((t, [, n]) => t + n - 1, 0);
      assert.ok(fazla <= 12, `${String(fazla)} yinelenen sorgu: ${yinelenen.map(([a, n]) => `${String(n)}x ${a.replaceAll(/\s+/gu, ' ').slice(0, 120)}`).join(' ; ')}`);
    });
  });
});
