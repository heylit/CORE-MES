import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { smartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { AdetOnaylariCevabi, GecisCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { yazilamayanAdedi } from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kisaNeden, yazilamayanOzetleri } from './kurallar.ts';
import { SAYIM_ISLENIS_METNI } from './kurallar.ts';
import { emirDurumlari, menuSayaclari } from './servis.ts';
import { SAYIM_YAZILAMADI_TURU, yazilamayanBildirimTuru } from './yazilamayan-bildirimi.ts';

const PAROLA = 'dogru-parola-1';
const GIRDI = 'Önceki adımın parçası (ORN-YM-1) bu istasyonda yetmiyor; 281 eksik. Parçayı bu istasyona teslim ettirin.';
const CALISMIYOR = 'Bu adım çalışmıyor; önce başlatın.';

test('4761 kurallar: kısa neden ilk yargıdır, kod ve adet düşer; ayrılamayan metin olduğu gibi kalır', () => {
  assert.deepEqual([GIRDI, CALISMIYOR, 'Hammadde (ORN-1) bu istasyonda başka emre ayrılı (12); 3 eksik. Ayırmayı yetkili kaldırır.', 'Emir kapandı', '(ORN)'].map(kisaNeden), [
    'Önceki adımın parçası bu istasyonda yetmiyor', 'Bu adım çalışmıyor', 'Hammadde bu istasyonda başka emre ayrılı', 'Emir kapandı', '(ORN)',
  ]);
});

test('4761 kurallar: sağlam, hatalı ve düzeltme ayrı toplanır; aynı kısa neden tek satır, metni en yeni kaydın; adet yazısı', () => {
  const satir = (ek: object) => ({ isEmriId: 1, tur: 'saglam', adet: 5, bekleme: null, hata: CALISMIYOR, kullaniciKodu: null, ...ek });
  const o = yazilamayanOzetleri([
    satir({}), satir({ adet: 276, hata: GIRDI }), satir({ adet: 1, hata: GIRDI.replace('281', '7') }), satir({ tur: 'hurda', adet: 2 }), satir({ tur: 'hatali', adet: 1 }),
    satir({ tur: 'sayim-duzeltme', adet: 3 }), satir({ hata: null, bekleme: 'kisi-eslenmedi', kullaniciKodu: 'ORN-OP9' }), satir({ isEmriId: 2, adet: 4 }), satir({ isEmriId: 2, adet: -4 }),
  ]);
  assert.deepEqual(o.get(1), {
    saglam: 287, hatali: 3, duzeltme: 3, satir: 7, nedenler: [
      { kisa: 'Bu adım çalışmıyor', metin: CALISMIYOR }, { kisa: 'Önceki adımın parçası bu istasyonda yetmiyor', metin: GIRDI.replace('281', '7') },
      { kisa: 'SmartES kullanıcısı eşlenmemiş: ORN-OP9', metin: 'SmartES kullanıcısı eşlenmemiş: ORN-OP9. SmartES > Eşlemeler > Kullanıcı’da CORE kişisine eşleyin.' },
    ],
  });
  assert.deepEqual([o.get(2)?.saglam, o.get(2)?.satir], [0, 2], 'net sıfır olsa da kayıt görünür');
  assert.deepEqual([o.get(1)!, { saglam: 1281, hatali: 0, duzeltme: 0 }, { saglam: 0, hatali: 2, duzeltme: 0 }].map(yazilamayanAdedi),
    ['287 sağlam, 3 hatalı, 3 düzeltme', '1.281 adet', '2 hatalı']);
});

describe('4761 yazılamayan SmartES sayımı: görünürlük ve bildirim (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let onayci = { id: 0, cerez: '' };
  let izleyici = { id: 0, cerez: '' };
  let emirOkuyan = { id: 0, cerez: '' };
  let projeId = 0;
  let sayac = 0;
  let smartesId = 50_000;
  const SIMDI = Date.parse('2026-12-01T12:00:00Z');
  const DK = 60_000;
  const an = (dk: number) => new Date(SIMDI + dk * DK);

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = <T>(yol: string, cerez: string): Promise<{ statusCode: number; json: () => T }> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } }) as never;

  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<{ id: number; cerez: string }> {
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
    const rol = kullaniciAdi.replace(/-/g, '_');
    await o().vt.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [rol]);
    for (const islem of islemler) await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, $2 FROM rol WHERE kod = $1', [rol, islem]);
    await o().vt.sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $2) WHERE kisi_id = $1', [id, rol]);
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }

  // İki adımlı emir; adımlar SmartES'e gönderilmiş gibi giden kutusunda durur.
  interface Emir { id: number; no: string; adimlar: number[] }
  async function emirAc(): Promise<Emir> {
    sayac += 1;
    const n = sayac;
    const sahip = o().sahip;
    const merkez = (await sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ($1, 'Deneme') RETURNING id", [`YSM${n}`]))!.id;
    const ist = (await sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, 'Deneme', $2, true) RETURNING id", [`YSI${n}`, merkez]))!.id;
    const makine = (await sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`YSMK${n}`, ist]))!.id;
    const tip = (await sahip.tek<{ id: number }>(
      "INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('YSF', 'Frezeleme', 'TAL') ON CONFLICT (kod) DO UPDATE SET ad = EXCLUDED.ad RETURNING id"))!.id;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('YSD-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'YSD-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`ysd-${n}`, n, JSON.stringify({ id: `ysd-${n}`, com: { ad: 'Deneme flanş' } }), yoneticiId]))!.no;
    const rota = (await sahip.tek<{ id: number }>("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId]))!.id;
    const adim = (sira: number) => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '5', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const { uretimEmriId, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId, malzemeNo: kart, adet: 500, teslim: '2026-12-20', kaynakRotaRevizyonId: rota, isEmirleri: [adim(1), adim(2)],
    }));
    for (const id of isEmriIdleri) await sahip.sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now())", [id, `ORN-YS-${id}`]);
    const no = (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.no;
    return { id: uretimEmriId, no, adimlar: [...isEmriIdleri] };
  }

  // Okunmuş ama yazılamamış SmartES satırı; adım null ise CORE emriyle eşleşmez.
  async function takil(adim: number | null, ek: { adet?: number; hata?: string | null; bekleme?: string; kod?: string; ad?: string; olusma?: Date; dogrudan?: boolean } = {}): Promise<number> {
    smartesId += 1;
    await o().vt.sorgu(
      "INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, saglam, red, baslangic, ham, ilk_okuma, son_okuma) VALUES ($1, $2, $3, 0, $4, '{}', $4, $4)",
      [smartesId, adim === null ? 'ORN-YS-YOK' : `ORN-YS-${adim}`, Math.max(0, ek.adet ?? 5), an(-120)]);
    const hata = ek.bekleme === undefined && ek.dogrudan !== false ? ek.hata ?? CALISMIYOR : null;
    return (await o().vt.tek<{ id: number }>(
      `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, dogrudan, durum, hata, bekleme, smartes_kullanici, smartes_kullanici_adi)
       VALUES ($1, 'saglam', $2, false, $3, $4, $5, $6, $7, $8, $9) RETURNING id::int AS id`,
      [smartesId, ek.adet ?? 5, ek.olusma ?? an(-60), ek.dogrudan ?? true, hata === null ? 'bekliyor' : 'hata', hata, ek.bekleme ?? null, ek.kod ?? null, ek.ad ?? null]))!.id;
  }
  const yazildi = (idler: number[]) => o().vt.sorgu(
    "UPDATE smartes_adet_onayi SET durum = 'yazildi', hata = NULL, bekleme = NULL, karar_veren_kisi_id = $2, karar_zamani = now(), kaynak_ani = now() WHERE id = ANY($1::int[])", [idler, yoneticiId]);
  const durum = async (idler: number[]) => smartesEmirDurumlariCevabi.parse(await o().vt.tx((db) => emirDurumlari(db, idler, null))).emirler;
  const liste = async (sorgu: string, cerez = izleyici.cerez) => (await oku<AdetOnaylariCevabi>(`/smartes/adet-onaylari?sayfaBoyu=200&${sorgu}`, cerez)).json();
  const menu = async (kip: 'dogrudan' | 'onayla') => o().vt.tx(async (db) => {
    await db.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('smartes.sayim-yazimi', to_jsonb($1::text), $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kip, yoneticiId]);
    return (await menuSayaclari(db))['onay-bekliyor'];
  });
  const tur = (dk: number, gunluk?: Parameters<typeof yazilamayanBildirimTuru>[2]) => yazilamayanBildirimTuru(o().vt, an(dk), gunluk);
  const bildirimler = (emirId: number) => o().vt.sorgu<{ kisi: number; baslik: string; metin: string; yol: string; tekrar: number; okundu: boolean }>(
    `SELECT kisi_id AS kisi, baslik, metin, yol, tekrar_sayisi AS tekrar, okundu IS NOT NULL AS okundu FROM bildirim_kaydi
      WHERE tur = $1 AND yol = $2 AND kisi_id = ANY($3::int[]) ORDER BY id`,
    [SAYIM_YAZILAMADI_TURU, `/smartes/onay-bekleyenler?emir=${emirId}`, [onayci.id, izleyici.id, emirOkuyan.id]]);

  before(async () => {
    ortam = await testVeritabaniKur('smyaz');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'sys-yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('SMYAZ.1', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    onayci = await kisi('sys-onayci', ['sayfa.smartes', 'smartes.adet-onayla']);
    izleyici = await kisi('sys-izleyici', ['sayfa.smartes']);
    emirOkuyan = await kisi('sys-emir', ['sayfa.uretim-emirleri']);
  });
  beforeEach(async () => {
    await o().sahip.sorgu('DELETE FROM smartes_adet_onayi');
    await o().sahip.sorgu('DELETE FROM smartes_yazilamayan_bildirimi');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kabul 1, 2: iki adımlı emirde adım adım adet ve neden; toplam "Yazılamayan sayımlar" listesindeki o emrin toplamıdır; kişi satırı kendi nedeniyle, adı yazılmadan', async () => {
    const e = await emirAc();
    const temiz = await emirAc();
    await takil(e.adimlar[0]!, { adet: 281, hata: GIRDI });
    await takil(e.adimlar[1]!, { adet: 7 });
    await takil(e.adimlar[1]!, { adet: 2, bekleme: 'kisi-eslenmedi', kod: 'ORN-OP9', ad: 'Örnek Kişi' });
    // Yazılamayan sayılmayanlar: sıradaki (hiç denenmemiş), fire eşlemesi bekleyen, onay kipinde doğmuş.
    const sirada = await takil(e.adimlar[0]!, { adet: 90 });
    await o().vt.sorgu("UPDATE smartes_adet_onayi SET durum = 'bekliyor', hata = NULL WHERE id = $1", [sirada]);
    await takil(e.adimlar[0]!, { adet: 91, bekleme: 'fire-eslenmedi' });
    await takil(e.adimlar[0]!, { adet: 92, dogrudan: false });

    const [a, b] = await durum([e.id, temiz.id]);
    assert.deepEqual(a!.adimlar.map((x) => [x.opNo, x.yazilamayan?.saglam, x.yazilamayan?.satir, x.yazilamayan?.nedenler.map((n) => n.metin)]), [
      [10, 281, 1, [GIRDI]], [20, 9, 2, [CALISMIYOR, 'SmartES kullanıcısı eşlenmemiş: ORN-OP9. SmartES > Eşlemeler > Kullanıcı’da CORE kişisine eşleyin.']],
    ]);
    assert.equal(JSON.stringify(a).includes('Örnek Kişi'), false, 'emri okuyana kişi adı gitmez');
    assert.deepEqual(b!.adimlar.map((x) => x.yazilamayan), [null, null]);
    const kart = (await liste('gorunum=yazilamayan')).satirlar.filter((x) => x.emirId === e.id);
    assert.equal(kart.reduce((t, x) => t + x.adet, 0), a!.adimlar.reduce((t, x) => t + (x.yazilamayan?.saglam ?? 0), 0));
    // Uç aynı veriyi emri okuyana verir.
    const uc = smartesEmirDurumlariCevabi.parse((await oku(`/smartes/emir-durumlari?emir=${e.id}`, emirOkuyan.cerez)).json());
    assert.deepEqual(uc.emirler[0]!.adimlar.map((x) => x.yazilamayan?.saglam), [281, 9]);
  });

  test('emir süzgeci: yalnız o emrin yazılamayanları ve toplamı; adımsız emirde boş; sayfayı görmeyen okuyamaz', async () => {
    const e = await emirAc();
    const diger = await emirAc();
    const [x, y] = [await takil(e.adimlar[0]!), await takil(e.adimlar[1]!)];
    await takil(diger.adimlar[0]!);
    await takil(null);
    const c = await liste(`gorunum=yazilamayan&emir=${e.id}`);
    assert.deepEqual([c.toplam, c.satirlar.map((s) => s.id)], [2, [x, y]]);
    assert.equal((await liste('gorunum=yazilamayan')).toplam, 4);
    assert.deepEqual([(await liste('gorunum=yazilamayan&emir=999999')).toplam, (await liste('gorunum=yazilamayan&emir=999999')).satirlar], [0, []]);
    assert.equal((await oku('/smartes/adet-onaylari?gorunum=yazilamayan&emir=0', izleyici.cerez)).statusCode, 400);
    assert.equal((await oku(`/smartes/adet-onaylari?gorunum=yazilamayan&emir=${e.id}`, emirOkuyan.cerez)).statusCode, 403);
  });

  test('kabul 3 (menü): sayı onay bekleyen ile yazılamayanın birleşimidir; Onayla kipinde çift sayılmaz; yazılınca düşer', async () => {
    const e = await emirAc();
    const hata = await takil(e.adimlar[0]!);
    const kisiBekler = await takil(e.adimlar[0]!, { bekleme: 'kisi-eslenmedi' });
    await takil(null);
    await takil(e.adimlar[0]!, { bekleme: 'eksi-fark' });
    await takil(e.adimlar[0]!, { dogrudan: false });
    assert.equal(await menu('onayla'), 5);
    assert.equal(await menu('dogrudan'), 5);
    await yazildi([hata, kisiBekler]);
    assert.equal(await menu('dogrudan'), 3);
  });

  test('4969: Geçiş\'teki bekleyen sayısı menüdekiyle aynıdır; sırasını bekleyen adet iki yerde de sayılmaz', async () => {
    const e = await emirAc();
    const gecis = async () => {
      const g = (await oku<{ bekleyenOnay: Record<string, number>; sayimIslenisi?: string }>('/smartes/gecis', izleyici.cerez)).json();
      return Object.values(g.bekleyenOnay).reduce((t, n) => t + n, 0);
    };
    await takil(e.adimlar[0]!);
    await takil(e.adimlar[0]!, { bekleme: 'kisi-eslenmedi' });
    await takil(null, { bekleme: 'eksi-fark' });
    const sirada = await takil(e.adimlar[0]!, { adet: 90 });
    await o().vt.sorgu("UPDATE smartes_adet_onayi SET durum = 'bekliyor', hata = NULL WHERE id = $1", [sirada]);
    assert.deepEqual([await menu('dogrudan'), await gecis()], [3, 3]);
    // Makine satırındaki rozet de aynı koşulu okur: dört satır o makinede, sırasını bekleyen sayılmaz.
    const makine = await o().sahip.tek<{ id: number; kod: string }>(
      "INSERT INTO makine (kod, ad, istasyon_id) SELECT 'ORN-YS-MK', 'Örnek tezgah', istasyon_id FROM uretim_emirleri_is_emri WHERE id = $1 RETURNING id, kod", [e.adimlar[0]!]);
    await o().sahip.sorgu("INSERT INTO smartes_esleme (tur, tmi_id, smartes_kod, guncelleyen_kisi_id) VALUES ('makine', $1, 'ORN-YS-CNC', $2)", [makine!.id, yoneticiId]);
    await o().vt.sorgu("UPDATE smartes_is_emri_durumu SET makine_kodu = 'ORN-YS-CNC' WHERE smartes_id IN (SELECT smartes_id FROM smartes_adet_onayi)");
    const rozet = async () => (await oku<GecisCevabi>('/smartes/gecis', izleyici.cerez)).json().satirlar.flatMap((s) => s.makineler).find((m) => m.id === makine!.id)?.bekleyenOnay;
    assert.equal(await rozet(), await gecis());
    assert.deepEqual([await menu('onayla'), await gecis()], [4, 4]);
    assert.equal(await rozet(), 4);
  });

  test('4969: iki liste sayımın nasıl yazıldığını bugünkü ayarla, aynı cümleyle söyler', async () => {
    const ayarla = (anahtar: string, deger: unknown) => o().vt.sorgu(
      'INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2::jsonb, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger', [anahtar, JSON.stringify(deger), yoneticiId]);
    const cumle = async (aktarim: boolean, kip: string) => {
      await ayarla('smartes.sayim-aktarimi', aktarim);
      await ayarla('smartes.sayim-yazimi', kip);
      const uretim = (await oku<{ sayimIslenisi: string }>('/smartes/is-emri-durumlari', izleyici.cerez)).json().sayimIslenisi;
      assert.equal((await liste('gorunum=bekliyor')).sayimIslenisi, uretim);
      return uretim;
    };
    assert.equal(await cumle(false, 'dogrudan'), SAYIM_ISLENIS_METNI.kapali);
    assert.equal(await cumle(true, 'dogrudan'), SAYIM_ISLENIS_METNI.dogrudan);
    assert.equal(await cumle(true, 'onayla'), SAYIM_ISLENIS_METNI.onayla);
    await o().vt.sorgu("DELETE FROM ayar WHERE anahtar IN ('smartes.sayim-aktarimi', 'smartes.sayim-yazimi')");
  });

  test('kabul 7: emir sayısı artınca sorgu sayısı artmaz', async () => {
    const emirler = [await emirAc(), await emirAc(), await emirAc(), await emirAc()];
    for (const e of emirler) for (const a of e.adimlar) await takil(a);
    const say = (idler: number[]) => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, al) => {
          const d = Reflect.get(h, ad, al) as unknown;
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      });
      await emirDurumlari(sayan, idler, null);
      return n;
    });
    assert.equal(await say(emirler.map((e) => e.id)), await say([emirler[0]!.id]));
  });

  test('kabul 4: aynı emre 20 satır 15 dakika dolunca alıcı başına tek bildirim; okunsa ve yeni satır gelse de ikincisi yok; hepsi yazılınca herkeste kapanır', async () => {
    const e = await emirAc();
    const idler: number[] = [];
    for (let i = 0; i < 20; i += 1) idler.push(await takil(e.adimlar[i % 2]!, { adet: 10 }));
    assert.deepEqual(await tur(0), { bildirilen: 0, kapanan: 0 }, 'ilk görüldüğü turda gitmez');
    assert.deepEqual(await tur(14), { bildirilen: 0, kapanan: 0 });
    assert.deepEqual(await tur(15), { bildirilen: 1, kapanan: 0 });
    assert.deepEqual(await bildirimler(e.id), [{
      kisi: onayci.id, baslik: `SmartES sayımı yazılamadı: ${e.no}`, metin: '200 adet · OP 10: Bu adım çalışmıyor · OP 20: Bu adım çalışmıyor',
      yol: `/smartes/onay-bekleyenler?emir=${e.id}`, tekrar: 1, okundu: false,
    }], 'yalnız "Yeniden dene"yi kullanabilen alır');
    await o().vt.sorgu('UPDATE bildirim_kaydi SET okundu = now() WHERE tur = $1', [SAYIM_YAZILAMADI_TURU]);
    idler.push(await takil(e.adimlar[0]!));
    assert.deepEqual(await tur(60), { bildirilen: 0, kapanan: 0 });
    assert.equal((await bildirimler(e.id)).length, 1, 'okunduktan sonra ikinci bildirim açılmaz');
    await yazildi(idler.slice(1));
    assert.deepEqual(await tur(61), { bildirilen: 0, kapanan: 0 }, 'bir satır kaldı');
    await yazildi(idler);
    assert.deepEqual(await tur(62), { bildirilen: 0, kapanan: 1 });
    assert.deepEqual(await tur(63), { bildirilen: 0, kapanan: 0 });
  });

  test('kabul 3, 5: yazılınca okunmamış bildirim kapanır; emir yeniden takılırsa yeni bildirim gider', async () => {
    const e = await emirAc();
    const ilk = await takil(e.adimlar[0]!);
    await tur(0);
    await tur(15);
    assert.deepEqual((await bildirimler(e.id)).map((x) => x.okundu), [false]);
    await yazildi([ilk]);
    await tur(16);
    assert.deepEqual((await bildirimler(e.id)).map((x) => x.okundu), [true]);
    await takil(e.adimlar[0]!, { olusma: an(17) });
    await tur(18);
    assert.deepEqual(await tur(32), { bildirilen: 0, kapanan: 0 });
    assert.deepEqual(await tur(33), { bildirilen: 1, kapanan: 0 });
    assert.deepEqual((await bildirimler(e.id)).map((x) => x.okundu), [true, false]);
  });

  test('kabul 4: 15 dakika dolmadan düzelen bildirim üretmez; emir takılıyken gelen yeni satır kendi 15 dakikasını bekler; CORE emri bilinmeyen satır bildirilmez', async () => {
    const e = await emirAc();
    const kisa = await takil(e.adimlar[0]!, { olusma: an(0) });
    await takil(null);
    await tur(0);
    await yazildi([kisa]);
    assert.deepEqual(await tur(14), { bildirilen: 0, kapanan: 0 });
    assert.deepEqual(await tur(16), { bildirilen: 0, kapanan: 0 });
    const eski = await takil(e.adimlar[0]!, { olusma: an(17) });
    await tur(17);
    await takil(e.adimlar[0]!, { olusma: an(30) });
    await yazildi([eski]);
    assert.deepEqual(await tur(33), { bildirilen: 0, kapanan: 0 }, 'kalan satır 3 dakikalık');
    assert.deepEqual(await tur(45), { bildirilen: 1, kapanan: 0 });
    assert.equal((await bildirimler(e.id)).length, 1);
  });

  test('Risk K1: üst üste binen iki tur tek bildirim yazar', async () => {
    const e = await emirAc();
    await takil(e.adimlar[0]!);
    const ilk = await Promise.all([tur(0), tur(0)]);
    assert.deepEqual(ilk.map((x) => x.bildirilen), [0, 0]);
    const r = await Promise.all([tur(15), tur(15), tur(15)]);
    assert.equal(r.reduce((t, x) => t + x.bildirilen, 0), 1);
    assert.deepEqual((await bildirimler(e.id)).map((x) => x.tekrar), [1]);
  });

  test('kabul 6: bildirim yazılamayınca sayım ve öteki emirler etkilenmez, hata günlüğe düşer, sonraki turda yeniden denenir', async () => {
    const [bozuk, saglam] = [await emirAc(), await emirAc()];
    const satir = await takil(bozuk.adimlar[0]!);
    await takil(saglam.adimlar[0]!);
    await tur(0);
    await o().sahip.sorgu(`CREATE FUNCTION orn_bildirim_kes() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.yol = '/smartes/onay-bekleyenler?emir=${bozuk.id}' THEN RAISE EXCEPTION 'ORN kesinti'; END IF; RETURN NEW; END $$`);
    await o().sahip.sorgu('CREATE TRIGGER orn_bildirim_kes BEFORE INSERT ON bildirim_kaydi FOR EACH ROW EXECUTE FUNCTION orn_bildirim_kes()');
    const uyarilar: string[] = [];
    const gunluk = { uyar: (m: string) => { uyarilar.push(m); }, hata: () => {}, bilgi: () => {} } as unknown as NonNullable<Parameters<typeof yazilamayanBildirimTuru>[2]>;
    try {
      assert.deepEqual(await tur(15, gunluk), { bildirilen: 1, kapanan: 0 });
    } finally {
      await o().sahip.sorgu('DROP TRIGGER orn_bildirim_kes ON bildirim_kaydi');
      await o().sahip.sorgu('DROP FUNCTION orn_bildirim_kes()');
    }
    assert.deepEqual(uyarilar, ['SmartES yazılamayan sayım bildirimi yazılamadı']);
    assert.deepEqual([(await bildirimler(bozuk.id)).length, (await bildirimler(saglam.id)).length], [0, 1]);
    assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM smartes_adet_onayi WHERE id = $1', [satir]))?.durum, 'hata');
    assert.deepEqual(await tur(16), { bildirilen: 1, kapanan: 0 });
    assert.equal((await bildirimler(bozuk.id)).length, 1);
  });

  test('göç kısıtları: emir tekil ve artı; bildirildi görülenden önce olamaz', async () => {
    const ekle = (id: number, g: Date, b: Date | null) => o().vt.sorgu('INSERT INTO smartes_yazilamayan_bildirimi VALUES ($1, $2, $3)', [id, g, b]);
    const ret = (is: Promise<unknown>, kisit: string) => assert.rejects(is, (h: { constraint?: string }) => h.constraint === kisit, kisit);
    await ekle(1, an(0), an(0));
    await ekle(2, an(0), null);
    await ret(ekle(1, an(0), null), 'smartes_yazilamayan_bildirimi_pk');
    await ret(ekle(0, an(0), null), 'smartes_yazilamayan_bildirimi_emir');
    await ret(ekle(3, an(1), an(0)), 'smartes_yazilamayan_bildirimi_sira');
  });
});
