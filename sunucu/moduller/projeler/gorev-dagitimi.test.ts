import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { DagitCevabi, DagitilmamisCevabi, DagitimCevabi, GorevAyrintisiCevabi, RolSecenekleriCevabi, SablonListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { hazirlikHedefCozucusuKaydet } from './dagitim.ts';
import { SABLON_DAGITILMADI, hazirlikGorevleriAc } from './hazirlik-gorevleri.ts';
import { kabulSuresiDolanlariDusur } from './servis.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Kisi { cerez: string; id: number }

// Görevin emri yabancı anahtarsızdır; çözücü sahte emir verir (Üretim Emirleri'nin gerçek bağı kendi testindedir).
const EMIR = 990301;

describe('3458 dilim 2 Görevleri dağıt (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kisi;
  let planlama: Kisi;
  let kalite: Kisi;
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
  async function girisYap(rolKodu: string | null, yonetenId: number | null): Promise<Kisi> {
    const kullaniciAdi = `gdt-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null && yonetenId !== null) {
        await rolAta(db, yonetenId, yeni, rolId(rolKodu));
        await rolAl(db, yonetenId, yeni, rolId('yonetici'));
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (k: Kisi, yol: string, govde: unknown = {}): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: k.cerez, 'istek-kimligi': randomUUID() } });
  const oku = (k: Kisi, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: k.cerez } });

  async function projeAc(): Promise<number> {
    const s = await vt().tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, durum, baslangic, bitis, olusturan_id) VALUES ($1, 'Deneme dağıtım projesi', 'aktif', '2026-12-01', '2026-12-31', $2) RETURNING id",
      [`GD.${(sayac += 1)}`, yonetici.id],
    );
    return s?.id ?? 0;
  }
  async function sablonAc(ad: string, varsayilan: boolean): Promise<{ id: number; kalemler: { id: number; ad: string }[] }> {
    const c = await gonder(yonetici, '/projeler/sablonlar', {
      ad, varsayilan, etkin: true, kalemler: [
        { ad: 'Fikstür tasarımı', dayanak: 'baslangic', gun: 0, sureGun: 3, yapanRolId: rolId('kalite'), adimlar: ['Çizimi oku', 'Taslak çiz'], kanitZorunlu: true },
        { ad: 'İlk parça ölçümü', dayanak: 'baslangic', gun: 3, sureGun: 2, yapanRolId: rolId('kalite'), oncekiSira: 0 },
        { ad: 'Boru kesimi', dayanak: 'baslangic', gun: 0, sureGun: 1, yapanRolId: rolId('kalite') },
        { ad: 'CNC programı', dayanak: 'baslangic', gun: 0, sureGun: 2, yapanRolId: rolId('kalite'), hazirlikMaddesi: 'cnc', adimlar: ['Program yaz'] },
      ],
    });
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === ad);
    if (!s) throw new Error('şablon yok');
    return { id: s.id, kalemler: s.kalemler.map((k) => ({ id: k.id, ad: k.ad })) };
  }
  const gorevler = (projeId: number) => vt().sorgu<{ id: number; ad: string; sorumlu_kisi_id: number | null; yapan_rol_id: number | null; plan_bitis: string; kanit_zorunlu: boolean; onceki_gorev_id: number | null; hazirlik_maddesi: string | null }>(
    'SELECT id, ad, sorumlu_kisi_id, yapan_rol_id, plan_bitis::text AS plan_bitis, kanit_zorunlu, onceki_gorev_id, hazirlik_maddesi FROM projeler_gorev WHERE proje_id = $1 ORDER BY id', [projeId]);

  before(async () => {
    ortam = await testVeritabaniKur('gorev_dagitimi');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const r of await ortam.vt.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')) rol.set(r.kod, r.id);
    yonetici = await girisYap(null, null);
    planlama = await girisYap('planlama_proje', yonetici.id);
    kalite = await girisYap('kalite', yonetici.id);
    hazirlikHedefCozucusuKaydet(async (_db, projeId) => ({
      hedefler: projeId === hedefProjesi ? [{ hedef: { emriId: EMIR, emirNo: 'ORN-UE-1', isEmirleri: [{ id: 990311, opNo: 10 }, { id: 990312, opNo: 20 }] }, tarih: { baslangic: '2026-12-02', bitis: '2026-12-20' } }] : [],
      maddeler: new Map([['cnc', { ad: 'CNC kurulumu', isEmriDuzeyi: true }]]),
    }));
  });
  after(async () => { hazirlikHedefCozucusuKaydet(null); await app?.close(); await ortam?.kaldir(); });
  let hedefProjesi = 0;

  test('şablon kalemi adımları ve kanıt zorunluluğunu taşır; önizleme yazmaz, varsayılanı seçili getirir, hazırlıkta doğacak görevi sayar', async () => {
    const s = await sablonAc('Yeni parça başlangıcı', true);
    const liste = (await oku(yonetici, '/projeler/sablonlar/liste')).json<SablonListesiCevabi>().sablonlar.find((x) => x.id === s.id);
    assert.deepEqual(liste?.kalemler.map((k) => [k.adimlar.length, k.kanitZorunlu]), [[2, true], [0, false], [0, false], [1, false]]);
    hedefProjesi = await projeAc();
    const bekleyen = (await oku(planlama, '/projeler/dagitim/bekleyenler')).json<DagitilmamisCevabi>().projeler;
    assert.ok(bekleyen.some((p) => p.id === hedefProjesi), 'dağıtılmamış proje şeritte');
    const c = await oku(planlama, `/projeler/${hedefProjesi}/dagitim`);
    assert.equal(c.statusCode, 200, c.body);
    const o = c.json<DagitimCevabi>();
    assert.deepEqual([o.sablonId, o.dagitildi, o.emirSayisi], [s.id, false, 1]);
    assert.deepEqual(o.satirlar.map((x) => [x.ad, x.planBaslangic, x.planBitis, x.dogacak]), [
      ['Fikstür tasarımı', '2026-12-01', '2026-12-03', 1], ['İlk parça ölçümü', '2026-12-04', '2026-12-05', 1], ['Boru kesimi', '2026-12-01', '2026-12-01', 1],
      ['CNC programı', '2026-12-01', '2026-12-02', 2],
    ]);
    assert.equal(o.satirlar[3]?.hazirlikAd, 'CNC kurulumu');
    assert.equal((await gorevler(hedefProjesi)).length, 0, 'önizleme görev açmaz');
    assert.equal((await oku(kalite, `/projeler/${hedefProjesi}/dagitim`)).statusCode, 403, 'görev yazmayan dağıtımı görmez');
  });

  test('dağıt: düzenlenen satırla proje görevi adım ve kanıtıyla açılır; dışarıda kalan açılmaz, öncülü boş; hazırlık iş emri başına; özel görev; ikinci kez 409', async () => {
    const o = (await oku(planlama, `/projeler/${hedefProjesi}/dagitim`)).json<DagitimCevabi>();
    const [fikstur, olcum, boru, cnc] = o.satirlar;
    if (!fikstur || !olcum || !boru || !cnc) throw new Error('satır yok');
    const satir = (x: typeof fikstur, ek: Record<string, unknown> = {}) => ({
      kalemId: x.kalemId, dahil: true, yapanKisiId: x.yapanKisiId, yapanRolId: x.yapanRolId, kontrolKisiId: x.kontrolKisiId,
      kontrolRolId: x.kontrolRolId, planBitis: x.planBitis, kanitZorunlu: x.kanitZorunlu, ...ek,
    });
    const govde = {
      sablonId: o.sablonId,
      satirlar: [
        satir(fikstur, { dahil: false }),
        satir(olcum, { yapanKisiId: kalite.id, yapanRolId: null, planBitis: '2026-12-10', kanitZorunlu: true }),
        satir(boru),
        satir(cnc, { yapanKisiId: kalite.id, yapanRolId: null, kontrolKisiId: planlama.id, kanitZorunlu: true }),
      ],
      ozel: [{ ad: 'Müşteri ile ön görüşme', yapanKisiId: null, yapanRolId: rolId('planlama_proje'), kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-04', kanitZorunlu: false }],
    };
    assert.equal((await gonder(kalite, `/projeler/${hedefProjesi}/dagit`, govde)).statusCode, 403);
    const c = await gonder(planlama, `/projeler/${hedefProjesi}/dagit`, govde);
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json<DagitCevabi>(), { projeGorevi: 3, hazirlikGorevi: 2 });
    const g = await gorevler(hedefProjesi);
    const bul = (ad: string) => g.find((x) => x.ad.startsWith(ad));
    assert.equal(bul('Fikstür'), undefined, 'dışarıda kalan satır açılmaz');
    assert.deepEqual([bul('İlk parça')?.sorumlu_kisi_id, bul('İlk parça')?.plan_bitis, bul('İlk parça')?.kanit_zorunlu, bul('İlk parça')?.onceki_gorev_id],
      [kalite.id, '2026-12-10', true, null], 'düzen uygulanır; öncülü dışarıda kaldığı için boş');
    assert.equal(bul('Müşteri')?.yapan_rol_id, rolId('planlama_proje'));
    const hazirlik = g.filter((x) => x.hazirlik_maddesi === 'cnc');
    assert.equal(hazirlik.length, 2, 'iş emri başına');
    assert.ok(hazirlik.every((x) => x.sorumlu_kisi_id === kalite.id && x.kanit_zorunlu), 'hazırlık görevi dağıtılan atama ve kanıtla');
    const ayrinti = (await oku(kalite, `/projeler/gorevler/${hazirlik[0]?.id ?? 0}/ayrinti`)).json<GorevAyrintisiCevabi>();
    assert.deepEqual(ayrinti.adimlar.map((a) => a.ad), ['Program yaz'], 'kalemin adımları hazırlık görevine geçer');
    const don = await vt().tek<{ kalemler: { ad: string; yapanKisiId: number | null; kanitZorunlu: boolean }[] }>('SELECT kalemler FROM projeler_proje_sablonu WHERE proje_id = $1', [hedefProjesi]);
    assert.deepEqual(don?.kalemler.map((k) => [k.ad, k.yapanKisiId, k.kanitZorunlu]), [
      ['İlk parça ölçümü', kalite.id, true], ['Boru kesimi', null, false], ['CNC programı', kalite.id, true],
    ], 'düzenlenen satırlar donar, dışarıda kalan donmaz');

    const tekrar = await gonder(planlama, `/projeler/${hedefProjesi}/dagit`, { sablonId: o.sablonId });
    assert.equal(tekrar.statusCode, 409, tekrar.body);
    const sonra = (await oku(planlama, `/projeler/${hedefProjesi}/dagitim`)).json<DagitimCevabi>();
    assert.equal(sonra.dagitildi, true);
    assert.equal(sonra.sablonlar.find((x) => x.id === o.sablonId)?.dagitildi, true);
    assert.equal(sonra.sablonId, null, 'dağıtılmış varsayılan yeniden önerilmez');
    assert.ok(!(await oku(planlama, '/projeler/dagitim/bekleyenler')).json<DagitilmamisCevabi>().projeler.some((p) => p.id === hedefProjesi));
    const zil = await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'projeler.gorev-atandi'", [kalite.id]);
    assert.ok((zil?.n ?? 0) >= 1, 'atanan kişiye bildirim');
  });

  test('4205 D4: hazırlık kalemi SOP dayanağıyla APQP SOP tarihinden sayar (emrin tarihinden değil)', async () => {
    const p = await projeAc();
    await vt().sorgu("INSERT INTO projeler_apqp (proje_id, seviye, acan_id, sop_tarihi, ppap_sunum_tarihi) VALUES ($1, 3, $2, '2027-03-30', NULL)", [p, yonetici.id]);
    const c = await gonder(yonetici, '/projeler/sablonlar', { ad: 'ORN SOP hazırlık', varsayilan: false, etkin: true, kalemler: [
      { ad: 'Seri CNC programı', dayanak: 'sop', gun: -5, sureGun: 2, yapanRolId: rolId('kalite'), hazirlikMaddesi: 'cnc', adimlar: ['Program yaz'] },
      { ad: 'PPAP hazırlığı', dayanak: 'ppap', gun: -1, sureGun: 1, yapanRolId: rolId('kalite') },
    ] });
    assert.equal(c.statusCode, 200, c.body);
    const sb = c.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === 'ORN SOP hazırlık');
    assert.equal((await gonder(planlama, `/projeler/${String(p)}/dagit`, { sablonId: sb?.id })).statusCode, 200);
    const r = await vt().tx((db) => hazirlikGorevleriAc(db, yonetici.id, {
      projeId: p, sablonId: null, hedefler: [{ emriId: EMIR + 40, emirNo: 'ORN-UE-40', isEmirleri: [] }],
      maddeler: new Map([['cnc', { ad: 'CNC kurulumu', isEmriDuzeyi: true }]]), tarih: { baslangic: '2027-01-10', bitis: '2027-02-10' },
    }));
    assert.equal(r.eklenen, 1);
    const g = await vt().sorgu<{ ad: string; plan_baslangic: string; plan_bitis: string }>(
      'SELECT ad, plan_baslangic::text, plan_bitis::text FROM projeler_gorev WHERE proje_id = $1 ORDER BY ad', [p]);
    // PPAP tarihi yok: PPAP dayanağı SOP'tan sayar.
    assert.deepEqual(g.map((x) => [x.ad, x.plan_baslangic, x.plan_bitis]), [['PPAP hazırlığı', '2027-03-29', '2027-03-29'], ['Seri CNC programı · ORN-UE-40', '2027-03-25', '2027-03-26']]);
  });

  test('sonra gelen emirde hazırlık görevi dağıtılan hâliyle doğar; dağıtılmamış şablon hazırlık ekranından açılmaz (Risk K2)', async () => {
    const yeniEmir = { emriId: EMIR + 1, emirNo: 'ORN-UE-2', isEmirleri: [] };
    const r = await vt().tx((db) => hazirlikGorevleriAc(db, yonetici.id, {
      projeId: hedefProjesi, sablonId: null, hedefler: [yeniEmir], maddeler: new Map([['cnc', { ad: 'CNC kurulumu', isEmriDuzeyi: true }]]), tarih: { baslangic: null, bitis: null },
    }));
    assert.equal(r.eklenen, 1);
    const g = await vt().tek<{ sorumlu_kisi_id: number | null; kanit_zorunlu: boolean }>('SELECT sorumlu_kisi_id, kanit_zorunlu FROM projeler_gorev WHERE hazirlik_emri_id = $1', [EMIR + 1]);
    assert.deepEqual([g?.sorumlu_kisi_id, g?.kanit_zorunlu], [kalite.id, true]);

    const baska = await sablonAc('Tekrar sipariş', false);
    const ac = (deneme: boolean) => vt().tx((db) => hazirlikGorevleriAc(db, yonetici.id, {
      projeId: hedefProjesi, sablonId: baska.id, hedefler: [{ emriId: EMIR + 2, emirNo: 'ORN-UE-3', isEmirleri: [] }],
      maddeler: new Map([['cnc', { ad: 'CNC kurulumu', isEmriDuzeyi: true }]]), tarih: { baslangic: null, bitis: null },
    }, deneme));
    assert.equal((await ac(true)).plan.length, 1, 'deneme dağıtılmamış şablonu önizler');
    await assert.rejects(ac(false), (h: Error) => h.message === SABLON_DAGITILMADI);
  });

  test('Risk K1: yedek kontrollü satırda kontrol kaldırılınca yedek de düşer; proje görevi açılır, sonra gelen emirde hazırlık görevi doğar', async () => {
    const p = await projeAc();
    const c = await gonder(yonetici, '/projeler/sablonlar', {
      ad: 'Yedekli', varsayilan: false, etkin: true, kalemler: [
        { ad: 'Kontrollü iş', dayanak: 'baslangic', gun: 0, sureGun: 1, yapanRolId: rolId('kalite'), kontrolRolId: rolId('planlama_proje'), yedekKontrolKisiId: yonetici.id },
        { ad: 'Kontrollü CNC', dayanak: 'baslangic', gun: 0, sureGun: 1, yapanRolId: rolId('kalite'), kontrolRolId: rolId('planlama_proje'), yedekKontrolKisiId: yonetici.id, hazirlikMaddesi: 'cnc' },
      ],
    });
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === 'Yedekli')!;
    const satirlar = s.kalemler.map((k) => ({
      kalemId: k.id, dahil: true, yapanKisiId: null, yapanRolId: rolId('kalite'), kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-03', kanitZorunlu: false,
    }));
    const hepsiDisarida = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: s.id, satirlar: satirlar.map((x) => ({ ...x, dahil: false })) });
    assert.equal(hepsiDisarida.statusCode, 400, 'bütün satırlar dışarıda ve özel görev yokken dağıtılmaz (şablon dağıtılmış sayılmaz)');
    const yabanci = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: s.id, satirlar: [{ ...satirlar[0]!, kalemId: 2147483000 }] });
    assert.equal(yabanci.statusCode, 400, 'şablonda olmayan satır');
    assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM projeler_proje_sablonu WHERE proje_id = $1', [p]))?.n, 0);
    const d = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: s.id, satirlar });
    assert.equal(d.statusCode, 200, d.body);
    const yedek = await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM projeler_gorev WHERE proje_id = $1 AND yedek_kontrol_kisi_id IS NOT NULL', [p]);
    assert.equal(yedek?.n, 0);
    const r = await vt().tx((db) => hazirlikGorevleriAc(db, yonetici.id, {
      projeId: p, sablonId: null, hedefler: [{ emriId: EMIR + 9, emirNo: 'ORN-UE-9', isEmirleri: [] }],
      maddeler: new Map([['cnc', { ad: 'CNC kurulumu', isEmriDuzeyi: true }]]), tarih: { baslangic: null, bitis: null },
    }));
    assert.equal(r.eklenen, 1, 'donan satır emir açılışını durdurmaz');
  });

  test('şablonsuz yalnız özel görevle dağıtılır; boş dağıtım 400; kapalı projede 400', async () => {
    const p = await projeAc();
    assert.equal((await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: null })).statusCode, 400);
    const c = await gonder(planlama, `/projeler/${p}/dagit`, {
      sablonId: null, ozel: [{ ad: 'Tek görev', yapanKisiId: kalite.id, yapanRolId: null, kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-05', kanitZorunlu: false }],
    });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json<DagitCevabi>(), { projeGorevi: 1, hazirlikGorevi: 0 });
    await vt().sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE id = $1", [p]);
    assert.equal((await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: null, ozel: [{ ad: 'Geç', yapanKisiId: null, yapanRolId: null, kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-05', kanitZorunlu: false }] })).statusCode, 400);
  });

  // 4141 a: rol ile o rolden kişi birlikte seçilir. Görev kişiye gider, rol üstlenilen rol olarak kalır; kişi geri çevirince görev
  // rolün havuzuna düşer. Kontrol eden kişi seçiliyse kontrol rolü göreve yazılmaz. Rolde olmayan kişi şablonda ve dağıtımda 400.
  test('4141 a: rol + kişi şablonu görevi kişiye verir; geri çevirince rol havuzuna düşer; rolde olmayan kişi reddedilir', async () => {
    const kalem = (yapanKisiId: number, kontrolKisiId: number | null) => ({
      ad: 'Rol ve kişi', dayanak: 'baslangic', gun: 0, sureGun: 2, yapanRolId: rolId('kalite'), yapanKisiId, kontrolRolId: rolId('planlama_proje'), kontrolKisiId,
    });
    const red = await gonder(yonetici, '/projeler/sablonlar', { ad: 'Rolde olmayan', varsayilan: false, etkin: true, kalemler: [kalem(planlama.id, null)] });
    assert.equal(red.statusCode, 400, red.body);
    assert.match(red.body, /seçilen rolde değil/);
    const kontrolRed = await gonder(yonetici, '/projeler/sablonlar', { ad: 'Kontrol rolde değil', varsayilan: false, etkin: true, kalemler: [kalem(kalite.id, kalite.id)] });
    assert.equal(kontrolRed.statusCode, 400, kontrolRed.body);
    const c = await gonder(yonetici, '/projeler/sablonlar', { ad: 'Rol ve kişi', varsayilan: false, etkin: true, kalemler: [kalem(kalite.id, planlama.id)] });
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === 'Rol ve kişi');
    assert.deepEqual([s?.kalemler[0]?.yapanRolId, s?.kalemler[0]?.yapanKisiId], [rolId('kalite'), kalite.id], 'şablonda ikisi birlikte durur');
    const p = await projeAc();
    const dagit = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: s?.id });
    assert.equal(dagit.statusCode, 200, dagit.body);
    const g = await vt().tek<{ id: number; sorumlu_kisi_id: number | null; yapan_rol_id: number | null; ustlenilen_rol_id: number | null; kontrol_kisi_id: number | null; kontrol_rol_id: number | null; surum: number }>(
      'SELECT id, sorumlu_kisi_id, yapan_rol_id, ustlenilen_rol_id, kontrol_kisi_id, kontrol_rol_id, surum FROM projeler_gorev WHERE proje_id = $1', [p]);
    assert.deepEqual([g?.sorumlu_kisi_id, g?.yapan_rol_id, g?.ustlenilen_rol_id, g?.kontrol_kisi_id, g?.kontrol_rol_id],
      [kalite.id, null, rolId('kalite'), planlama.id, null]);
    const cevir = await gonder(kalite, `/projeler/gorevler/${g?.id ?? 0}/geri-cevir`, { gerekce: 'Bu hafta yoğunum', surum: g?.surum });
    assert.equal(cevir.statusCode, 200, cevir.body);
    const sonra = await vt().tek<{ sorumlu_kisi_id: number | null; yapan_rol_id: number | null }>('SELECT sorumlu_kisi_id, yapan_rol_id FROM projeler_gorev WHERE id = $1', [g?.id ?? 0]);
    assert.deepEqual([sonra?.sorumlu_kisi_id, sonra?.yapan_rol_id], [null, rolId('kalite')], 'geri çevrilen görev rol havuzunda');
    // Dağıtım ekranında da rolde olmayan kişi reddedilir.
    const p2 = await projeAc();
    const ozelRed = await gonder(planlama, `/projeler/${p2}/dagit`, { sablonId: null, ozel: [{ ad: 'Özel', yapanKisiId: planlama.id, yapanRolId: rolId('kalite'), kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-05', kanitZorunlu: false }] });
    assert.equal(ozelRed.statusCode, 400, ozelRed.body);
  });

  // 4141 a (Test1 bakışı): rol + kişi üç yolda da (şablon satırı, özel görev, hazırlık görevi) aynı eşlenir ve yalnız kişiye bildirim
  // gider; rol seçenekleri rolün kişilerini taşır; rolde olmayan kişi düzenlemede ve dağıtım satırında da 400.
  test('4141 a: rol + kişi şablon, özel ve hazırlık görevinde kişiye gider, role bildirim gitmez; rol seçenekleri ve red yolları', async () => {
    const kalite2 = await girisYap('kalite', yonetici.id);
    const roller = (await oku(planlama, '/projeler/rol-secenekleri')).json<RolSecenekleriCevabi>().roller;
    const kaliteRolu = roller.find((r) => r.id === rolId('kalite'));
    assert.ok(kaliteRolu?.kisiler.includes(kalite.id) === true && kaliteRolu.kisiler.includes(kalite2.id), 'rol seçeneği rolün kişilerini taşır');
    assert.ok(kaliteRolu?.kisiler.includes(planlama.id) === false, 'rolde olmayan kişi listede yok');

    const kalem = (ad: string, yapanKisiId: number, ek: Record<string, unknown> = {}) => ({
      ad, dayanak: 'baslangic', gun: 0, sureGun: 2, yapanRolId: rolId('kalite'), yapanKisiId, kontrolRolId: null, kontrolKisiId: null, ...ek,
    });
    const c = await gonder(yonetici, '/projeler/sablonlar', {
      ad: 'Üç yol', varsayilan: false, etkin: true, kalemler: [kalem('Proje işi', kalite.id), kalem('Hazırlık işi', kalite.id, { hazirlikMaddesi: 'cnc' })],
    });
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === 'Üç yol')!;
    const duzenRed = await gonder(yonetici, `/projeler/sablonlar/${s.id}/guncelle`, {
      ad: s.ad, varsayilan: false, etkin: true, surum: s.surum, kalemler: [kalem('Proje işi', planlama.id), kalem('Hazırlık işi', kalite.id, { hazirlikMaddesi: 'cnc' })],
    });
    assert.equal(duzenRed.statusCode, 400, duzenRed.body);
    assert.match(duzenRed.body, /seçilen rolde değil/);

    const p = await projeAc();
    const satirlar = s.kalemler.map((k) => ({
      kalemId: k.id, dahil: true, yapanKisiId: kalite.id, yapanRolId: rolId('kalite'), kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-05', kanitZorunlu: false,
    }));
    const satirRed = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: s.id, satirlar: satirlar.map((x, i) => (i === 0 ? { ...x, yapanKisiId: planlama.id } : x)) });
    assert.equal(satirRed.statusCode, 400, satirRed.body);
    assert.match(satirRed.body, /seçilen rolde değil/);
    const d = await gonder(planlama, `/projeler/${p}/dagit`, {
      sablonId: s.id, satirlar,
      ozel: [{ ad: 'Özel iş', yapanKisiId: kalite.id, yapanRolId: rolId('kalite'), kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-05', kanitZorunlu: false }],
    });
    assert.equal(d.statusCode, 200, d.body);
    await vt().tx((db) => hazirlikGorevleriAc(db, yonetici.id, {
      projeId: p, sablonId: null, hedefler: [{ emriId: EMIR + 41, emirNo: 'ORN-UE-41', isEmirleri: [] }],
      maddeler: new Map([['cnc', { ad: 'CNC kurulumu', isEmriDuzeyi: true }]]), tarih: { baslangic: null, bitis: null },
    }));
    const g = await vt().sorgu<{ ad: string; sorumlu_kisi_id: number | null; yapan_rol_id: number | null; ustlenilen_rol_id: number | null }>(
      'SELECT ad, sorumlu_kisi_id, yapan_rol_id, ustlenilen_rol_id FROM projeler_gorev WHERE proje_id = $1', [p]);
    // Sıra veritabanı harmanlamasına bağlı olmasın: görev adının ilk sözcüğüyle eşlenir.
    assert.deepEqual(Object.fromEntries(g.map((x) => [x.ad.split(' ')[0], [x.sorumlu_kisi_id, x.yapan_rol_id, x.ustlenilen_rol_id]])), {
      Hazırlık: [kalite.id, null, rolId('kalite')], Proje: [kalite.id, null, rolId('kalite')], Özel: [kalite.id, null, rolId('kalite')],
    }, 'üç yolda da görev kişide, rol üstlenilen rol');
    const zil = async (kisiId: number) => (await vt().tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'projeler.gorev-atandi'", [kisiId]))?.n ?? -1;
    assert.equal(await zil(kalite2.id), 0, 'kişi seçiliyken roldeki diğer kişiye atama bildirimi gitmez');
    assert.ok((await zil(kalite.id)) >= 1, 'seçilen kişiye gider');
  });

  // 4141-2 (kabul süresi kartı a): rol + kişi görevinde kişi süre içinde başlatmazsa görev rolün havuzuna düşer; geçmişe 'sure' yazılır,
  // roldekilere bildirim gider. Süre yalnız rol + kişi birlikteyken verilir; Başla süreyi kapatır.
  test('4141-2: kabul süresi dolan görev rolün havuzuna düşer, geçmişe yazılır, role bildirim gider; Başla süreyi kapatır', async () => {
    const kalite3 = await girisYap('kalite', yonetici.id);
    const kalem = (ad: string, ek: Record<string, unknown> = {}) => ({
      ad, dayanak: 'baslangic', gun: 0, sureGun: 2, yapanRolId: rolId('kalite'), yapanKisiId: kalite.id, kabulGun: 3, ...ek,
    });
    const sablon = (ad: string, kalemler: unknown[]) => gonder(yonetici, '/projeler/sablonlar', { ad, varsayilan: false, etkin: true, kalemler });
    const rolsuz = await sablon('Rolsüz süre', [kalem('Kişi işi', { yapanRolId: null })]);
    assert.equal(rolsuz.statusCode, 400, rolsuz.body);
    assert.match(rolsuz.body, /Kabul süresi yalnız rol ve o rolden kişi/);
    assert.equal((await sablon('Uzun süre', [kalem('Uzun', { kabulGun: 31 })])).statusCode, 400, '30 günden uzun süre');
    const c = await sablon('Kabul süreli', [kalem('Süreli iş'), kalem('Süreli hazırlık', { hazirlikMaddesi: 'cnc', kabulGun: 5 })]);
    assert.equal(c.statusCode, 200, c.body);
    const s = c.json<SablonListesiCevabi>().sablonlar.find((x) => x.ad === 'Kabul süreli')!;
    assert.deepEqual(s.kalemler.map((k) => k.kabulGun), [3, 5], 'şablonda süre durur');

    const p = await projeAc();
    const dagitim = (await oku(planlama, `/projeler/${p}/dagitim?sablonId=${s.id}`)).json<DagitimCevabi>();
    assert.deepEqual(dagitim.satirlar.map((x) => x.kabulGun), [3, 5], 'dağıt ekranına süre gelir');
    const satirlar = s.kalemler.map((k) => ({
      kalemId: k.id, dahil: true, yapanKisiId: kalite.id, yapanRolId: rolId('kalite'), kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-05', kanitZorunlu: false, kabulGun: k.kabulGun,
    }));
    const ozel = { ad: 'Süreli özel', yapanKisiId: kalite.id, yapanRolId: rolId('kalite'), kontrolKisiId: null, kontrolRolId: null, planBitis: '2026-12-05', kanitZorunlu: false, kabulGun: 2 };
    const satirRed = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: s.id, satirlar: satirlar.map((x, i) => (i === 0 ? { ...x, yapanRolId: null } : x)) });
    assert.equal(satirRed.statusCode, 400, 'rolsüz satırda süre 400');
    const d = await gonder(planlama, `/projeler/${p}/dagit`, { sablonId: s.id, satirlar: satirlar.map((x, i) => (i === 0 ? { ...x, kabulGun: 4 } : x)), ozel: [ozel] });
    assert.equal(d.statusCode, 200, d.body);
    await vt().tx((db) => hazirlikGorevleriAc(db, yonetici.id, {
      projeId: p, sablonId: null, hedefler: [{ emriId: EMIR + 42, emirNo: 'ORN-UE-42', isEmirleri: [] }],
      maddeler: new Map([['cnc', { ad: 'CNC kurulumu', isEmriDuzeyi: true }]]), tarih: { baslangic: null, bitis: null },
    }));
    const gorevler2 = await vt().sorgu<{ id: number; ad: string; gun: number | null; surum: number }>(
      'SELECT id, ad, kabul_son - current_date AS gun, surum FROM projeler_gorev WHERE proje_id = $1 ORDER BY id', [p]);
    const bul = (ad: string) => gorevler2.find((x) => x.ad.startsWith(ad))!;
    assert.deepEqual([bul('Süreli iş').gun, bul('Süreli özel').gun, bul('Süreli hazırlık').gun], [4, 2, 5], 'dağıtta değiştirilen süre, özel ve hazırlık görevi');
    const ayrinti = (await oku(kalite, `/projeler/gorevler/${bul('Süreli iş').id}/ayrinti`)).json<GorevAyrintisiCevabi>();
    assert.equal(ayrinti.gorev.kabulSon !== null, true, 'ayrıntıda son gün');

    const basla = await gonder(kalite, `/projeler/gorevler/${bul('Süreli özel').id}/basla`, { surum: bul('Süreli özel').surum });
    assert.equal(basla.statusCode, 200, basla.body);
    assert.equal((await vt().tek<{ k: string | null }>('SELECT kabul_son::text AS k FROM projeler_gorev WHERE id = $1', [bul('Süreli özel').id]))?.k, null, 'Başla kabul süresini kapatır');
    await vt().sorgu('UPDATE projeler_gorev SET kabul_son = current_date - 1 WHERE proje_id = $1', [p]);
    await vt().sorgu("UPDATE projeler_gorev SET kabul_son = current_date WHERE id = $1", [bul('Süreli hazırlık').id]);
    const dusen = await vt().tx((db) => kabulSuresiDolanlariDusur(db));
    assert.equal(dusen, 1, 'yalnız son günü geçen ve başlatılmamış görev düşer; bugün son gün olan beklemede');
    const sonra = await vt().sorgu<{ ad: string; sorumlu_kisi_id: number | null; yapan_rol_id: number | null; ustlenilen_rol_id: number | null; kabul_son: string | null }>(
      'SELECT ad, sorumlu_kisi_id, yapan_rol_id, ustlenilen_rol_id, kabul_son::text AS kabul_son FROM projeler_gorev WHERE proje_id = $1 ORDER BY id', [p]);
    const son = (ad: string) => sonra.find((x) => x.ad.startsWith(ad))!;
    assert.deepEqual([son('Süreli iş').sorumlu_kisi_id, son('Süreli iş').yapan_rol_id, son('Süreli iş').ustlenilen_rol_id, son('Süreli iş').kabul_son],
      [null, rolId('kalite'), null, null], 'süresi dolan görev rol havuzunda');
    assert.equal(son('Süreli özel').sorumlu_kisi_id, kalite.id, 'başlatılan görev kişide kalır');
    assert.equal(son('Süreli hazırlık').sorumlu_kisi_id, kalite.id, 'son günü bugün olan görev kişide kalır');
    const olay = await vt().tek<{ olay: string; kisi_id: number }>("SELECT olay, kisi_id FROM projeler_gorev_olayi WHERE gorev_id = $1 AND olay = 'sure'", [bul('Süreli iş').id]);
    assert.deepEqual([olay?.olay, olay?.kisi_id], ['sure', kalite.id], "geçmişe 'sure' olayı süresi dolan kişiyle yazılır");
    const zil = await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'projeler.gorev-atandi'", [kalite3.id]);
    assert.equal(zil?.n, 1, 'roldeki diğer kişiye bildirim gider');
    const kendine = await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tekil_anahtar = $2',
      [kalite.id, `projeler.gorev-atandi:gorev-${String(bul('Süreli iş').id)}`]);
    assert.equal(kendine?.n, 0, 'süresi dolan kişiye düşen görev için atama bildirimi gitmez');
    assert.equal(await vt().tx((db) => kabulSuresiDolanlariDusur(db)), 0, 'ikinci tur bir şey düşürmez');
    // Hazırlık görevi yeniden atanınca (kişiden role) son gün boşalır.
    const hz = bul('Süreli hazırlık');
    const ata = await gonder(yonetici, `/projeler/gorevler/${hz.id}/hazirlik-ata`, { sorumluKisiId: null, yapanRolId: rolId('kalite'), surum: (await vt().tek<{ surum: number }>('SELECT surum FROM projeler_gorev WHERE id = $1', [hz.id]))?.surum });
    assert.equal(ata.statusCode, 200, ata.body);
    assert.equal((await vt().tek<{ k: string | null }>('SELECT kabul_son::text AS k FROM projeler_gorev WHERE id = $1', [hz.id]))?.k, null, 'hazırlık yeniden atamasında son gün boşalır');
  });

  // 4141-2 Risk D1, D2: bitirilip yeniden açılan görevde eski son gün kalmaz; süresi dolan kişinin atama bildirimi kapanır.
  test('4141-2 Risk: yeniden açılan görevde eski kabul süresi kalmaz; düşen görevde kişinin bildirimi kapanır', async () => {
    const p = await projeAc();
    const ekle = async (ad: string) => {
      const c = await gonder(planlama, `/projeler/${p}/gorevler`, { ad, sorumluKisiId: kalite.id, planBaslangic: '2026-12-01', planBitis: '2026-12-10' });
      assert.equal(c.statusCode, 200, c.body);
      const g = await vt().tek<{ id: number }>('SELECT id FROM projeler_gorev WHERE proje_id = $1 AND ad = $2', [p, ad]);
      // Kişi + rol görevi ve son gün, dağıtımın yazdığı hâliyle (tekil görev ekleme süre almaz).
      await vt().sorgu('UPDATE projeler_gorev SET ustlenilen_rol_id = $2, kabul_son = current_date + 3 WHERE id = $1', [g?.id ?? 0, rolId('kalite')]);
      return g?.id ?? 0;
    };
    const surum = async (id: number) => (await vt().tek<{ surum: number }>('SELECT surum FROM projeler_gorev WHERE id = $1', [id]))?.surum ?? 0;
    const kabulSon = async (id: number) => (await vt().tek<{ k: string | null }>('SELECT kabul_son::text AS k FROM projeler_gorev WHERE id = $1', [id]))?.k ?? null;

    const yeniden = await ekle('Yeniden açılan');
    const bitir = await gonder(kalite, `/projeler/gorevler/${yeniden}/bitir`, { surum: await surum(yeniden) });
    assert.equal(bitir.statusCode, 200, bitir.body);
    const ac = await gonder(planlama, `/projeler/gorevler/${yeniden}/guncelle`, {
      kilometreTasiId: null, ad: 'Yeniden açılan', aciklama: null, sorumluKisiId: kalite.id, planBaslangic: '2026-12-01', planBitis: '2026-12-10',
      oncekiGorevId: null, gercekBaslangic: null, gercekBitis: null, ilerleme: 0, durum: 'yapilacak', surum: await surum(yeniden),
    });
    assert.equal(ac.statusCode, 200, ac.body);
    assert.equal(await kabulSon(yeniden), null, 'bitmiş görev yeniden açılınca eski son gün kalmaz');

    const govde = (ad: string, id: number, ek: Record<string, unknown>) => async () => ({
      kilometreTasiId: null, ad, aciklama: null, sorumluKisiId: kalite.id, planBaslangic: '2026-12-01', planBitis: '2026-12-10',
      oncekiGorevId: null, gercekBaslangic: null, gercekBitis: null, ilerleme: 0, durum: 'yapilacak', surum: await surum(id), ...ek,
    });
    // Geri çevirince süre kapanır (kısıt görev kişiden düşerken son günü reddeder).
    const cevrilen = await ekle('Geri çevrilen');
    const cevir = await gonder(kalite, `/projeler/gorevler/${cevrilen}/geri-cevir`, { gerekce: 'Bu hafta yoğunum', surum: await surum(cevrilen) });
    assert.equal(cevir.statusCode, 200, cevir.body);
    assert.equal(await kabulSon(cevrilen), null, 'geri çevrilen görevde son gün boşalır');
    // Düzenlemede: aynı kişiyle başka alan değişince süre korunur; kişi değişince ya da durum yapılacak dışına çıkınca boşalır.
    const duzenlenen = await ekle('Düzenlenen');
    const once = await kabulSon(duzenlenen);
    assert.equal((await gonder(planlama, `/projeler/gorevler/${duzenlenen}/guncelle`, await govde('Düzenlenen ad', duzenlenen, {})())).statusCode, 200);
    assert.equal(await kabulSon(duzenlenen), once, 'aynı kişiyle düzenlemede son gün korunur');
    const kisiDegisen = await gonder(planlama, `/projeler/gorevler/${duzenlenen}/guncelle`, await govde('Düzenlenen ad', duzenlenen, { sorumluKisiId: planlama.id })());
    assert.equal(kisiDegisen.statusCode, 200, kisiDegisen.body);
    assert.equal(await kabulSon(duzenlenen), null, 'kişi değişince son gün boşalır');
    const durumDegisen = await ekle('Durumu değişen');
    const sur = await gonder(planlama, `/projeler/gorevler/${durumDegisen}/guncelle`, await govde('Durumu değişen', durumDegisen, { durum: 'suruyor', gercekBaslangic: '2026-12-01' })());
    assert.equal(sur.statusCode, 200, sur.body);
    assert.equal(await kabulSon(durumDegisen), null, 'durum yapılacak dışına çıkınca son gün boşalır');

    const dusen = await ekle('Süresi dolan');
    const anahtar = `projeler.gorev-atandi:gorev-${String(dusen)}`;
    const okundu = async () => (await vt().tek<{ o: boolean }>('SELECT okundu IS NOT NULL AS o FROM bildirim_kaydi WHERE kisi_id = $1 AND tekil_anahtar = $2', [kalite.id, anahtar]))?.o;
    assert.equal(await okundu(), false, 'kişiye görev bildirimi açık');
    await vt().sorgu('UPDATE projeler_gorev SET kabul_son = current_date - 1 WHERE id = $1', [dusen]);
    assert.equal(await vt().tx((db) => kabulSuresiDolanlariDusur(db)), 1);
    assert.equal(await okundu(), true, 'süresi dolan kişinin atama bildirimi kapanır');
  });
});
