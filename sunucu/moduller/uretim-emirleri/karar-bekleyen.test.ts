import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { EmirCevabi, TalepCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { tesisGunu } from '#paylasilan/zaman.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adimDurumuTerminal } from './adim-durumu.ts';
import { bekletmeKademeOkuyucusu, emirAyar, emirBaslat, emirBitir, emirDevam, emirDilimi, emirDuraklat, emirDurdur, emirSayim, fasonDonusuKaydet, kararliSayimiSonuclandir, makineDevral, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { gecmisGir } from './gecmis-giris.ts';
import { hazirlikCozucusuKaydet, operasyonaOzguCozuculeriKaldir } from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';
import { adimliIptal, fasonGidis, fasonGidisiKaydet, partileriBirlestir, partilereDagit, partiyiBol, planaAl } from './is-emri-servis.ts';
import { degisiklikKarariCozucusuKaydet, emirBeklemeleri } from './karar-bekleyen.ts';
import { emirAyrintisi, emirBeklet, emirBekletmeKaldir } from './servis.ts';

const PAROLA = 'dogru-parola-1';
const GUN_MS = 86_400_000;
const AYAR = 'uretim-emirleri.terminal-emir-beklemede';

// 4943: değişiklik emri (ECO) kararını bekleyen üretim emri atölyede başlatılamaz. ECO gerçek uçlarla yayınlanır ve karar oradan verilir.
describe('uretim-emirleri değişiklik emri kararı bekleyen emir (4943; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  let tipId = 0;
  let firma = 0;
  let durus = 0;
  let nedenId = 0;
  let sayac = 0;
  const cerez = { acan: '', onaylayan: '' };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  const cagir = (kim: keyof typeof cerez, url: string, payload: unknown) => app.inject({
    method: 'POST', url: `/api/degisiklik-yonetimi${url}`, headers: { cookie: cerez[kim], [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: payload as object,
  });
  async function komut<T>(kim: keyof typeof cerez, url: string, payload: unknown): Promise<T> {
    const c = await cagir(kim, url, payload);
    assert.equal(c.statusCode, 200, `${url}: ${c.body}`);
    return c.json<T>();
  }

  interface Parca { no: number; a: number; b: number }
  async function parcaAc(): Promise<Parca> {
    sayac += 1;
    const no = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($3, 'mamul', 'KB-DNM-', $4, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: `kb-dnm-${sayac}`, com: { ad: 'Deneme mamul' } }), yonetici.id, `kb-dnm-${sayac}`, sayac]))!.no;
    const rev = async (harf: string) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', $2, 'iptal', $3, $3, now()) RETURNING id`, [no, harf, yonetici.id]))!.id;
    return { no, a: await rev('A'), b: await rev('B') };
  }
  async function tezgah(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KBM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`KBI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KBMK${sayac}`, 'Tezgah', ist]))!.id;
  }
  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak']): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak, ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1.5',
    terminGun: kaynak?.tur === 'fason' ? 2 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const makineler = async (n: number): Promise<IsEmriGirdisi[]> => {
    const l: IsEmriGirdisi[] = [];
    for (let i = 1; i <= n; i += 1) l.push(adim(i, { tur: 'makine', id: await tezgah() }));
    return l;
  };
  interface Acilan { id: number; ie: number[] }
  async function ac(p: Parca, isEmirleri: IsEmriGirdisi[], ek: { taslak?: true } = {}): Promise<Acilan> {
    const r = await tx((db) => uretimEmriAc(db, yonetici, { malzemeNo: p.no, adet: 10, teslim: null, kaynakRotaRevizyonId: p.a, isEmirleri, projeId: null, emirTuru: 'stok', ...ek }));
    return { id: r.uretimEmriId, ie: r.isEmriIdleri };
  }
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  // Sunucu yazma anını veritabanı saatinden alır; eşik kuran testler de aynı saati okur.
  const vtSaati = async (ifade: 'now()' | 'clock_timestamp()'): Promise<string> =>
    new Date((await o().sahip.sorgu<{ z: Date }>(`SELECT ${ifade} AS z`))[0]!.z).toISOString();
  const adimlar = async (id: number): Promise<number[]> => (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((x) => x.id);
  // Bölünen kolun adımları kaynaksız açılır; plan atamış gibi üst emrin tezgâhı yazılır.
  const kaynakVer = async (id: number, ustId: number): Promise<void> => {
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri k SET makine_id = u.makine_id, istasyon_id = u.istasyon_id FROM uretim_emirleri_is_emri u
        WHERE k.uretim_emri_id = $1 AND u.uretim_emri_id = $2 AND u.op_no = k.op_no`, [id, ustId]);
  };
  const say = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, p))!.n;

  const baslat = (id: number, ie?: number, an?: string) => tx((db) => emirBaslat(db, yonetici, id, undefined, an, ie));
  const bitir = (id: number, ie?: number, adet = 10) => tx((db) => emirBitir(db, yonetici, id, adet, undefined, ie));
  async function durur(is: Promise<unknown>, ileti: RegExp): Promise<void> {
    await assert.rejects(is, (h) => {
      assert.ok(h instanceof UygulamaHatasi, String(h));
      assert.deepEqual([h.kod, ileti.test(h.message)], ['CAKISMA', true], h.message);
      return true;
    });
  }

  interface Eco { id: number; no: string; emir: EmirCevabi }
  // Rota değiştiren P2; yayın bütün açık emirlere karar satırı açar.
  async function ecoHazirla(p: Parca): Promise<EmirCevabi> {
    let t = await komut<TalepCevabi>('acan', '/talepler/ac', { baslik: 'Deneme değişiklik', aciliyet: 'normal', malzemeIdleri: [p.no] });
    t = await komut('acan', `/talepler/${t.id}/siniflandir`, { sinif: 'P2', aciliyet: 'normal', cevaplar: { cizim: 'hayir', fff: null, proses: 'hayir', sure: 'hayir' }, surum: t.surum });
    t = await komut('acan', `/talepler/${t.id}/etki-analizi`, { maliyetEtkisi: 'yok', teslimatEtkisi: 'yok', surum: t.surum });
    // Birimlerde yetkili kişi yok: sistem yöneticisi her birim adına gerekçeyle imzalar (4952).
    for (const birim of ['kalite', 'planlama', 'uretim', 'tasarim']) t = await komut('onaylayan', `/talepler/${t.id}/ccb`, { birim, karar: 'onay', aciklama: 'Deneme' });
    let e = await komut<EmirCevabi>('acan', `/talepler/${t.id}/emir-ac`, { surum: t.surum });
    e = await komut('acan', `/emirler/${e.id}/taslak-ac`, { surum: e.surum });
    e = await komut('acan', `/emirler/${e.id}/kalem-kaydet`, {
      kalemId: e.kalemler[0]?.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: p.b, eskiYeniyeUyar: null, yeniEskiyeUyar: null, ozet: 'Deneme', surum: e.surum,
    });
    return komut('acan', `/emirler/${e.id}/yayina-gonder`, { surum: e.surum });
  }
  const yayinla = async (e: EmirCevabi): Promise<Eco> => {
    const x = await komut<EmirCevabi>('onaylayan', `/emirler/${e.id}/yayinla`, { gecerlilik: { tur: 'tum' }, surum: e.surum });
    return { id: x.id, no: x.no, emir: x };
  };
  const eco = async (p: Parca): Promise<Eco> => yayinla(await ecoHazirla(p));
  async function karar(e: Eco, emirId: number, kod: string, ek: Record<string, unknown> = {}): Promise<void> {
    const k = e.emir.kararlar.find((x) => x.hedef === 'emir' && x.hedefId === emirId);
    assert.ok(k, 'karar satırı');
    const uc = kod === 'hurda' ? 'mrb-karar' : 'karar';
    e.emir = await komut('onaylayan', `/emirler/${e.id}/${uc}`, { kararId: k.id, kod, surum: e.emir.surum, ...ek });
  }
  const bekleniyor = (e: Eco): RegExp => new RegExp(`^Değişiklik emri kararı bekleniyor \\(${e.no}\\)\\. .*Değişiklik Yönetimi`);

  let rotaCozucusu: HazirlikCozucusu | null = null;
  let ozguGeri: (() => void) | undefined;
  before(async () => {
    // Hazırlık uyarıları bu dosyanın ölçtüğü engele karışmasın.
    ozguGeri = operasyonaOzguCozuculeriKaldir();
    rotaCozucusu = hazirlikCozucusuKaydet('rota', null);
    ortam = await testVeritabaniKur('uretim_karar_bekleyen');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const kim of ['acan', 'onaylayan'] as const) {
      const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kim}`, kullaniciAdi: `kb-${kim}`, parola: PAROLA }));
      const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `kb-${kim}`, parola: PAROLA } });
      assert.equal(c.statusCode, 200, c.body);
      cerez[kim] = String(c.headers['set-cookie']).split(';')[0] ?? '';
      yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, id)))!;
    }
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KB-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE kod = 'GKK'");
    firma = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [yonetici.id]))!.id;
    durus = (await ortam.sahip.tek<{ id: number }>("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('KB-D1', 'Deneme duruşu', 'plansiz', 963) RETURNING id"))!.id;
    nedenId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KB-H1', 'Deneme hurdası', 900) RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KB-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { hazirlikCozucusuKaydet('rota', rotaCozucusu); ozguGeri?.(); await ortam?.kaldir(); });

  test('K1, K2, K4, K5: karar beklerken başlat, hazırlık ve devral 409, ayar gevşekken de; ertelenen karar durdurur; karar verilince başlar', async (t) => {
    const p = await parcaAc();
    const e = await ac(p, await makineler(1));
    // Aynı makinede çalışan başka iş: devral onu durduramadan reddedilir.
    const makine = (await o().sahip.tek<{ id: number }>('SELECT makine_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [e.ie[0]]))!.id;
    const oteki = await ac(await parcaAc(), [adim(1, { tur: 'makine', id: makine })]);
    await baslat(oteki.id);
    const kullanim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [oteki.id]))!.id;
    const c = await eco(p);
    const dene = async () => {
      await durur(baslat(e.id), bekleniyor(c));
      await durur(baslat(e.id, e.ie[0]), bekleniyor(c));
      await durur(tx((db) => emirAyar(db, yonetici, e.id)), bekleniyor(c));
      await durur(tx((db) => makineDevral(db, yonetici, e.id, kullanim)), bekleniyor(c));
    };
    await dene();
    t.after(() => o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR]));
    for (const etki of ['sor', 'gec']) {
      await o().sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb($2::text), $3)
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [AYAR, etki, yonetici.id]);
      await dene();
    }
    await karar(c, e.id, 'beklet', { aciklama: 'Toplantıda' });
    await dene();
    assert.deepEqual([
      await say('uretim_emirleri_makine_kullanimi WHERE emir_id = $1', [e.id]), await say('uretim_emirleri_katilim WHERE emir_id = $1', [e.id]),
      await say('uretim_olayi WHERE emir_id = $1', [e.id]), await say("uretim_emri WHERE id = $1 AND durum = 'planli'", [e.id]),
      await say('uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [oteki.id]),
    ], [0, 0, 0, 1, 1]);
    await bitir(oteki.id);
    await karar(c, e.id, 'eskiyle_tamamla');
    await baslat(e.id);
  });

  test('K3: çalışan adımda sayım, duraklat, durdur ve bitir geçer; duraklamış ve durmuş adım sürmez, sonraki adım başlamaz', async () => {
    const p = await parcaAc();
    const [x, y] = [await ac(p, await makineler(2)), await ac(p, await makineler(1))];
    await baslat(x.id, x.ie[0]);
    await baslat(y.id, y.ie[0]);
    const c = await eco(p);
    await tx((db) => emirSayim(db, yonetici, x.id, { tur: 'saglam', adet: 3 }));
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, x.id, 'onay'));
    await tx((db) => emirSayim(db, yonetici, x.id, { tur: 'hurda', adet: 1, hurdaNedeniId: nedenId }));
    await tx((db) => emirDuraklat(db, yonetici, x.id));
    await durur(tx((db) => emirDevam(db, yonetici, x.id)), bekleniyor(c));
    await tx((db) => emirDurdur(db, yonetici, y.id, durus));
    await durur(tx((db) => emirDevam(db, yonetici, y.id)), bekleniyor(c));
    await bitir(x.id, x.ie[0], 6);
    await durur(baslat(x.id, x.ie[1]), bekleniyor(c));
    await karar(c, x.id, 'kalanlari_gecir');
    await baslat(x.id, x.ie[1]);
    await durur(tx((db) => emirDevam(db, yonetici, y.id)), bekleniyor(c));
    await karar(c, y.id, 'eskiyle_tamamla');
    await tx((db) => emirDevam(db, yonetici, y.id));
  });

  test('K6: "yeniden oluştur" kararlı emir başlamaz ve iptal edilir, adımı yayından önce başlamış emir durmaz; "hurda" kararlı başlamış emir de durur', async () => {
    const p = await parcaAc();
    const [yeniden, gec, hurda, baslamis] = [await ac(p, await makineler(1)), await ac(p, await makineler(2)), await ac(p, await makineler(1)), await ac(p, await makineler(2))];
    await baslat(baslamis.id, baslamis.ie[0]);
    const once = await vtSaati('clock_timestamp()');
    const c = await eco(p);
    await karar(c, yeniden.id, 'yeniden_olustur');
    await karar(c, gec.id, 'yeniden_olustur');
    await karar(c, hurda.id, 'hurda');
    await karar(c, baslamis.id, 'hurda');
    await durur(baslat(yeniden.id), new RegExp(`^Değişiklik emri kararı: yeniden oluşturulacak \\(${c.no}\\).*iptal edip yenisini açın`));
    await tx((db) => adimliIptal(db, yonetici, yeniden.id));
    await durur(baslat(hurda.id), new RegExp(`^Değişiklik emri kararı: hurdaya ayrılacak \\(${c.no}\\).*iptal edip yenisini açın`));
    await bitir(baslamis.id, baslamis.ie[0]);
    await durur(baslat(baslamis.id, baslamis.ie[1]), /hurdaya ayrılacak .*arşive alın/);
    // Başlatması yayından önceye ait kayıt (çevrimdışı kuyruk) yazılır: karar sahada uygulanmamıştır, emir artık durmaz.
    await baslat(gec.id, gec.ie[0], once);
    await bitir(gec.id, gec.ie[0]);
    await baslat(gec.id, gec.ie[1]);
  });

  test('K9: yayından sonra bölünen kol, kolun kolu ve partiler üst emrin kararını taşır; K9b: bir ECO\'dan kararını almış kol öteki yüzünden durur', async () => {
    const p = await parcaAc();
    const [bolunen, dagitilan] = [await ac(p, await makineler(3)), await ac(p, await makineler(2))];
    const c1 = await eco(p);
    const kol = (await tx(async (db) => partiyiBol(db, yonetici, bolunen.id, { adimSira: 1, adet: 6, birlesmeOpNo: 30, surum: await surum(bolunen.id) }))).altEmirId;
    const kolunKolu = (await tx(async (db) => partiyiBol(db, yonetici, kol, { adimSira: 1, adet: 2, birlesmeOpNo: 20, surum: await surum(kol) }))).altEmirId;
    await tx(async (db) => partilereDagit(db, yonetici, dagitilan.id, { surum: await surum(dagitilan.id), partiler: [{ adet: 4 }, { adet: 6 }] }));
    const partiler = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [dagitilan.id])).map((x) => x.id);
    assert.equal(partiler.length, 2);
    for (const id of [kol, kolunKolu]) await kaynakVer(id, bolunen.id);
    for (const id of partiler) await kaynakVer(id, dagitilan.id);
    for (const id of [bolunen.id, kol, kolunKolu, ...partiler]) await durur(baslat(id, (await adimlar(id))[0]), bekleniyor(c1));
    const c2 = await eco(p);
    await karar(c2, kol, 'eskiyle_tamamla');
    await durur(baslat(kol, (await adimlar(kol))[0]), bekleniyor(c1));
    await karar(c1, bolunen.id, 'eskiyle_tamamla');
    await baslat(kol, (await adimlar(kol))[0]);
    await durur(baslat(kolunKolu, (await adimlar(kolunKolu))[0]), bekleniyor(c2));
    await karar(c1, dagitilan.id, 'eskiyle_tamamla');
    await karar(c2, partiler[0]!, 'eskiyle_tamamla');
    await baslat(partiler[0]!, (await adimlar(partiler[0]!))[0]);
    await durur(baslat(partiler[1]!, (await adimlar(partiler[1]!))[0]), bekleniyor(c2));
  });

  test('K10: elle bekletme ile birlikteyken neden değişiklik emridir; "Devam ettir" yalnız elle bekletmeyi kaldırır; karar verilince elle bekletme sürer', async () => {
    const p = await parcaAc();
    const [once, sonra] = [await ac(p, await makineler(1)), await ac(p, await makineler(1))];
    const beklet = (id: number) => tx((db) => emirBeklet(db, yonetici.id, id, { neden: 'kalite', not: 'Deneme' }));
    await beklet(once.id);
    const c = await eco(p);
    await durur(tx((db) => emirBekletmeKaldir(db, yonetici.id, sonra.id)), /bekle/i);
    assert.equal(await say('uretim_emirleri_bekletme WHERE uretim_emri_id = $1', [sonra.id]), 0);
    await beklet(sonra.id);
    const bekletme = async (id: number) => (await tx((db) => emirAyrintisi(db, id))).emir.bekletme;
    for (const x of [once, sonra]) {
      const b = await bekletme(x.id);
      assert.deepEqual([b?.neden, b?.ad, b?.kisi.id, b?.isGunu], ['degisiklik', `Değişiklik emri kararı bekleniyor (${c.no})`, yonetici.id, 0]);
      await durur(baslat(x.id), bekleniyor(c));
    }
    // 5041: kademeli uyarı emrin tek nedenini, kararı, gerçek yayın anından sayar; karar verilince elle bekletme kendi kaydıyla kalır.
    const uyari = async () => (await tx((db) => bekletmeKademeOkuyucusu('uretim-emirleri.bekleme-kalite')(db))).filter((r) => [once, sonra].some((x) => r.yol === `/uretim-emirleri/${String(x.id)}`));
    const yayin = (await tx((db) => emirBeklemeleri(db, [once.id])))[0]!.zaman;
    assert.deepEqual((await uyari()).map((r) => [r.kayit, r.baslangicAni]), [once, sonra].map((x) => [`${String(x.id)}:degisiklik:${c.no}`, yayin]));
    await tx((db) => emirBekletmeKaldir(db, yonetici.id, sonra.id));
    assert.equal((await bekletme(sonra.id))?.neden, 'degisiklik', 'elle kaldırma kararı kaldırmaz');
    await karar(c, once.id, 'eskiyle_tamamla');
    await karar(c, sonra.id, 'eskiyle_tamamla');
    assert.deepEqual([(await bekletme(once.id))?.neden, (await bekletme(once.id))?.ad, await bekletme(sonra.id)], ['kalite', undefined, null]);
    assert.deepEqual((await uyari()).map((r) => r.kayit.split(':').slice(0, 2)), [[String(once.id), 'kalite']]);
    await durur(baslat(once.id), /beklemede/i);
    await baslat(sonra.id);
  });

  test('K11, K12: hazırlık takibi ve emir dilimi aynı nedeni yazar; sorgu sayısı 1 ve 20 emirde aynı; K13: bağ yoksa engel yok', async (t) => {
    const p = await parcaAc();
    const idler: number[] = [];
    for (let i = 0; i < 20; i += 1) idler.push((await ac(p, [adim(1, { tur: 'makine', id: await tezgah() })])).id);
    const c = await eco(p);
    const ad = `Değişiklik emri kararı bekleniyor (${c.no})`;
    assert.equal((await tx((db) => adimDurumuTerminal(db, idler[0]!))).bekletme, ad);
    assert.ok(JSON.stringify(await tx((db) => emirDilimi(db, { kapaliGun: 1, dahil: [idler[0]!] }))).includes(ad));
    const sorguSayisi = (l: number[]) => tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, k) => {
        const f: unknown = Reflect.get(h, k);
        return typeof f !== 'function' ? f : (...a: unknown[]) => { if (k === 'sorgu' || k === 'tek') n += 1; return (f as (...x: unknown[]) => unknown).apply(h, a); };
      } });
      return [(await emirBeklemeleri(sayan, l)).length, n];
    });
    const [bir, yirmi] = [await sorguSayisi(idler.slice(0, 1)), await sorguSayisi(idler)];
    assert.deepEqual([bir[0], yirmi[0]], [1, 20]);
    assert.ok(bir[1]! > 0);
    assert.equal(bir[1], yirmi[1]);
    const onceki = degisiklikKarariCozucusuKaydet(null);
    t.after(() => { degisiklikKarariCozucusuKaydet(onceki); });
    await baslat(idler[0]!);
  });

  test('K15: yayın, başlatması süren emri bekler ve kararını başlamış emre göre önerir', async () => {
    const p = await parcaAc();
    const e = await ac(p, await makineler(1));
    const hazir = await ecoHazirla(p);
    let birak: () => void = () => undefined;
    const kapi = new Promise<void>((r) => { birak = r; });
    let basladi: (pid: number) => void = () => undefined;
    const pidi = new Promise<number>((r) => { basladi = r; });
    const baslatan = tx(async (db) => {
      await emirBaslat(db, yonetici, e.id);
      basladi((await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid);
      await kapi;
    });
    const pid = await pidi;
    let bitti = false;
    const yayin = yayinla(hazir).finally(() => { bitti = true; });
    while (!bitti && (await say('pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])) === 0) await new Promise((r) => { setTimeout(r, 20); });
    birak();
    await baslatan;
    const c = await yayin;
    assert.equal(c.emir.kararlar.find((k) => k.hedefId === e.id)?.onerilenKod, 'kalanlari_gecir');
  });

  test('K16: başlamamış fason adımın ilk gidişi 409; başlamışın dönüşü ve sonraki gidişi geçer', async () => {
    const p = await parcaAc();
    const [x, y] = [await ac(p, [adim(1, { tur: 'fason', id: firma })]), await ac(p, [adim(1, { tur: 'fason', id: firma })])];
    await tx((db) => fasonGidis(db, yonetici, x.id, x.ie[0]!, 4));
    const c = await eco(p);
    await durur(tx((db) => fasonGidis(db, yonetici, y.id, y.ie[0]!, 4)), bekleniyor(c));
    await tx((db) => fasonDonusuKaydet(db, yonetici.id, x.id, x.ie[0]!, 4, 0));
    await tx((db) => fasonGidis(db, yonetici, x.id, x.ie[0]!, 6));
    await karar(c, y.id, 'eskiyle_tamamla');
    await tx((db) => fasonGidis(db, yonetici, y.id, y.ie[0]!, 4));
  });

  test('K16: yayından önce yapılmış ilk gidiş sonradan yazılınca geçer, yayından sonraki 409', async () => {
    const p = await parcaAc();
    const e = await ac(p, [adim(1, { tur: 'fason', id: firma })]);
    const once = await vtSaati('clock_timestamp()');
    const c = await eco(p);
    const gidis = (an: string) => tx((db) => fasonGidisiKaydet(db, yonetici.id, e.id, e.ie[0]!, 4, null, undefined, undefined, { an }));
    await durur(gidis(await vtSaati('clock_timestamp()')), bekleniyor(c));
    await gidis(once);
  });

  test('üst ürünün kararı alt parça emrini durdurmaz: karar yalnız aynı parçanın bölünmesinde taşınır', async () => {
    const [ust, alt] = [await parcaAc(), await parcaAc()];
    const [u, a] = [await ac(ust, await makineler(1)), await ac(alt, await makineler(1))];
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [a.id, u.id]);
    await eco(ust);
    assert.deepEqual((await tx((db) => emirBeklemeleri(db, [u.id, a.id]))).map((b) => b.uretimEmriId), [u.id]);
  });

  test('K17: geçmiş üretim girişinde ölçü yayının tesis günüdür; önceki gün başlayan iş yazılır, yayın günü 409', async () => {
    const p = await parcaAc();
    const [x, y, z] = [await ac(p, await makineler(2)), await ac(p, await makineler(2)), await ac(p, await makineler(3))];
    const c = await eco(p);
    const bugun = tesisGunu(Date.parse(await vtSaati('now()')));
    const gunOnce = (n: number): string => tesisGunu(Date.parse(`${bugun}T12:00:00+03:00`) - n * GUN_MS);
    // Gece yarısından sonra yayın: UTC günü bir önceki gündür.
    await o().sahip.sorgu('UPDATE degisiklik_yonetimi_emir SET yayin_zamani = $2::timestamptz WHERE id = $1', [c.id, `${gunOnce(3)}T00:30:00+03:00`]);
    const gir = (id: number, gun: string) => tx(async (db) => gecmisGir(db, yonetici, id, {
      surum: await surum(id), baslama: gun, bitis: gunOnce(1), stokaYaz: false,
      adimlar: [{ opNo: 10, baslama: null, bitis: gunOnce(1), saglam: 10, hurda: 0, hurdaNedeniId: null, operatorId: null }],
    }));
    await durur(gir(x.id, gunOnce(3)), bekleniyor(c));
    await gir(y.id, gunOnce(4));
    // İlk adımı yayından önce, ikincisi sonra başlamış iş de durur: ölçü en geç başlayan adımdır.
    const adim = (opNo: number, baslama: string) => ({ opNo, baslama, bitis: gunOnce(1), saglam: 10, hurda: 0, hurdaNedeniId: null, operatorId: null });
    await durur(tx(async (db) => gecmisGir(db, yonetici, z.id, {
      surum: await surum(z.id), baslama: gunOnce(5), bitis: gunOnce(1), stokaYaz: false, adimlar: [adim(10, gunOnce(5)), adim(20, gunOnce(2))],
    })), bekleniyor(c));
  });

  test('K18: karar bekleyen kol son adımını bitirip katılınca üst emrin sonraki adımı durur; elle birleştirme 409', async () => {
    const p = await parcaAc();
    const ust = await ac(p, await makineler(3));
    const bol = async (adet: number) => (await tx(async (db) => partiyiBol(db, yonetici, ust.id, { adimSira: 1, adet, birlesmeOpNo: 30, surum: await surum(ust.id) }))).altEmirId;
    const [kol, kol2] = [await bol(3), await bol(3)];
    await kaynakVer(kol, ust.id);
    const kolAdim = await adimlar(kol);
    await baslat(kol, kolAdim[0]);
    await bitir(kol, kolAdim[0], 3);
    await baslat(kol, kolAdim[1]);
    const c = await eco(p);
    await durur(tx(async (db) => partileriBirlestir(db, yonetici, ust.id, { kaynakEmirId: kol2, surum: await surum(ust.id), kaynakSurum: await surum(kol2) })), bekleniyor(c));
    await karar(c, ust.id, 'eskiyle_tamamla');
    await karar(c, kol2, 'eskiyle_tamamla');
    await tx(async (db) => partileriBirlestir(db, yonetici, ust.id, { kaynakEmirId: kol2, surum: await surum(ust.id), kaynakSurum: await surum(kol2) }));
    await bitir(kol, kolAdim[1], 3);
    const ustAdim = await adimlar(ust.id);
    await durur(baslat(ust.id, ustAdim[0]), bekleniyor(c));
    await karar(c, kol, 'eskiyle_tamamla');
    assert.equal((await baslat(ust.id, ustAdim[0])).uyari, null);
  });

  test('K18: hurda kararı alan kol üste katılınca üst emrin sağlam parçaları durmaz; adım başlarken ve emir sayfasında kaç parçanın ayrılacağı yazar', async () => {
    // Karar katılmadan önce de sonra da verilebilir; sonuç aynıdır.
    for (const once of [true, false]) {
      const p = await parcaAc();
      const ust = await ac(p, await makineler(3));
      const kol = (await tx(async (db) => partiyiBol(db, yonetici, ust.id, { adimSira: 1, adet: 3, birlesmeOpNo: 30, surum: await surum(ust.id) }))).altEmirId;
      await kaynakVer(kol, ust.id);
      const kolAdim = await adimlar(kol);
      await baslat(kol, kolAdim[0]);
      await bitir(kol, kolAdim[0], 3);
      await baslat(kol, kolAdim[1]);
      const c = await eco(p);
      await karar(c, ust.id, 'eskiyle_tamamla');
      if (once) await karar(c, kol, 'hurda');
      // 3 parçalık kol 2 sağlamla katılır: üste gelen ve ayrılacak olan 2'dir.
      await bitir(kol, kolAdim[1], 2);
      const ustAdim = await adimlar(ust.id);
      if (!once) {
        await durur(baslat(ust.id, ustAdim[0]), bekleniyor(c));
        await karar(c, kol, 'hurda');
      }
      assert.match((await baslat(ust.id, ustAdim[0])).uyari ?? '', new RegExp(`katılan 2 parça değişiklik emri kararıyla \\(${c.no}\\) hurdaya ayrılacak`));
      const a = await tx((db) => emirAyrintisi(db, ust.id));
      assert.deepEqual([a.emir.bekletme ?? null, a.katilanHurda], [null, [{ no: c.no, adet: 2 }]]);
    }
  });

  test('K19: yayından önce taslak olan emir plana alınınca da durur', async () => {
    const p = await parcaAc();
    const e = await ac(p, await makineler(1), { taslak: true });
    const c = await eco(p);
    await tx((db) => planaAl(db, yonetici, e.id));
    await durur(baslat(e.id), bekleniyor(c));
    await karar(c, e.id, 'eskiyle_tamamla');
    await baslat(e.id);
  });
});
