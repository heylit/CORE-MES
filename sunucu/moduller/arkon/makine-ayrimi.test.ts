import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { makineAyrimlariCevabi } from '#paylasilan/sozlesme/arkon.ts';
import type { MakineAyrimlariCevabi } from '#paylasilan/sozlesme/arkon.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { belgeYaz } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

interface Cevap<T = unknown> { durum: number; govde: T }

// 393 d sonrası terminal makine seçicisi: seçicinin gösterdiği ayrım, başlatmanın reddettiğiyle aynı kuraldan gelir.
describe('arkon makine ayrımları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  let yonetici = '';
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sahip = (): TestVeritabani['sahip'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam.sahip;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  async function istek<T = unknown>(cerez: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const cevap = await app.inject({
      method: yontem, url: `/api${yol}`, headers: cerez ? { cookie: cerez } : {}, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: cevap.statusCode, govde: (cevap.body ? cevap.json() : undefined) as T };
  }

  async function kisiKur(kullaniciAdi: string, islemler: string[]): Promise<{ cerez: string; id: number }> {
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const gecici = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]);
    if (!yoneticiRolu || !gecici) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, gecici.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return yeni;
    });
    return { cerez: await girisCerezi(kullaniciAdi), id };
  }

  async function istasyonKur(makineSayisi: number): Promise<{ merkezId: number; istasyonId: number; makineler: { id: number; kod: string }[] }> {
    const merkez = await istek<{ id: number }>(yonetici, 'POST', '/is-merkezleri', { kod: `MA${(sayac += 1)}`, ad: 'Ayrım merkezi' });
    const ist = await istek<{ id: number }>(yonetici, 'POST', '/istasyonlar', { kod: `MI${(sayac += 1)}`, ad: 'Ayrım istasyonu', isMerkeziId: merkez.govde.id, tip: 'talasli' });
    assert.equal(ist.durum, 200, JSON.stringify(ist.govde));
    const makineler: { id: number; kod: string }[] = [];
    for (let i = 0; i < makineSayisi; i += 1) {
      const kod = `MK${(sayac += 1)}`;
      makineler.push({ id: (await sahip().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'Tezgah', ist.govde.id]))!.id, kod });
    }
    await sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [yoneticiId, ist.govde.id]);
    return { merkezId: merkez.govde.id, istasyonId: ist.govde.id, makineler };
  }

  // Rotalı emir; her adım verilen makinede ve canlı planda şimdiden `bas`-`bit` dakika sonrasına yerleşmiş.
  async function emirKur(adimlar: { makineId: number; bas: number; bit: number }[]): Promise<{ emirId: number; emirNo: string }> {
    sayac += 1;
    const tip = (await sahip().tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [`MT${sayac}`, 'Deneme tipi', 'TAL']))!.id;
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('MAY-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'MAY-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`may-${sayac}`, sayac, JSON.stringify({ id: `may-${sayac}`, com: { ad: `Ayrım ${sayac}` } }), yoneticiId],
    ))!.no;
    await sahip().sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2)", [kart, yoneticiId]);
    const revizyon = (await sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const { uretimEmriId } = await vt().tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId: denemeProjeId, malzemeNo: kart, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon,
      isEmirleri: adimlar.map((a, n) => ({
        sira: n + 1, opNo: (n + 1) * 10, ad: `Adım ${n + 1}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: a.makineId }, ayarSuresiDk: '0', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }));
    const isEmirleri = await sahip().sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [uretimEmriId]);
    for (const [n, a] of adimlar.entries()) {
      await sahip().sorgu(
        `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id)
         VALUES ($1, $2, NULL, now() + make_interval(mins => $3), now() + make_interval(mins => $4), $5)`,
        [isEmirleri[n]!.id, a.makineId, a.bas, a.bit, yoneticiId],
      );
    }
    const emirNo = (await sahip().tek<{ emir_no: string }>('SELECT emir_no FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.emir_no;
    return { emirId: uretimEmriId, emirNo };
  }

  const ayrimlar = (cerez: string | null, emirId: number, paket?: string): Promise<Cevap<MakineAyrimlariCevabi>> =>
    istek<MakineAyrimlariCevabi>(cerez, 'GET', `/arkon/makine-ayrimlari?emirId=${emirId}${paket === undefined ? '' : `&paket=${paket}`}`);
  const durumYaz = (makineId: number, durum: 'calisir' | 'ariza' | 'bakim', aciklama: string | null) => sahip().sorgu(
    `INSERT INTO istasyonlar_makine_durumu (makine_id, durum, aciklama, degistiren_kisi_id) VALUES ($1, $2, $3, $4)
     ON CONFLICT (makine_id) DO UPDATE SET durum = $2, aciklama = $3`, [makineId, durum, aciklama, yoneticiId]);
  const terminalKisisi = (...ek: string[]) => kisiKur(`mabz${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali', ...ek]);
  const yetkinYap = (kisiId: number, istasyonId: number) => sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [kisiId, istasyonId]);
  const paketler = async (emirId: number): Promise<string[]> =>
    (await sahip().sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emirId])).map((r) => `tmi-ie-${r.id}`);
  const baslat = (emirId: number, makineIdleri: number[]): Promise<number> => vt().tx(async (db) => {
    try {
      await emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, emirId, makineIdleri);
      return 200;
    } catch (hata) {
      if ((hata as { kod?: string }).kod === 'CAKISMA') return 409;
      throw hata;
    }
  });

  before(async () => {
    ortam = await testVeritabaniKur('arkonayrim');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4213-2: B3/B4/B5 varsayılanı Direkt geç; bu dosya Durdur davranışını sınar.
    await ortam.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT a, to_jsonb('durdur'::text), $1
       FROM unnest(ARRAY['uretim-emirleri.terminal-makine-ayrimi', 'uretim-emirleri.terminal-atama-disi']) a`, [yoneticiId]);
    // 4273 (G1): CNC'nin etkisi hazırlık maddesi tablosundadır.
    await ortam.sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET etki = 'durdur' WHERE kod = 'cnc'");
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ARKON.MA', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    yonetici = await girisCerezi('yonetici');
  });

  after(async () => {
    await ortam?.kaldir();
  });

  test('planın makinesi döner; başka emre 4 saat içinde ayrılmış makine ayrımıyla gelir ve başlatma onu reddeder, boş makine geçer', async () => {
    const o = await istasyonKur(4);
    const [plan, ayrilmis, bos, ayniEmir] = o.makineler;
    const benim = await emirKur([{ makineId: plan!.id, bas: 300, bit: 360 }, { makineId: ayniEmir!.id, bas: 30, bit: 90 }]);
    const baska = await emirKur([{ makineId: ayrilmis!.id, bas: 60, bit: 120 }]);
    const operator = await kisiKur(`maop${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);

    const r = await ayrimlar(operator.cerez, benim.emirId);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(makineAyrimlariCevabi.safeParse(r.govde).success, true);
    assert.equal(r.govde.planMakinesi, plan!.kod);
    assert.deepEqual(r.govde.ayrimlar.map((a) => [a.mc, a.emirNo, a.opNo]), [[ayrilmis!.kod, baska.emirNo, 10]], 'aynı emrin adımı ve boş makine ayrım değildir');
    assert.ok(Date.parse(r.govde.ayrimlar[0]!.baslangic) > Date.now(), 'ayrımın başlangıcı canlı plandandır');

    assert.equal(await baslat(benim.emirId, [ayrilmis!.id]), 409, 'seçicinin kilitlediği makinede başlatma reddedilir');
    assert.equal(await baslat(benim.emirId, [bos!.id]), 200, 'kilitsiz makinede başlatma geçer');
  });

  test('ayrılmış makinenin kendi emri için makine kilitli değildir', async () => {
    const o = await istasyonKur(2);
    const [a, b] = o.makineler;
    const emir = await emirKur([{ makineId: a!.id, bas: 60, bit: 120 }]);
    await emirKur([{ makineId: b!.id, bas: 30, bit: 90 }]);
    const r = await ayrimlar(yonetici, emir.emirId);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.govde.planMakinesi, a!.kod);
    assert.deepEqual(r.govde.ayrimlar.map((x) => x.mc), [b!.kod]);
  });

  test('reddedilen: Arkon rolü olmayan, terminal sayfası olmayan ve kapsamı dışındaki istasyonun emrini soran 403; oturumsuz 401; emir yoksa boş', async () => {
    const o = await istasyonKur(2);
    const emir = await emirKur([{ makineId: o.makineler[0]!.id, bas: 60, bit: 120 }]);
    const rolsuz = await kisiKur(`mars${(sayac += 1)}`, ['sayfa.uretim-terminali']);
    assert.equal((await ayrimlar(rolsuz.cerez, emir.emirId)).durum, 403);
    const sayfasiz = await kisiKur(`masf${(sayac += 1)}`, ['arkon.operator']);
    assert.equal((await ayrimlar(sayfasiz.cerez, emir.emirId)).durum, 403);
    assert.equal((await ayrimlar(null, emir.emirId)).durum, 401);

    const disari = await kisiKur(`mads${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);
    const baskaMerkez = await istasyonKur(1);
    await sahip().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [disari.id, baskaMerkez.merkezId]);
    assert.equal((await ayrimlar(disari.cerez, emir.emirId)).durum, 403, 'kapsam dışındaki istasyonun ayrımı okunmaz');
    await sahip().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [disari.id, o.merkezId]);
    assert.equal((await ayrimlar(disari.cerez, emir.emirId)).durum, 200, 'kapsamındaki istasyon okunur');

    assert.deepEqual((await ayrimlar(yonetici, 999_999)).govde, { planMakinesi: null, ayrimlar: [], bozuklar: [] });
    assert.equal((await ayrimlar(yonetici, 0)).durum, 400);
  });

  test('5311: arızalı ve bakımdaki makine yalnız işi o istasyonda başlatabilen kişiye döner; çalışır ve durumu yazılmamış makine dönmez', async () => {
    const o = await istasyonKur(4), baska = await istasyonKur(1);
    const [arizali, bakimda, calisir] = o.makineler;
    await durumYaz(arizali!.id, 'ariza', 'Deneme arızası');
    await durumYaz(bakimda!.id, 'bakim', null);
    await durumYaz(calisir!.id, 'calisir', null);
    const emir = await emirKur([{ makineId: arizali!.id, bas: 60, bit: 120 }]);
    const beklenen = [{ mc: arizali!.kod, durum: 'ariza', aciklama: 'Deneme arızası' }, { mc: bakimda!.kod, durum: 'bakim', aciklama: null }];

    const yetkin = await terminalKisisi(), atanmis = await terminalKisisi(), haritaci = await terminalKisisi('sayfa.atolye');
    await yetkinYap(yetkin.id, o.istasyonId);
    await sahip().sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2000-01-01', 100)", [o.istasyonId, atanmis.id]);
    for (const [ad, cerez] of [['yetkin', yetkin.cerez], ['atanmış', atanmis.cerez], ['harita sayfası olan', haritaci.cerez], ['yönetici', yonetici]] as const) {
      const r = await ayrimlar(cerez, emir.emirId);
      assert.equal(makineAyrimlariCevabi.safeParse(r.govde).success, true, ad);
      assert.deepEqual([...r.govde.bozuklar].sort((x, y) => x.durum.localeCompare(y.durum)), beklenen, ad);
    }

    const baskaIstasyonlu = await terminalKisisi(), istasyonsuz = await terminalKisisi();
    await yetkinYap(baskaIstasyonlu.id, baska.istasyonId);
    for (const cerez of [baskaIstasyonlu.cerez, istasyonsuz.cerez]) {
      assert.deepEqual(await ayrimlar(cerez, emir.emirId), { durum: 200, govde: { planMakinesi: arizali!.kod, ayrimlar: [], bozuklar: [] } }, 'cevabın kalanı değişmez');
    }

    await durumYaz(arizali!.id, 'calisir', null);
    assert.deepEqual((await ayrimlar(yetkin.cerez, emir.emirId)).govde.bozuklar.map((b) => b.mc), [bakimda!.kod], 'arıza kapanınca düşer');
  });

  test('5311: başka istasyondaki adımın paketi sorulunca o istasyonun makinesi döner; paketsiz ya da başka emrin paketiyle emrin istasyonu geçerlidir', async () => {
    const a = await istasyonKur(1), b = await istasyonKur(1);
    await durumYaz(a.makineler[0]!.id, 'bakim', null);
    await durumYaz(b.makineler[0]!.id, 'ariza', null);
    const emir = await emirKur([{ makineId: a.makineler[0]!.id, bas: 60, bit: 120 }, { makineId: b.makineler[0]!.id, bas: 60, bit: 120 }]);
    const oteki = await emirKur([{ makineId: b.makineler[0]!.id, bas: 200, bit: 240 }]);
    const [ilk, ikinci] = await paketler(emir.emirId), [otekiPaket] = await paketler(oteki.emirId);
    const kisi = await terminalKisisi();
    await yetkinYap(kisi.id, b.istasyonId);
    const kodlar = async (cerez: string, paket?: string) => (await ayrimlar(cerez, emir.emirId, paket)).govde.bozuklar.map((x) => x.mc);
    assert.deepEqual(await kodlar(kisi.cerez, ikinci), [b.makineler[0]!.kod], 'kendi istasyonundaki paralel adım');
    assert.deepEqual(await kodlar(kisi.cerez, ilk), [], 'başka istasyonun adımı');
    assert.deepEqual(await kodlar(kisi.cerez), [], 'paketsiz: emrin istasyonu');
    assert.deepEqual(await kodlar(kisi.cerez, otekiPaket), [], 'başka emrin paketi yer değiştirmez');
    assert.deepEqual(await kodlar(yonetici, 'uydurma'), [a.makineler[0]!.kod]);
  });

  // 5436: terminaldeki iş, emrin sıradaki operasyonu olmayabilir. İki operasyon ayrı istasyondadır; ikincisinin istasyonunda başka emre ayrılmış makine var.
  const ikiOperasyon = async () => {
    const [a, b] = [await istasyonKur(2), await istasyonKur(2)];
    const e = await emirKur([{ makineId: a.makineler[0]!.id, bas: 60, bit: 120 }, { makineId: b.makineler[0]!.id, bas: 60, bit: 120 }]);
    const ayiranA = await emirKur([{ makineId: a.makineler[1]!.id, bas: 30, bit: 90 }]), ayiranB = await emirKur([{ makineId: b.makineler[1]!.id, bas: 30, bit: 90 }]);
    const [p1, p2] = await paketler(e.emirId);
    return { a, b, ...e, ie1: Number(p1!.slice(7)), ie2: Number(p2!.slice(7)), p1: p1!, p2: p2!, ayiranA, ayiranB };
  };
  const ozet = (r: Cevap<MakineAyrimlariCevabi>) => [r.durum, r.govde.planMakinesi, r.govde.ayrimlar?.map((x) => [x.mc, x.emirNo])];
  const izinliKisi = async (merkezId: number) => {
    const k = await terminalKisisi();
    await sahip().sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [k.id, merkezId]);
    return k;
  };
  const bitir = (e: { emirId: number; a: { makineler: { id: number }[] } }, ie: number) => vt().tx(async (db) => {
    const k = (await kullaniciYukle(db, yoneticiId))!;
    await emirBaslat(db, k, e.emirId, [e.a.makineler[0]!.id], undefined, ie);
    await emirSayim(db, k, e.emirId, { tur: 'saglam', adet: 10 }, { isEmriId: ie, ilkParca: 'gerekmez' });
    await emirBitir(db, k, e.emirId, undefined, undefined, ie);
  });

  test('5436: biten ve birlikte açık operasyon kendi makinesini ve kendi istasyonunun ayrımını okur; paketsiz istek emrin operasyonunu', async () => {
    const e = await ikiOperasyon();
    const birinci = [200, e.a.makineler[0]!.kod, [[e.a.makineler[1]!.kod, e.ayiranA.emirNo]]], ikinci = [200, e.b.makineler[0]!.kod, [[e.b.makineler[1]!.kod, e.ayiranB.emirNo]]];
    assert.deepEqual(ozet(await ayrimlar(yonetici, e.emirId, e.p2)), ikinci, 'sıradaki operasyon birinciyken ikincinin ekranı');
    assert.deepEqual(ozet(await ayrimlar(yonetici, e.emirId)), birinci);
    await bitir(e, e.ie1);
    assert.deepEqual(ozet(await ayrimlar(yonetici, e.emirId, e.p1)), birinci, 'birinci bitti, ekranı açık');
    const baska = await ikiOperasyon();
    for (const paket of [undefined, 'uydurma', baska.p1]) assert.deepEqual((await ayrimlar(yonetici, e.emirId, paket)).govde.planMakinesi, e.b.makineler[0]!.kod, `${String(paket)}: emrin sıradaki operasyonu`);
  });

  test('5436: kapsam ekrandaki işin istasyonundadır; sonraki operasyon fasonken biten işin makinesi yine gelir', async () => {
    const e = await ikiOperasyon();
    await bitir(e, e.ie1);
    const kisi = await izinliKisi(e.a.merkezId);
    assert.deepEqual(ozet(await ayrimlar(kisi.cerez, e.emirId, e.p1)).slice(0, 2), [200, e.a.makineler[0]!.kod]);
    assert.equal((await ayrimlar(kisi.cerez, e.emirId, e.p2)).durum, 403, 'izinsiz istasyondaki işin ayrımı okunmaz');
    const firma = (await sahip().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    await sahip().sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = $1', [e.ie2]);
    await sahip().sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL, fason_firma_id = $2, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE id = $1', [e.ie2, firma]);
    await sahip().sorgu('UPDATE uretim_emri SET istasyon_id = NULL WHERE id = $1', [e.emirId]);
    assert.deepEqual(ozet(await ayrimlar(kisi.cerez, e.emirId, e.p1)).slice(0, 2), [200, e.a.makineler[0]!.kod]);
    assert.equal((await ayrimlar(kisi.cerez, e.emirId)).govde.planMakinesi, null, 'paketsiz: sıradaki operasyonun makinesi yok');
    assert.deepEqual((await ayrimlar(kisi.cerez, e.emirId, e.p2)).govde, { planMakinesi: null, ayrimlar: [], bozuklar: [] }, 'fason operasyonun istasyonu yok');
  });

  test('5436: sahada başka istasyonun makinesine verilen işte o makine, o istasyonun ayrımları ve kapsamı', async () => {
    const e = await ikiOperasyon();
    await sahip().sorgu("INSERT INTO arkon_saha_atamasi (is_emri_id, olay, kaynak_tur, kaynak_id, neden, kisi_id) VALUES ($1, 'ver', 'makine', $2, 'oncelik', $3)", [e.ie1, e.b.makineler[0]!.id, yoneticiId]);
    const beklenen = [200, e.b.makineler[0]!.kod, [[e.b.makineler[1]!.kod, e.ayiranB.emirNo]]];
    assert.deepEqual(ozet(await ayrimlar((await izinliKisi(e.b.merkezId)).cerez, e.emirId, e.p1)), beklenen);
    assert.equal((await ayrimlar((await izinliKisi(e.a.merkezId)).cerez, e.emirId, e.p1)).durum, 403);
  });

  test('5436: bölünmüş işin payı kendi makinesini okur; payın makinesi başka emre ayrılmışsa seçici kilitler, başlatma da reddeder; biten payda boş', async () => {
    const e = await ikiOperasyon();
    await sahip().sorgu(`INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis)
      SELECT $1, n, 5, CASE n WHEN 1 THEN $2::int ELSE $3::int END, now() + interval '60 minutes', now() + interval '120 minutes' FROM generate_series(1, 2) n`, [e.ie1, e.a.makineler[0]!.id, e.b.makineler[1]!.id]);
    assert.deepEqual(ozet(await ayrimlar(yonetici, e.emirId, `${e.p1}-p1`)), [200, e.a.makineler[0]!.kod, [[e.a.makineler[1]!.kod, e.ayiranA.emirNo]]]);
    const kisi = await izinliKisi(e.b.merkezId);
    assert.deepEqual(ozet(await ayrimlar(kisi.cerez, e.emirId, `${e.p1}-p2`)), [200, e.b.makineler[1]!.kod, [[e.b.makineler[1]!.kod, e.ayiranB.emirNo]]]);
    assert.equal(await baslat(e.emirId, [e.b.makineler[1]!.id]), 409, 'seçicinin kilitlediği pay makinesinde başlatma reddedilir');
    await bitir(e, e.ie1);
    assert.equal((await ayrimlar(yonetici, e.emirId, `${e.p1}-p2`)).govde.planMakinesi, null, 'ekran paketteki makineyi yazar');
  });

  test('5436: Hazırlık payı başka istasyonun makinesine verince o makine ve o istasyonun ayrımları; kişiye verilen payda makine boş', async () => {
    const e = await ikiOperasyon();
    await sahip().sorgu(`INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis)
      SELECT $1, n, 5, $2, now() + interval '60 minutes', now() + interval '120 minutes' FROM generate_series(1, 2) n`, [e.ie1, e.a.makineler[0]!.id]);
    const ver = (tur: string, id: number) => sahip().sorgu(
      "INSERT INTO arkon_saha_atamasi (is_emri_id, parca_no, olay, kaynak_tur, kaynak_id, neden, kisi_id) VALUES ($1, 2, 'ver', $2, $3, 'oncelik', $4)", [e.ie1, tur, id, yoneticiId]);
    await ver('makine', e.b.makineler[0]!.id);
    const paket = `${e.p1}-p2`;
    assert.deepEqual(ozet(await ayrimlar((await izinliKisi(e.b.merkezId)).cerez, e.emirId, paket)), [200, e.b.makineler[0]!.kod, [[e.b.makineler[1]!.kod, e.ayiranB.emirNo]]]);
    assert.equal((await ayrimlar((await izinliKisi(e.a.merkezId)).cerez, e.emirId, paket)).durum, 403);
    await ver('kisi', yoneticiId);
    assert.equal((await ayrimlar(yonetici, e.emirId, paket)).govde.planMakinesi, null);
  });

  test('5436: birlikte açık iki operasyonun başlatması, sayımı, duruşu ve devamı kendi makinesine yazılır', async () => {
    const e = await ikiOperasyon();
    await sahip().sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'bagimsiz' WHERE id = $1", [e.ie2]);
    await sahip().sorgu("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('MA-D', 'ORN duruş', 'plansiz', 950)");
    for (const p of [e.p1, e.p2]) await vt().tx((db) => belgeYaz(db, 'pkgs', p, { id: p, status: 'published', version: 1, publishedAt: 1764500000000 }, 1, yoneticiId));
    const kodu = async (id: number) => (await sahip().tek<{ kod: string }>('SELECT kod FROM istasyon WHERE id = $1', [id]))!.kod;
    let n = 0;
    const yaz = async (tur: 'events' | 'counts', y: typeof e.a, paket: string, ek: Record<string, unknown>) => {
      const satir = { cid: `ma5436-${(n += 1)}`, at: Date.now(), machine: await kodu(y.istasyonId), mc: y.makineler[0]!.kod, orderNo: e.emirNo, pkgId: paket, ...ek };
      const r = await istek<{ eklenen: number; reddedilen: unknown[] }>(yonetici, 'POST', `/arkon/kayitlar/${tur}/ekle`, { satirlar: [satir], kaynak: 'ma5436' });
      assert.deepEqual([r.durum, r.govde.eklenen, r.govde.reddedilen], [200, 1, []], JSON.stringify(r.govde));
    };
    for (const [y, p] of [[e.a, e.p1], [e.b, e.p2]] as const) {
      await yaz('events', y, p, { state: 'running' });
      await yaz('counts', y, p, { kind: 'good', delta: 2 });
    }
    await yaz('events', e.b, e.p2, { state: 'stopped', reason: 'MA-D' });
    await yaz('events', e.b, e.p2, { state: 'running' });
    await yaz('events', e.b, e.p2, { state: 'paused' });
    await yaz('events', e.b, e.p2, { state: 'running' });
    const makineler = (tablo: string) => sahip().sorgu<{ ie: number; makine: number }>(`SELECT is_emri_id AS ie, makine_id AS makine FROM ${tablo} WHERE emir_id = $1 ORDER BY id`, [e.emirId]);
    const [m1, m2] = [{ ie: e.ie1, makine: e.a.makineler[0]!.id }, { ie: e.ie2, makine: e.b.makineler[0]!.id }];
    assert.deepEqual(await makineler('uretim_emirleri_makine_kullanimi'), [m1, m2, m2, m2]);
    assert.deepEqual(await makineler('uretim_sayimi'), [m1, m2]);
    assert.deepEqual(await sahip().sorgu('SELECT is_emri_id AS ie, istasyon_id AS ist, olay FROM uretim_olayi WHERE emir_id = $1 ORDER BY id', [e.emirId]),
      [{ ie: e.ie2, ist: e.b.istasyonId, olay: 'durdur' }, { ie: e.ie2, ist: e.b.istasyonId, olay: 'devam' }, { ie: e.ie2, ist: e.b.istasyonId, olay: 'duraklat' }, { ie: e.ie2, ist: e.b.istasyonId, olay: 'devam' }]);
  });

  test('5436: aynı istasyondaki iki operasyonun her ekranı kendi makinesini yazar, öteki operasyonun makinesi kilitli görünmez', async () => {
    const y = await istasyonKur(2);
    const e = await emirKur([{ makineId: y.makineler[0]!.id, bas: 60, bit: 120 }, { makineId: y.makineler[1]!.id, bas: 60, bit: 120 }]);
    const [p1, p2] = await paketler(e.emirId);
    assert.deepEqual([ozet(await ayrimlar(yonetici, e.emirId, p1)), ozet(await ayrimlar(yonetici, e.emirId, p2))], [[200, y.makineler[0]!.kod, []], [200, y.makineler[1]!.kod, []]]);
  });

  // Ekrandaki yazı ile sunucunun cevabı aynı şeyi söylesin (2146-1 a): seçimsiz başlatma geçer, bozuk makinenin seçimi reddedilir.
  for (const durum of ['ariza', 'bakim'] as const) {
    test(`5311: ${durum} makinede seçimsiz başlatma geçer, o makineyi seçmek reddedilir`, async () => {
      const o = await istasyonKur(2);
      await durumYaz(o.makineler[0]!.id, durum, null);
      const secili = await emirKur([{ makineId: o.makineler[0]!.id, bas: 60, bit: 120 }]);
      await assert.rejects(baslat(secili.emirId, [o.makineler[0]!.id]), /çalışır durumda değil/);
      assert.equal(await baslat(secili.emirId, []), 200);
    });
  }
});
