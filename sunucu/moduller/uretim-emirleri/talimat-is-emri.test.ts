import assert from 'node:assert/strict';
import { OPERATOR_UYARILARI } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirAyar, emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, planPaylariCozucusu, sahaAtamasiCozucusu, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hazirlikCozucusuKaydet, operasyonaOzguCozuculeriKaldir } from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';
import { partilereDagit } from './is-emri-servis.ts';
import { ADIM_BASLAMAMIS, ADIM_YOK, HAZIRLIK_AYARSIZ, IS_EMRI_YOK, KAPSAM_DISI, talimatDurumu } from './kurallar.ts';
import type { PlanPayi } from './kurallar.ts';
import { bitisiGeriAl } from './servis.ts';
import { SMARTES_EMRI_ILETISI, smartesYazariyla } from './smartes-kaynagi.ts';
import { adimEkle } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { mesaj?: string }
interface Madde { id: number; ad: string; tamam: boolean }

describe('talimat açık operasyonundur (5428, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function makineliIstasyon(): Promise<{ ist: number; makine: number }> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`TIM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`TII${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TIMK${sayac}`, 'Tezgah', ist]))!.id;
    return { ist, makine };
  }

  const adim = (sira: number, makine: number, ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
  });
  const ac = async (isEmirleri: IsEmriGirdisi[]): Promise<{ id: number; adimlar: number[] }> => {
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId,
    }));
    return { id: r.uretimEmriId, adimlar: r.isEmriIdleri };
  };
  const op = kim.bind(null, 'operator');
  const sayim = (id: number, adet: number, isEmriId?: number) =>
    tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet }, isEmriId === undefined ? {} : { isEmriId }));
  // 327 a: ilk sağlam sayım kalite kararını bekler; akışı ölçen test ilk parçayı onaylar.
  const ilkParcaOnay = (id: number) => tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
  // Sabit eski rota revizyonunda; rota hazırlık uyarısı (UE-B13) bu dosyanın ölçtüğü sıra uyarısını örtmesin.
  let rotaCozucusu: HazirlikCozucusu | null = null;
  // 3948: operasyona özgü maddeler bu dosyanın ölçtüğü uyarıya karışmaz (kendi testi hazirlik-onerisi.test.ts).
  let ozguGeri: (() => void) | undefined;
  before(async () => {
    ozguGeri = operasyonaOzguCozuculeriKaldir();
    rotaCozucusu = hazirlikCozucusuKaydet('rota', null);
    ortam = await testVeritabaniKur('uretim_talimat_ie');
    // 4672: bilgi uyarıları kurulumda kapalı; bu dosya uyarı metinlerini sınar, hepsi açık.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme uyarı ayarı') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-' || u, 'true', id FROM k, unnest($1::text[]) u`, [OPERATOR_UYARILARI]);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.TALIMAT', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['operator2', 'operator'], ['operator3', 'operator']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TI-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TI-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ti-dnm-1', 'mamul', 'TI-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'ti-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { planPaylariCozucusu(null); sahaAtamasiCozucusu(null); hazirlikCozucusuKaydet('rota', rotaCozucusu); ozguGeri?.(); await ortam?.kaldir(); });

  const liste = (ad: string): Partial<IsEmriGirdisi> => ({ kontrolListesi: [
    { ad: `${ad} hazırla`, aciklama: null, asama: 'on_hazirlik', zorunlu: true },
    { ad: `${ad} ölç`, aciklama: null },
    { ad: `${ad} temizle`, aciklama: null, asama: 'bitis', zorunlu: true },
  ] });
  const adlar = (l: readonly Madde[]) => l.map((m) => `${m.ad}${m.tamam ? ' +' : ''}`);
  const oku = async (id: number, isEmriId?: number, ad = 'operator'): Promise<Madde[]> => {
    const c = await istek<{ adimlar: Madde[] } & Hata>(ad, 'GET', `/uretim-emirleri/${id}${isEmriId === undefined ? '' : `?isEmriId=${isEmriId}`}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.adimlar;
  };
  const isaretle = (id: number, adimId: number, isEmriId?: number, tamam = true, ad = 'operator') =>
    istek<{ adimlar: Madde[] } & Hata>(ad, 'POST', `/uretim-emirleri/${id}/adimlar/${adimId}/tamamla`, { tamam, ...(isEmriId === undefined ? {} : { isEmriId }) });
  const atla = (id: number, adimIdler: number[], isEmriId?: number, ad = 'operator') =>
    istek<Hata>(ad, 'POST', `/uretim-emirleri/${id}/talimat-atlama`, { eylem: 'bitir', adimIdler, ...(isEmriId === undefined ? {} : { isEmriId }) });
  const olaySayisi = async (isEmriId: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM emir_adimi_olayi x JOIN emir_adimi a ON a.id = x.adim_id WHERE a.is_emri_id = $1', [isEmriId]))!.n;
  const atlamaSayisi = async (isEmriId: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    'SELECT count(*)::int AS n FROM emir_adimi_talimat_atlama WHERE is_emri_id = $1', [isEmriId]))!.n;
  const baslat = (id: number, isEmriId: number, ad = 'operator') => tx((db) => emirBaslat(db, kim(ad), id, undefined, undefined, isEmriId));
  const tamamla = async (id: number, isEmriId: number): Promise<void> => {
    await sayim(id, 10, isEmriId);
    await ilkParcaOnay(id);
    await tx((db) => emirBitir(db, op(), id, undefined, undefined, isEmriId));
  };
  const ikiOperasyon = async (ek: Partial<IsEmriGirdisi> = {}) => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const { id, adimlar } = await ac([adim(1, a.makine, liste('A')), adim(2, b.makine, { ...liste('B'), ...ek })]);
    return { id, ie1: adimlar[0]!, ie2: adimlar[1]!, a, b };
  };
  const isMerkezi = async (ist: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT is_merkezi_id AS id FROM istasyon WHERE id = $1', [ist]))!.id;
  // Yetkinlik iş merkezi kapsamını genişletir: kişi yalnız verilen istasyonda yetkin bırakılır, sonra geri verilir.
  const yalniz = async <T>(ad: string, ist: number, is: () => Promise<T>): Promise<T> => {
    const kisi = kim(ad).id;
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisi, await isMerkezi(ist)]);
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1 AND istasyon_id <> $2', [kisi, ist]);
    try { return await is(); } finally {
      await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [kisi]);
      await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT $1, id FROM istasyon ON CONFLICT DO NOTHING', [kisi]);
    }
  };

  test('operasyon bitince kendi maddeleri işaretleriyle kalır, sonrakininki karışmaz; sonraki kendi iş emriyle işaretsiz gelir', async () => {
    const { id, ie1, ie2 } = await ikiOperasyon();
    await baslat(id, ie1);
    const [hazirla, olc, temizle] = await oku(id, ie1) as [Madde, Madde, Madde];
    for (const m of [hazirla, olc]) assert.equal((await isaretle(id, m.id, ie1)).durum, 200);
    await tamamla(id, ie1);
    assert.deepEqual(adlar(await oku(id, ie1)), ['A hazırla +', 'A ölç +', 'A temizle']);
    assert.deepEqual(adlar(await oku(id, ie2)), ['B hazırla', 'B ölç', 'B temizle']);
    // Emir iki operasyon arasında planlıdır; biten operasyonun "Bitince" maddesi yine işaretlenir ve geri alınır.
    const c = await isaretle(id, temizle.id, ie1);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(adlar(c.govde.adimlar), ['A hazırla +', 'A ölç +', 'A temizle +'], 'cevap da aynı operasyonun listesidir');
    assert.equal((await isaretle(id, temizle.id, ie1, false)).durum, 200);
    assert.deepEqual(adlar(await oku(id, ie1)), ['A hazırla +', 'A ölç +', 'A temizle']);
    // Başlamamış operasyonda yalnız ön hazırlık açıktır.
    const b = await oku(id, ie2);
    assert.equal((await isaretle(id, b[2]!.id, ie2)).govde.mesaj, ADIM_BASLAMAMIS);
    assert.equal((await isaretle(id, b[0]!.id, ie2)).durum, 200);
  });

  test('başka operasyonun maddesi işaretlenmez ve atlanamaz: hangisinin olduğu yazar, kayıt düşmez', async () => {
    const { id, ie1, ie2 } = await ikiOperasyon();
    await baslat(id, ie1);
    const a = await oku(id, ie1);
    const b = await oku(id, ie2);
    const ret = 'Bu madde OP 20 Adım 2 operasyonunun; o operasyonun ekranından işaretlenir.';
    const c = await isaretle(id, b[0]!.id, ie1);
    assert.deepEqual([c.durum, c.govde.mesaj], [409, ret]);
    for (const l of [[b[2]!.id], [a[2]!.id, b[2]!.id]]) {
      const y = await atla(id, l, ie1);
      assert.deepEqual([y.durum, y.govde.mesaj], [409, ret]);
    }
    assert.deepEqual([await olaySayisi(ie2), await atlamaSayisi(ie1), await atlamaSayisi(ie2)], [0, 0, 0]);
    assert.equal((await atla(id, [a[2]!.id], ie1)).durum, 200);
    assert.equal(await atlamaSayisi(ie1), 1);
    // Kaldırılmış madde hangi operasyonun olursa olsun yoktur.
    for (const m of [b[1]!, a[1]!]) await o().sahip.sorgu("INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay, zaman) VALUES ($1, $2, 'kaldir', now())", [m.id, yoneticiId]);
    for (const m of [b[1]!, a[1]!]) assert.equal((await isaretle(id, m.id, ie1)).govde.mesaj, ADIM_YOK);
    const { id: baskaEmir, ie1: baskaIe } = await ikiOperasyon();
    assert.equal((await isaretle(id, (await oku(baskaEmir, baskaIe))[0]!.id, ie1)).govde.mesaj, ADIM_YOK);
    assert.equal((await isaretle(id, a[0]!.id, baskaIe)).govde.mesaj, IS_EMRI_YOK);
    const yabanci = await istek<Hata>('operator', 'GET', `/uretim-emirleri/${id}?isEmriId=${baskaIe}`);
    assert.deepEqual([yabanci.durum, yabanci.govde.mesaj], [404, IS_EMRI_YOK]);
  });

  test('iki operasyon aynı anda: her ekran kendi maddesini görür, birindeki işaret ötekini değiştirmez', async () => {
    const { id, ie1, ie2 } = await ikiOperasyon({ bagimlilik: 'bagimsiz' });
    await baslat(id, ie1);
    // Emir başka operasyonla sürüyor diye başlamamış operasyonun üretim maddesi açılmaz.
    const b = await oku(id, ie2, 'operator2');
    assert.equal((await isaretle(id, b[1]!.id, ie2, true, 'operator2')).govde.mesaj, ADIM_BASLAMAMIS);
    await baslat(id, ie2, 'operator2');
    assert.equal((await isaretle(id, b[1]!.id, ie2, true, 'operator2')).durum, 200);
    assert.deepEqual(adlar(await oku(id, ie1)), ['A hazırla', 'A ölç', 'A temizle']);
    assert.deepEqual(adlar(await oku(id, ie2)), ['B hazırla', 'B ölç +', 'B temizle']);
    assert.equal((await isaretle(id, (await oku(id, ie1))[0]!.id, ie1)).durum, 200);
    assert.deepEqual(adlar(await oku(id, ie2)), ['B hazırla', 'B ölç +', 'B temizle']);
  });

  test('kapsam işaretlenen operasyonun istasyonundadır: yalnız kendi operasyonunu işaretler', async () => {
    const { id, ie1, ie2, a } = await ikiOperasyon();
    await baslat(id, ie1);
    await tamamla(id, ie1);
    const l1 = await oku(id, ie1);
    const l2 = await oku(id, ie2);
    await yalniz('operator2', a.ist, async () => {
      assert.equal((await isaretle(id, l1[2]!.id, ie1, true, 'operator2')).durum, 200);
      assert.equal((await atla(id, [l1[2]!.id], ie1, 'operator2')).durum, 200);
      assert.equal((await isaretle(id, l2[0]!.id, ie2, true, 'operator2')).govde.mesaj, KAPSAM_DISI);
      assert.equal((await atla(id, [l2[0]!.id], ie2, 'operator2')).govde.mesaj, KAPSAM_DISI);
    });
  });

  test('bölünmüş iş: payı başka istasyonda olan kısıtlı kişi başlamadan, çalışırken ve bitince işaretler; payı olmayan yazamaz', async () => {
    const { id, ie1, a, b } = await ikiOperasyon();
    const dis = await makineliIstasyon();
    const paylar: PlanPayi[] = [{ no: 1, adet: 6, makineId: a.makine, kisiId: null }, { no: 2, adet: 4, makineId: b.makine, kisiId: null }];
    planPaylariCozucusu(async (_db, idler) => new Map(idler.map((x) => [x, x === ie1 ? paylar : []])));
    try {
      const [hazirla, olc, temizle] = await oku(id, ie1) as [Madde, Madde, Madde];
      const kisitli = <T>(ist: number, is: () => Promise<T>) => yalniz('operator3', ist, is);
      assert.equal((await kisitli(b.ist, () => isaretle(id, hazirla.id, ie1, true, 'operator3'))).durum, 200, 'başlamadan');
      assert.equal((await kisitli(dis.ist, () => isaretle(id, hazirla.id, ie1, false, 'operator3'))).govde.mesaj, KAPSAM_DISI);
      await tx((db) => emirBaslat(db, kim('operator3'), id, [b.makine], undefined, ie1));
      assert.equal((await kisitli(b.ist, () => isaretle(id, olc.id, ie1, true, 'operator3'))).durum, 200, 'çalışırken');
      await tamamla(id, ie1);
      assert.equal((await kisitli(b.ist, () => isaretle(id, temizle.id, ie1, true, 'operator3'))).durum, 200, 'bitince');
    } finally { planPaylariCozucusu(null); }
  });

  test('başka istasyonun makinesine verilen operasyonda kapsam o makinenin istasyonundadır', async () => {
    const { id, ie1, a } = await ikiOperasyon();
    const c = await makineliIstasyon();
    sahaAtamasiCozucusu(async (_db, x) => (x === ie1 ? { tur: 'makine', id: c.makine, hedef: 'ORN', istasyonId: c.ist } : null));
    try {
      const l = await oku(id, ie1);
      assert.equal((await yalniz('operator3', c.ist, () => isaretle(id, l[0]!.id, ie1, true, 'operator3'))).durum, 200);
      assert.equal((await yalniz('operator3', a.ist, () => isaretle(id, l[0]!.id, ie1, false, 'operator3'))).govde.mesaj, KAPSAM_DISI);
    } finally { sahaAtamasiCozucusu(null); }
  });

  test('sonraki operasyon fasonken biten operasyonun maddesi yine işaretlenir', async () => {
    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    const a = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine, liste('A')),
      { ...adim(2, 0, liste('F')), kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 2 }]);
    await baslat(id, ie1!);
    await tamamla(id, ie1!);
    const l = await oku(id, ie1);
    const c = await isaretle(id, l[2]!.id, ie1);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(adlar(await oku(id, ie1)), ['A hazırla', 'A ölç', 'A temizle +']);
    // "Yine de bitir" kaydı bitişten sonra ulaşırsa da biten operasyona yazılır.
    assert.equal((await yalniz('operator2', a.ist, () => atla(id, [l[1]!.id], ie1, 'operator2'))).durum, 200);
    assert.equal(await atlamaSayisi(ie1!), 1);
    assert.deepEqual(adlar(await oku(id, ie2)), ['F hazırla', 'F ölç', 'F temizle'], 'fason operasyon da kendi maddesini okur');
  });

  test('talimatsız operasyonda liste boştur; iş emri göndermeyen istek emrin sıradaki operasyonunu kullanır', async () => {
    const { id, ie1, ie2 } = await ikiOperasyon({ kontrolListesi: [] });
    await baslat(id, ie1);
    assert.deepEqual(await oku(id, ie2), []);
    const l = await oku(id);
    assert.deepEqual(adlar(l), ['A hazırla', 'A ölç', 'A temizle']);
    assert.equal((await isaretle(id, l[0]!.id)).durum, 200);
    assert.equal((await atla(id, [l[2]!.id])).durum, 200);
    await tamamla(id, ie1);
    assert.deepEqual(await oku(id), []);
    assert.equal((await istek('operator', 'GET', `/uretim-emirleri/${id}?isEmriId=abc`)).durum, 400);
  });

  test('ayarı açılan operasyonun hazırlık maddesi açılır; yeniden açılan operasyonun maddesi işaretlenir', async () => {
    const { id, ie1 } = await ikiOperasyon();
    const a = await makineliIstasyon();
    const { id: ayarli, adimlar: [ie] } = await ac([adim(1, a.makine, { kontrolListesi: [{ ad: 'Kur', aciklama: null, asama: 'hazirlik' }] })]);
    const kur = (await oku(ayarli, ie))[0]!;
    assert.equal((await isaretle(ayarli, kur.id, ie)).govde.mesaj, HAZIRLIK_AYARSIZ);
    await tx((db) => emirAyar(db, op(), ayarli, undefined, ie));
    assert.equal((await isaretle(ayarli, kur.id, ie)).durum, 200);
    await baslat(id, ie1);
    await sayim(id, 4, ie1);
    await ilkParcaOnay(id);
    await tx((db) => emirBitir(db, op(), id, undefined, undefined, ie1));
    await tx((db) => bitisiGeriAl(db, op().id, id, ie1));
    const l = await oku(id, ie1);
    assert.equal((await isaretle(id, l[1]!.id, ie1)).durum, 200);
  });

  test('kişiye atanmış, istasyonu boş operasyonda kapsam kişinin kendi istasyonudur', async () => {
    const a = await makineliIstasyon();
    const c = await makineliIstasyon();
    const { id, adimlar: [, ie2] } = await ac([adim(1, a.makine, liste('A')), { ...adim(2, 0, liste('K')), kaynak: { tur: 'kisi', id: op().id } }]);
    const m = (await oku(id, ie2))[0]!;
    await yalniz('operator3', c.ist, async () => {
      assert.equal((await isaretle(id, m.id, ie2, true, 'operator3')).govde.mesaj, KAPSAM_DISI, 'ataması yoksa emrin istasyonu');
      await o().sahip.sorgu('INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE, 100)', [c.ist, kim('operator3').id]);
      assert.equal((await isaretle(id, m.id, ie2, true, 'operator3')).durum, 200);
    });
  });

  test('SmartES emrinde yalnız SmartES satırına bağlı operasyonun maddesi kapalıdır', async () => {
    const a = await makineliIstasyon();
    const { id, bagli, bagsiz } = await tx((db) => smartesYazariyla(db, async () => {
      const emir = (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, acilis_kaynagi, smartes_no, malzeme_no)
         VALUES ('ORN-P', 'ORN parça', 5, $1, $2, 'smartes', 'ORN-TMI-5428', $3) RETURNING id`, [a.ist, yoneticiId, urunNo]))!.id;
      const isEmri = async (sira: number, smartesId: number | null) => (await db.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, istasyon_id, operasyon_tipi_id, smartes_id)
         VALUES ($1, $2, $3, 'ORN adım', $4, $5, $6) RETURNING id`, [emir, sira, sira * 10, a.ist, tipId, smartesId]))!.id;
      const l = { id: emir, bagli: await isEmri(1, 5428001), bagsiz: await isEmri(2, null) };
      for (const [sira, ie] of [[1, l.bagli], [1, l.bagsiz]] as const) await adimEkle(db, emir, sira, 'ORN madde', null, ie, 'on_hazirlik');
      return l;
    }));
    const [m1, m2] = [(await oku(id, bagli))[0]!, (await oku(id, bagsiz))[0]!];
    assert.equal((await isaretle(id, m1.id, bagli)).govde.mesaj, SMARTES_EMRI_ILETISI);
    assert.equal((await atla(id, [m1.id], bagli)).govde.mesaj, SMARTES_EMRI_ILETISI);
    assert.equal((await isaretle(id, m2.id, bagsiz)).durum, 200);
    assert.equal((await atla(id, [m2.id], bagsiz)).durum, 200);
  });

  test('partilere bölünen emirde her partinin operasyonu kendi maddesini taşır', async () => {
    const { id } = await ikiOperasyon();
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    await tx((db) => partilereDagit(db, kim('planlama_proje'), id, { surum, partiler: [{ adet: 6 }, { adet: 4 }] }));
    const isler = await o().sahip.sorgu<{ id: number; emir: number }>(
      'SELECT i.id, i.uretim_emri_id AS emir FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.ust_emir_id = $1 ORDER BY i.uretim_emri_id, i.sira', [id]);
    assert.equal(isler.length, 4);
    const [p1, p2, q1] = isler as [typeof isler[0], typeof isler[0], typeof isler[0]];
    assert.deepEqual(adlar(await oku(p1.emir, p2.id)), ['B hazırla', 'B ölç', 'B temizle']);
    const m = (await oku(p1.emir, p1.id))[0]!;
    assert.equal((await isaretle(p1.emir, m.id, p1.id)).durum, 200);
    assert.deepEqual(adlar(await oku(p1.emir, p1.id)), ['A hazırla +', 'A ölç', 'A temizle']);
    assert.deepEqual(adlar(await oku(q1.emir, q1.id)), ['A hazırla', 'A ölç', 'A temizle']);
    assert.equal((await isaretle(q1.emir, m.id, q1.id)).govde.mesaj, ADIM_YOK);
  });

  test('izin operasyonun durumundan, kapanmış emirde emrin durumundan', () => {
    assert.deepEqual((['bekliyor', 'calisiyor', 'tamam', 'iptal'] as const).map((d) => [talimatDurumu('planli', d), talimatDurumu('basladi', d), talimatDurumu('bitti', d)]), [
      ['planli', 'planli', 'bitti'], ['basladi', 'basladi', 'bitti'], ['basladi', 'basladi', 'bitti'], ['iptal', 'iptal', 'bitti'],
    ]);
  });
});
