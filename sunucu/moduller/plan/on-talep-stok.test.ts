import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { MalzemeIhtiyaciCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { OnTalepleriCevabi, PlanOnTalep, TedarikTerminleriCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { isiBirKezCalistir, modulIsleriniKesfet } from '#cekirdek/zamanlayici.ts';
import { planIhtiyaciCozucusu } from '../satin-alma/disari.ts';
import { canliPlanIhtiyaclari } from './plan-ihtiyaci.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4890: plan ön talebi depoya giren malzemeyi yeniden istemez. Zincir gerçek uçlarla: canlı plan, talep, sipariş, mal kabul. Veriler uydurmadır.
describe('plan ön talebi ve stok (4890, gerçek PostgreSQL)', () => {
  const { c, tamam, istek, kartAc, yeniAdim, isEmirleriAc, taslaktaOner, yururlugeAlinmisRota, durum } = planTestOrtami();
  let hazir = false;
  let firmaId = 0;

  const canliyaAl = async (p: PlanCevabi): Promise<void> => {
    const surum = (await tamam<SenaryolarCevabi>(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/onaya-gonder`, { surum: p.taslak!.surum }))
      .senaryolar.find((x) => x.id === p.taslak!.id)!.surum;
    const r = await istek(c.mudur, 'POST', `/plan/senaryolar/${p.taslak!.id}/canliya-al`, { surum, cakismalariKabul: true });
    assert.equal(r.statusCode, 200, r.body);
  };
  // Canlı plandaki emrin istediği yeni hammadde: 5 adet x 10 = 50.
  async function ihtiyac(ek: Record<string, unknown> = {}, adet = 5): Promise<number> {
    const ham = await kartAc('hammadde');
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 10, fireYuzde: 0 }] })], adet, null, ek);
    await canliyaAl(await taslaktaOner());
    return ham;
  }
  const onTalep = async (ham: number): Promise<PlanOnTalep | undefined> =>
    (await tamam<OnTalepleriCevabi>(c.yonetici, 'GET', '/satin-alma-on-talepleri')).onTalepler.find((x): x is PlanOnTalep => x.kaynak === 'plan' && x.malzeme.no === ham);
  const istenen = async (ham: number): Promise<number | null> => (await onTalep(ham))?.miktar ?? null;

  type Talep = Record<string, unknown> & { id: string; durum: string; karar: Record<string, unknown> | null };
  async function siparisVer(ham: number, miktar: string): Promise<number> {
    if (!hazir) {
      await durum().ortam!.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'satin-alma.talep-onayi', 'false', min(id) FROM kisi");
      firmaId = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Tedarikci', tur: 'tedarikci' })).firma.id;
      // Onaylı olmayan tedarikçiye sipariş gerekçe ister (4872 madde 17 a); bu dosyanın konusu değildir.
      await durum().ortam!.sahip.sorgu("INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, gerekce, kisi_id) SELECT $1, 'onayli', 'elle', 'Deneme', min(id) FROM kisi", [firmaId]);
      const { ayarlar } = await tamam<{ ayarlar: { agirliklar: unknown; surum: number } }>(c.yonetici, 'GET', '/satin-alma-acilis');
      await tamam(c.yonetici, 'POST', '/satin-alma-ayarlari/kaydet', {
        sirket: '', agirliklar: ayarlar.agirliklar, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10',
        kurlar: [{ paraBirimi: 'TRY', aylikFaizYuzdesi: '0' }], kategoriler: [], birimler: [], onayLimitleri: [], surum: ayarlar.surum,
      });
      await tamam(c.yonetici, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId, durum: 'onayli', puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
      hazir = true;
    }
    const kat = await tamam<{ id: string }>(c.yonetici, 'POST', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: ham, ozellik: '', notlar: '', takmaAdlari: [], surum: null });
    const kalemId = randomUUID();
    const t = await tamam<Talep>(c.yonetici, 'POST', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN talep', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [{ id: kalemId, katalogId: kat.id, ad: 'ORN hammadde', ozellik: '', miktar, birim: 'adet', kategori: '' }],
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
      uretimEmriId: null,
    });
    const govde = (x: Talep): Record<string, unknown> => { const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = x; return g; };
    const bugun = '2026-01-05';
    const teklif = {
      id: randomUUID(), firmaId, tedarikciAdi: 'ORN Tedarikci', teklifTarihi: bugun, gecerlilik: null, paraBirimi: 'TRY', kur: null,
      iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null,
      teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId, birimFiyat: '40' }],
    };
    const kaydet = (kim: string, x: Record<string, unknown>) => tamam<Talep>(kim, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, x);
    const deg = await kaydet(c.yonetici, { ...govde(t), durum: 'degerlendirme', teklifler: [teklif] });
    const yonetici = (await durum().ortam!.sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme Yönetici'"))!.id;
    const karar = { mod: 'tek', teklifId: teklif.id, bolunme: [], gerekce: '', kararVerenKisiId: yonetici, kararTarihi: bugun, ogrenilenler: '', sabitKurlar: [], siparisler: [] };
    const ond = await kaydet(c.yonetici, { ...govde(deg), durum: 'onayda', teklifler: [teklif], karar });
    const on = await kaydet(c.kartOnaycisi, { ...govde(ond), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] });
    await kaydet(c.yonetici, { ...govde(on), durum: 'siparis_verildi',
      karar: { ...on.karar, siparisler: [{ teklifId: teklif.id, siparisNo: `ORN-${String(ham)}`, siparisTarihi: bugun, beklenenTeslim: '2027-01-20' }] } });
    return (await tamam<{ siparisler: { satirIdleri: number[] }[] }>(c.yonetici, 'GET', `/satin-alma-talepleri/${t.id}/siparis-takibi`)).siparisler[0]!.satirIdleri[0]!;
  }
  const malKabul = (ham: number, miktar: string, siparisSatirId: number) => tamam<{ belge: { id: number; no: string } }>(c.yonetici, 'POST', '/stok/mal-kabul', {
    tur: 'satin_alma', irsaliyeNo: `IRS-${randomUUID().slice(0, 8)}`,
    satirlar: [{ malzemeId: ham, miktar, siparisSatirId, parti: { tedarikciPartiNo: 'TP-1', dokumNo: 'DK-1', sertifikaNo: null } }],
  });

  const digerGiris = (ham: number, miktar: string) => tamam(c.yonetici, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar }] });
  const kabulKonumu = async (): Promise<number> => (await durum().ortam!.sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const emri = async (ham: number): Promise<number> => (await durum().ortam!.sahip.tek<{ id: number }>(
    'SELECT i.uretim_emri_id AS id FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id WHERE b.malzeme_no = $1 ORDER BY i.id LIMIT 1', [ham]))!.id;
  const partisi = async (ham: number): Promise<number | null> => (await durum().ortam!.sahip.tek<{ parti: number | null }>(
    'SELECT parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 LIMIT 1', [ham]))!.parti;
  const cikis = async (ham: number, miktar: string, uretimEmriId: number | null, konumId?: number) => tamam(c.yonetici, 'POST', '/stok/cikis', {
    malzemeId: ham, konumId: konumId ?? await kabulKonumu(), miktar, cikisNedeni: uretimEmriId === null ? 'fire' : 'uretime_sarf', uretimEmriId: uretimEmriId ?? undefined, aciklama: 'ORN',
    partiId: await partisi(ham),
  });
  // Giriş kontrolü isteyen kart: mal karantinaya karar bekleyerek girer.
  async function gkkIste(ham: number): Promise<void> {
    const { sahip } = durum().ortam!;
    await sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [ham]);
    await sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-ORN', 'karantina' FROM stok_depo d WHERE d.kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'KRN-ORN')");
  }
  const kontrolSatiri = async (no: string): Promise<number> => (await tamam<{ kayitlar: { malKabulSatirId: number; malKabulNo: string }[] }>(c.yonetici, 'GET', '/kalite-merkezi/giris/bekleyenler'))
    .kayitlar.find((x) => x.malKabulNo === no)!.malKabulSatirId;

  test('K1: sipariş açıkken istenmez, tamamı depoya girince yeniden istenmez', async () => {
    const ham = await ihtiyac();
    assert.equal(await istenen(ham), 50);
    const satir = await siparisVer(ham, '50');
    assert.equal(await istenen(ham), null, 'açık sipariş ihtiyacı karşılar');
    await malKabul(ham, '50', satir);
    assert.equal(await istenen(ham), null, 'depoya giren malzeme yeniden istenmez');
  });

  test('K2, K5: kısmi mal kabulde kalan yoldadır; eksik sipariş farkı ister; sıfırlanan mal kabul siparişi yeniden açar', async () => {
    const ham = await ihtiyac();
    const satir = await siparisVer(ham, '30');
    assert.equal(await istenen(ham), 20);
    await malKabul(ham, '10', satir);
    assert.equal(await istenen(ham), 20, '10 stok + 20 yolda');
    const { belge } = await malKabul(ham, '20', satir);
    assert.equal(await istenen(ham), 20, '30 stok');
    await tamam(c.yonetici, 'POST', `/stok/mal-kabuller/${String(belge.id)}/duzelt`, { satirlar: [] });
    assert.equal(await istenen(ham), 20, '10 stok + yeniden açılan 20');
  });

  test('K3, K4: girişte kalite kararı bekleyen istenmez; reddedilen geri istenir, iadesi ikinci kez saymaz', async () => {
    const ham = await ihtiyac();
    await gkkIste(ham);
    const { belge } = await malKabul(ham, '50', await siparisVer(ham, '50'));
    assert.equal(await istenen(ham), null, 'karar bekleyen 50');
    const id = await kontrolSatiri(belge.no);
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id)}/gkk`, { kabul: '40', hatali: '10' });
    assert.equal(await istenen(ham), 10, 'hatalı 10 geri istenir');
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id)}/karar`, { karar: 'red', ncrKimlik: `ncr_${randomUUID().slice(0, 8)}`, ciddiyet: 'Minör', not: 'ORN', yenisiBeklenir: false });
    assert.equal(await istenen(ham), 10, 'iade ihtiyacı iki kez saymaz');
  });

  test('4829: reddedilenin yenisi firmadan beklenirse yeniden istenmez, beklenmezse istenir', async () => {
    for (const [yenisiBeklenir, beklenen] of [[true, null], [false, 10]] as const) {
      const ham = await ihtiyac();
      await gkkIste(ham);
      const { belge } = await malKabul(ham, '50', await siparisVer(ham, '50'));
      const id = await kontrolSatiri(belge.no);
      await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id)}/gkk`, { kabul: '40', hatali: '10' });
      await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id)}/karar`, { karar: 'red', ncrKimlik: `ncr_${randomUUID().slice(0, 8)}`, ciddiyet: 'Minör', not: 'ORN', yenisiBeklenir });
      assert.equal(await istenen(ham), beklenen, `yenisi beklenir: ${String(yenisiBeklenir)}`);
    }
  });

  test('K6, K11, K12: ortak stok ihtiyacı düşürür; yoksayılan liste boş kalır; açık talepten fazlası istenmez', async () => {
    const ham = await ihtiyac();
    await digerGiris(ham, '30');
    const o = await onTalep(ham);
    assert.deepEqual([o?.miktar, o?.dagilim?.map((d) => d.miktar), o?.hesap.eksik, o?.stokBilinmiyor], [20, [20], 20, false]);
    await tamam(c.yonetici, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'plan', malzemeNo: ham, neden: 'ORN' });
    await digerGiris(ham, '5');
    assert.equal(await istenen(ham), null);

    const ham2 = await ihtiyac();
    await tamam(c.yonetici, 'POST', '/satin-alma-talepleri/hizli-ac', {
      id: randomUUID(), tur: 'malzeme', ihtiyacTarihi: null, aciklama: '', uretimEmriId: null,
      kalemler: [{ ad: '', birim: '', miktar: '50', malzemeNo: ham2, uygulananMalzemeNo: null, isEmriId: null }],
    });
    await digerGiris(ham2, '20');
    assert.equal(await istenen(ham2), null);
  });

  test('K7: stok önce erken emre düşer, kırılım kalan emri gösterir', async () => {
    const ham = await kartAc('hammadde');
    const adim = () => yeniAdim({ bilesenler: [{ malzemeId: ham, miktar: 10, fireYuzde: 0 }] });
    await isEmirleriAc([adim()], 5);
    await isEmirleriAc([adim()], 5);
    await canliyaAl(await taslaktaOner());
    await digerGiris(ham, '60');
    const o = await onTalep(ham);
    const { sahip } = durum().ortam!;
    const emirler = (await sahip.sorgu<{ id: number }>('SELECT DISTINCT i.uretim_emri_id AS id FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id WHERE b.malzeme_no = $1 ORDER BY 1', [ham])).map((x) => x.id);
    assert.deepEqual([o?.miktar, o?.dagilim?.map((d) => [d.emirId, d.miktar])], [40, [[emirler[1], 40]]]);
  });

  test('K8, K16: emre sarf ihtiyacı geri getirmez; başka çıkış getirir; karşılanmış malzeme yoksayılamaz', async () => {
    const ham = await ihtiyac();
    await digerGiris(ham, '50');
    const r = await istek(c.yonetici, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'plan', malzemeNo: ham, neden: 'ORN' });
    assert.equal(r.statusCode, 400, r.body);
    await cikis(ham, '30', await emri(ham));
    assert.equal(await istenen(ham), null, 'verilen 30 + stok 20');
    await cikis(ham, '5', null);
    assert.equal(await istenen(ham), 5, 'fire çıkan 5 yeniden gerekir');
  });

  test('K10, K14: iptal edilen emir canlıya alma beklemeden düşer; canlıya alınmamış plan yansımaz', async () => {
    const ham = await ihtiyac();
    const id = await emri(ham);
    const { emir } = await tamam<{ emir: { surum: number } }>(c.yonetici, 'GET', `/adimli-emirler/${String(id)}`);
    await tamam(c.yonetici, 'POST', `/adimli-emirler/${String(id)}/iptal`, { surum: emir.surum });
    assert.equal(await istenen(ham), null);
    const ham2 = await kartAc('hammadde');
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham2, miktar: 10, fireYuzde: 0 }] })], 5);
    await taslaktaOner();
    assert.equal(await istenen(ham2), null);
  });

  test('K13: termin takibi stok girdikten sonra da ön taleple aynı ihtiyacı gösterir', async () => {
    const ham = await ihtiyac();
    await digerGiris(ham, '30');
    const { takip } = await tamam<TedarikTerminleriCevabi>(c.yonetici, 'GET', '/satin-alma-tedarik-terminleri');
    assert.deepEqual(takip!.filter((x) => x.malzemeNo === ham).map((x) => x.ihtiyacMiktari), ['20']);
    assert.equal(await istenen(ham), 20);
    await digerGiris(ham, '20');
    const sonra = await tamam<TedarikTerminleriCevabi>(c.yonetici, 'GET', '/satin-alma-tedarik-terminleri');
    assert.deepEqual(sonra.takip!.filter((x) => x.malzemeNo === ham), []);
  });

  test('K9, K13: emre ayrılmış malzeme istenmez, emrin satın alma sütunu "ön talepte" demez', async () => {
    const ham = await ihtiyac({ stoktanRezerve: true });
    const id = await emri(ham);
    const sutun = async () => (await tamam<MalzemeIhtiyaciCevabi>(c.yonetici, 'GET', `/recete-rota/malzeme-ihtiyaci?emir=${String(id)}`)).emirler
      .flatMap((e) => e.hammadde).filter((h) => h.malzemeNo === ham).map((h) => [Number(h.rezerve), h.satinAlma?.asama ?? null]);
    assert.deepEqual(await sutun(), [[0, 'on_talep']]);
    await digerGiris(ham, '50');
    assert.deepEqual(await sutun(), [[50, null]], 'giren stok bekleyen emre ayrılır');
    assert.equal(await istenen(ham), null);
  });

  test('K3 (Risk K-R1): aynı lota iki kabul kontrolde bir kez sayılır; karantinadaki iade gelişi sayılmaz', async () => {
    const ham = await ihtiyac({}, 10);
    await gkkIste(ham);
    await digerGiris(ham, '50');
    const { sahip } = durum().ortam!;
    const lotlar = () => sahip.sorgu<{ id: number; miktar: string }>(
      "SELECT parti_id::int AS id, trim_scale(miktar)::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'karar_bekliyor' AND miktar > 0", [ham]);
    const partiId = (await lotlar())[0]!.id;
    await tamam(c.yonetici, 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '30', partiId }] });
    assert.deepEqual(await lotlar(), [{ id: partiId, miktar: '80' }]);
    assert.equal(await istenen(ham), 20);
    // İade bugün karantinaya girmez (4892 sokacak): belge türü bu test veritabanında çevrilir.
    await sahip.sorgu('ALTER TABLE stok_mal_kabul DISABLE TRIGGER stok_mal_kabul_degismez');
    await sahip.sorgu("UPDATE stok_mal_kabul SET tur = 'iade' WHERE id IN (SELECT mal_kabul_id FROM stok_mal_kabul_satiri WHERE parti_id = $1)", [partiId]);
    await sahip.sorgu('ALTER TABLE stok_mal_kabul ENABLE TRIGGER stok_mal_kabul_degismez');
    assert.equal(await istenen(ham), 100, 'iade satın alınan mal değildir');
  });

  test('K15: ön talep işlemi olmayan 403; stok ve plan okumayan ön talepçi aynı sayıyı görür', async () => {
    const ham = await ihtiyac();
    await digerGiris(ham, '30');
    assert.equal((await istek(c.operator, 'GET', '/satin-alma-on-talepleri')).statusCode, 403);
    await durum().ortam!.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'satin-alma.on-talep' FROM rol WHERE kod = 'operator'");
    const l = (await tamam<OnTalepleriCevabi>(c.operator, 'GET', '/satin-alma-on-talepleri')).onTalepler;
    assert.deepEqual(l.filter((x): x is PlanOnTalep => x.kaynak === 'plan' && x.malzeme.no === ham).map((x) => x.miktar), [20]);
  });

  test('M1: yoksayılan miktar kayıtta kalır; ihtiyaç karşılanıp yeniden doğunca yalnız aşan kısım görünür, geri alınca tamamı', async () => {
    const ham = await ihtiyac();
    await tamam(c.yonetici, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'plan', malzemeNo: ham, neden: 'ORN' });
    await digerGiris(ham, '50');
    await cikis(ham, '30', null);
    assert.equal(await istenen(ham), null, 'iki bakış arasında bitip yeniden doğan ihtiyaç kararı bitirmez');
    const id = (await durum().ortam!.sahip.tek<{ id: number }>('SELECT id FROM satin_alma_on_talep_yoksay WHERE malzeme_no = $1', [ham]))!.id;
    await tamam(c.yonetici, 'POST', '/satin-alma-on-talepleri/geri-al', { id });
    assert.equal(await istenen(ham), 30);
  });

  // 4905 a: ihtiyaç sıfıra inince yoksayma biter. İş gerçek tanımıyla, zamanlayıcının tek turuyla koşar.
  const yoksay = (ham: number) => tamam(c.yonetici, 'POST', '/satin-alma-on-talepleri/yoksay', { kaynak: 'plan', malzemeNo: ham, neden: 'ORN' });
  const isKos = async (): Promise<void> => {
    const is = (await modulIsleriniKesfet()).find((x) => x.ad === 'satin-alma-yoksayma-bitisi');
    assert.ok(is, 'iş tanımlı');
    assert.equal(await isiBirKezCalistir(durum().ortam!.vt, is), 'tamam');
  };
  const yoksayilanlar = async (): Promise<number[]> =>
    (await durum().ortam!.sahip.sorgu<{ no: number }>("SELECT malzeme_no AS no FROM satin_alma_on_talep_yoksay WHERE kaynak = 'plan'")).map((x) => x.no);

  test('4905 A1, A5: malzeme gelip ihtiyaç bitince yoksayma biter, yeniden doğan ihtiyaç tam görünür; ötekinin kararı sürer', async () => {
    const ham = await ihtiyac();
    const diger = await ihtiyac();
    await yoksay(ham);
    await yoksay(diger);
    await digerGiris(ham, '50');
    await digerGiris(diger, '20');
    await isKos();
    assert.deepEqual((await yoksayilanlar()).filter((x) => x === ham || x === diger), [diger]);
    await cikis(ham, '30', null);
    assert.equal(await istenen(ham), 30);
    await cikis(diger, '20', null);
    assert.equal(await istenen(diger), null, '50 yoksayılmıştı, 30 a inip 50 ye çıktı');
    const iz = await durum().ortam!.sahip.sorgu<{ kisi: number | null; govde: { silinen: { malzemeNo: number; neden: string }[] } }>(
      "SELECT kisi_id AS kisi, govde FROM denetim_kaydi WHERE yol = '/is/satin-alma-yoksayma-bitisi'");
    assert.deepEqual(iz.filter((x) => x.govde.silinen.some((y) => y.malzemeNo === ham)).map((x) => [x.kisi, x.govde.silinen.map((y) => y.neden)]), [[null, ['ORN']]]);
  });

  test('4905 A2, A10: emir iptal edilince yoksayma işle biter; canlıya alma aynı işi beklemeden yapar', async () => {
    const iptal = async (ham: number): Promise<void> => {
      const id = await emri(ham);
      const { emir } = await tamam<{ emir: { surum: number } }>(c.yonetici, 'GET', `/adimli-emirler/${String(id)}`);
      await tamam(c.yonetici, 'POST', `/adimli-emirler/${String(id)}/iptal`, { surum: emir.surum });
    };
    const ham = await ihtiyac();
    await yoksay(ham);
    await iptal(ham);
    await isKos();
    assert.ok(!(await yoksayilanlar()).includes(ham));

    const ham2 = await ihtiyac();
    await yoksay(ham2);
    await iptal(ham2);
    assert.ok((await yoksayilanlar()).includes(ham2), 'iş koşmadı');
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: await kartAc('hammadde'), miktar: 1, fireYuzde: 0 }] })], 1);
    await canliyaAl(await taslaktaOner());
    assert.ok(!(await yoksayilanlar()).includes(ham2));
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: ham2, miktar: 10, fireYuzde: 0 }] })], 3);
    await canliyaAl(await taslaktaOner());
    assert.equal(await istenen(ham2), 30);
  });

  test('4905 A3: eksik sürerken açılan talep kalanı sıfırlar ama yoksaymayı bitirmez', async () => {
    const ham = await ihtiyac();
    await yoksay(ham);
    await tamam(c.yonetici, 'POST', '/satin-alma-talepleri/hizli-ac', {
      id: randomUUID(), tur: 'malzeme', ihtiyacTarihi: null, aciklama: '', uretimEmriId: null,
      kalemler: [{ ad: '', birim: '', miktar: '50', malzemeNo: ham, uygulananMalzemeNo: null, isEmriId: null }],
    });
    await isKos();
    assert.ok((await yoksayilanlar()).includes(ham));
    assert.equal(await istenen(ham), null);
  });

  test('4905 A11: girişte kalite kararı bekleyen mal ihtiyacı kapatır, yoksayma biter; reddedilince ihtiyaç görünür', async () => {
    const ham = await ihtiyac();
    await gkkIste(ham);
    const satir = await siparisVer(ham, '20');
    await yoksay(ham);
    const { belge } = await malKabul(ham, '20', satir);
    await digerGiris(ham, '30');
    await isKos();
    assert.ok(!(await yoksayilanlar()).includes(ham));
    const id = await kontrolSatiri(belge.no);
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id)}/gkk`, { kabul: '0', hatali: '20' });
    assert.equal(await istenen(ham), 20);
  });

  test('M2: plan bağı kurulmamışsa liste boş dönmez, hata verir', async () => {
    planIhtiyaciCozucusu(null);
    try {
      assert.equal((await istek(c.yonetici, 'GET', '/satin-alma-on-talepleri')).statusCode, 500);
    } finally { planIhtiyaciCozucusu(canliPlanIhtiyaclari); }
    assert.equal((await istek(c.yonetici, 'GET', '/satin-alma-on-talepleri')).statusCode, 200);
  });

  test('M3: istasyona yolda, istasyonda ve sarftan sonra malzeme istenmez', async () => {
    const ham = await ihtiyac();
    await digerGiris(ham, '50');
    const { istasyonA } = durum();
    const { teslim } = await tamam<TeslimCevabi>(c.yonetici, 'POST', '/stok/teslimler/gonder', {
      malzemeId: ham, miktar: '50', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: istasyonA }, kartOnayi: true,
      partiId: await partisi(ham), uretimEmriId: await emri(ham),
    });
    assert.equal(await istenen(ham), null, 'yolda');
    await durum().ortam!.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.istek' FROM rol WHERE kod = 'planlama_proje' ON CONFLICT DO NOTHING");
    await tamam(c.planlama, 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '50' });
    assert.equal(await istenen(ham), null, 'istasyonda');
    const konumId = (await durum().ortam!.sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE istasyon_id = $1 AND tur = 'istasyon'", [istasyonA]))!.id;
    await cikis(ham, '25', await emri(ham), konumId);
    assert.equal(await istenen(ham), null, 'yarısı sarf edildi');
  });

  test('M4, M7: reddedilenin yerine verilen sipariş açıkken ve iadeden sonra istenmez; şartlı kabul stoktur', async () => {
    const ham = await ihtiyac();
    await gkkIste(ham);
    const { belge } = await malKabul(ham, '50', await siparisVer(ham, '50'));
    const id = await kontrolSatiri(belge.no);
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id)}/gkk`, { kabul: '40', hatali: '10' });
    assert.equal(await istenen(ham), 10);
    await siparisVer(ham, '10');
    assert.equal(await istenen(ham), null, 'ikinci sipariş yolda');
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id)}/karar`, { karar: 'red', ncrKimlik: `ncr_${randomUUID().slice(0, 8)}`, ciddiyet: 'Minör', not: 'ORN', yenisiBeklenir: false });
    assert.equal(await istenen(ham), null, 'iade');

    const ham2 = await ihtiyac();
    await gkkIste(ham2);
    const k2 = await malKabul(ham2, '50', await siparisVer(ham2, '50'));
    const id2 = await kontrolSatiri(k2.belge.no);
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id2)}/gkk`, { kabul: '40', hatali: '10' });
    await tamam(c.yonetici, 'POST', `/kalite-merkezi/giris/${String(id2)}/karar`, { karar: 'sartli_kabul', ncrKimlik: `ncr_${randomUUID().slice(0, 8)}`, ciddiyet: 'Minör', not: 'ORN' });
    assert.equal(await istenen(ham2), null, 'şartlı kabul');
  });

  test('M5: satış siparişi için alınan kalem yoldayken plan ihtiyacını karşılamaz, depoya girince ortak stoktur', async () => {
    const ham = await ihtiyac();
    const satir = await siparisVer(ham, '50');
    const { sahip } = durum().ortam!;
    const s = (await sahip.tek<{ id: number }>(`INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
      SELECT 'ORN-SS-4890', 'taslak', $1, '2026-01-05', '2027-01-20', 20, min(id) FROM kisi RETURNING id`, [firmaId]))!.id;
    const kalem = (await sahip.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 50, 5, 'satin-al') RETURNING id", [s, ham]))!.id;
    await sahip.sorgu('UPDATE satin_alma_talep_kalemi k SET satis_siparis_satiri_id = $2 FROM satin_alma_siparis_satiri x WHERE x.id = $1 AND k.id = x.kalem_id AND k.talep_id = x.talep_id', [satir, kalem]);
    assert.equal(await istenen(ham), 50);
    await malKabul(ham, '50', satir);
    assert.equal(await istenen(ham), null);
  });

  test('M6: emrin adedi değişince ihtiyaç canlıya alma beklemeden değişir', async () => {
    const ham = await ihtiyac();
    const id = await emri(ham);
    const { emir } = await tamam<{ emir: { surum: number } }>(c.yonetici, 'GET', `/adimli-emirler/${String(id)}`);
    await tamam(c.yonetici, 'POST', `/adimli-emirler/${String(id)}/adet`, { adet: 8, neden: 'ORN', surum: emir.surum });
    assert.equal(await istenen(ham), 80);
  });

  test('M8, M9: eşdeğerin ve yarı mamulün kalite bekleyeni de sayılır; stok kaydı ilk girişle bilinir', async () => {
    const ham = await ihtiyac();
    assert.equal((await onTalep(ham))?.stokBilinmiyor, true);
    const es = await kartAc('hammadde');
    await durum().ortam!.sahip.sorgu('INSERT INTO malzeme_esdeger_bagi (kart_no, grup, ekleyen_kisi_id) SELECT x, $1, (SELECT min(id) FROM kisi) FROM unnest($2::int[]) x', [Math.min(ham, es), [ham, es]]);
    await gkkIste(es);
    await digerGiris(es, '30');
    const o = await onTalep(ham);
    assert.deepEqual([o?.miktar, o?.stokBilinmiyor], [20, false]);

    const alt = await kartAc('hammadde');
    const yari = await kartAc('yarimamul');
    await yururlugeAlinmisRota(yari, [yeniAdim({ bilesenler: [{ malzemeId: alt, miktar: 3, fireYuzde: 0 }] })]);
    await isEmirleriAc([yeniAdim({ bilesenler: [{ malzemeId: yari, miktar: 2, fireYuzde: 0 }] })], 5);
    await canliyaAl(await taslaktaOner());
    assert.equal(await istenen(alt), 30);
    await gkkIste(yari);
    await digerGiris(yari, '10');
    assert.equal(await istenen(alt), null);
  });
});
