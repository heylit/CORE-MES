import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { DegerlendirmeDurumuCevabi, PlanlamaCalismasiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import type { KapaliSaatAyrintisi, PlanCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/zaman.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { calismaTakvimleri, type TakvimKaynagi } from '../vardiya/disari.ts';
import { bayatVardiyaDuzeniYansit, PLANLAMA_ANAHTARI } from './disari.ts';
import { planGirdisi } from './plan-girdisi.ts';
import { planlamaCalismasiVeGirdisi, teklifDene } from './planlama-servis.ts';
import { motorYukle } from './plan-motoru.ts';
import { planTestOrtami } from './plan-ortak.test.ts';

// 4931 D2b: ileri bir günden değişen vardiya düzeni gerçek PostgreSQL'le. Motorun açık saatleri vardiya takvimiyle (canlıya almanın
// denetimi) aynıdır; onaydan sonra değişen düzen canlıya almada iş iş söylenir. Veriler uydurmadır.
// Kendi merkezi: GD 08-17 (mola 12-13) ve GC 22-06 (mola 02-02:30) her gün; el işi merkezi yalnız GD, kişi GD'de.
describe('plan (gerçek PostgreSQL): ileri tarihli vardiya düzeni (4931)', () => {
  const o = planTestOrtami();
  const sahip = () => o.durum().ortam!.sahip;
  // saat-serbest: veritabanının now() günüyle aynı gün gerekir; bütün saatler bu güne göre kurulur, vardiyalar her gün aynıdır
  const bugun = tesisGunu(Date.now());
  const gunEkle = (tarih: string, n: number) => new Date(Date.parse(`${tarih}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const g = (n: number) => gunEkle(bugun, n);
  const SAAT = 3_600_000;
  const id = async (sql: string, p: unknown[] = []) => (await sahip().tek<{ id: number }>(sql, p))!.id;
  let gd = 0, gc = 0, merkez = 0, elMerkezi = 0, istasyon = 0, elIstasyonu = 0, makine = 0, kisi = 0;
  let yonetici: Kullanici;

  before(async () => {
    const vardiya = async (ad: string, bas: string, bit: string, mola: [string, string]) => {
      const v = await id('INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, $2, $3) RETURNING id', [ad, bas, bit]);
      await sahip().sorgu('INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, $2, $3)', [v, ...mola]);
      return v;
    };
    gd = await vardiya('VD gunduz', '08:00', '17:00', ['12:00', '13:00']);
    gc = await vardiya('VD gece', '22:00', '06:00', ['02:00', '02:30']);
    const merkezAc = async (kod: string, v: number[]) => {
      const m = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/is-merkezleri', { kod, ad: `Deneme ${kod}`, aciklama: null })).id;
      await sahip().sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, v FROM generate_series(1, 7) g, unnest($2::int[]) v', [m, v]);
      return m;
    };
    merkez = await merkezAc('VD-M', [gd, gc]);
    elMerkezi = await merkezAc('VD-E', [gd]);
    istasyon = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/istasyonlar', { kod: 'VD-I', ad: 'Deneme VD-I', isMerkeziId: merkez })).id;
    elIstasyonu = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/istasyonlar', { kod: 'VD-EI', ad: 'Deneme VD-EI', isMerkeziId: elMerkezi })).id;
    makine = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/makineler', { kod: 'VD-MK', ad: 'Deneme VD-MK', istasyonId: istasyon })).id;
    kisi = o.durum().operatorId;
    await sahip().sorgu("UPDATE istasyon SET kapasite_kaynagi = 'insan' WHERE id = $1", [elIstasyonu]);
    await sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [kisi, elIstasyonu]);
    await sahip().sorgu('INSERT INTO vardiya_kisi (kisi_id, vardiya_id) VALUES ($1, $2)', [kisi, gd]);
    yonetici = (await o.vt().tx((db) => kullaniciYukle(db, o.durum().yoneticiId)))!;
  });

  // İleri değişikliğin yazma ucu henüz yoktur (Vardiya modülü); kayıt sahibinin tablosuna doğrudan yazılır.
  type Satir = { tur: 'vardiya' | 'matris' | 'kisi'; hedef: number; gun?: number; deger: unknown };
  const ileri = (n: number, ...l: Satir[]) => Promise.all(l.map((x) => sahip().sorgu(
    'INSERT INTO vardiya_ileri_degisiklik (ilk_gun, tur, hedef_id, gun, deger, yazan_id) VALUES ($1, $2, $3, $4, $5, $6)',
    [g(n), x.tur, x.hedef, x.gun ?? null, JSON.stringify(x.deger), yonetici.id])));
  const iptal = () => sahip().sorgu("UPDATE vardiya_ileri_degisiklik SET durum = 'iptal', kapandi = now() WHERE durum = 'bekliyor'");
  const saat = (hedef: number, baslangic: string, bitis: string, ...molalar: [string, string][]): Satir =>
    ({ tur: 'vardiya', hedef, deger: { baslangic, bitis, aktif: true, molalar: molalar.map(([b, z]) => ({ baslangic: b, bitis: z })) } });
  const hafta = (hedef: number, ...v: number[]): Satir[] => [1, 2, 3, 4, 5, 6, 7].map((gun) => ({ tur: 'matris', hedef, gun, deger: v }));
  const YENI_GECE = () => saat(gc, '23:00', '07:00', ['03:00', '04:00']);

  // Motorun okuduğu saatler ile vardiya takvimi: [başlangıç, bitiş) saat, günün 00:00'ından; ilk gün eksi ise plan başlangıcı geçmiştedir.
  const GUN = 21;
  const birlesik = (l: readonly (readonly [number, number])[], son: number) => {
    const r: [number, number][] = [];
    for (const [a, z] of [...l].sort((x, y) => x[0] - y[0])) {
      const x: [number, number] = [Math.max(0, a), Math.min(son, z)];
      if (x[1] <= x[0]) continue;
      if (r.length > 0 && x[0] <= r[r.length - 1]![1] + 1e-6) r[r.length - 1]![1] = Math.max(r[r.length - 1]![1], x[1]); else r.push(x);
    }
    return r.map((x) => x.map((s) => Math.round(s * 100) / 100).join('-'));
  };
  const motorGirdisi = async () => {
    const { okunan, cevap } = await o.vt().tx((db) => planlamaCalismasiVeGirdisi(db, yonetici));
    const r = planGirdisi({ ...okunan.girdi!, bugun });
    assert.ok(r && cevap.calisma);
    return r;
  };
  const esitMi = async (ad: string) => {
    const r = await motorGirdisi();
    const D = r.st['D'] as { meta: { baslangic: string }; donemler?: unknown; dunkuDuzen?: unknown };
    const m = motorYukle();
    const cx = m.compile(m.stHazirla({ ...r.st, w: { ...m.W0, ...(r.st['w'] as object) } })) as { M: Record<string, { sw: [number, number][] }> };
    const gun0 = tesisGunBasi(D.meta.baslangic);
    const kaynaklar: [string, TakvimKaynagi, string][] = [
      [`makine:${String(makine)}`, { tur: 'makine', id: makine }, String(makine)],
      [`kisi:${String(kisi)}@${String(elIstasyonu)}`, { tur: 'kisi', id: kisi, istasyonId: elIstasyonu }, Object.keys(cx.M).find((k) => k.startsWith(`kisi-${String(kisi)}`))!],
    ];
    for (const [anahtar, k, motorda] of kaynaklar) {
      const t = (await o.vt().tx((db) => calismaTakvimleri(db, [k], { baslangic: D.meta.baslangic, bitis: gunEkle(D.meta.baslangic, GUN) }))).get(anahtar)!;
      const beklenen = birlesik(t.araliklar.map((a) => [(Date.parse(a.baslangic) - gun0) / SAAT, (Date.parse(a.bitis) - gun0) / SAAT] as const), GUN * 24);
      assert.ok(beklenen.length > 5, `${ad}: ${anahtar} takvimi boş`);
      assert.deepEqual(birlesik(cx.M[motorda]!.sw, GUN * 24), beklenen, `${ad}: ${anahtar}`);
    }
    return { D, beklenenGun: gun0 };
  };

  test('K-2, K-5, K-9: her tür değişiklikte motorun açık saatleri vardiya takvimiyle aynıdır (makine ve kişi)', async () => {
    assert.equal((await esitMi('bekleyen yok')).D.donemler, undefined);
    const durumlar: [string, () => Satir[]][] = [
      ['vardiya saati ve mola', () => [YENI_GECE(), saat(gd, '07:00', '15:30', ['11:00', '11:30'])]],
      ['iş merkezi haftası', () => [...hafta(merkez, gd), ...hafta(elMerkezi, gc)]],
      ['kapanan ve açılan vardiya', () => [...hafta(merkez, ...o.durum().tamGun), ...hafta(elMerkezi, gd, gc)]],
      ['kişi vardiyası', () => [{ tur: 'kisi', hedef: kisi, deger: gc }, ...hafta(elMerkezi, gd, gc)]],
    ];
    for (const [ad, l] of durumlar) {
      await ileri(4, ...l());
      assert.equal(((await esitMi(ad)).D.donemler as unknown[]).length, 1);
      await iptal();
    }
    // İki ilk gün; ikincisi kapalı güne düşer.
    await o.tamam(o.c.yonetici, 'POST', '/takvim-gunleri', { tarih: g(11), tur: 'kapali', ad: 'Deneme kapalı gün' });
    await ileri(4, YENI_GECE());
    await ileri(11, saat(gd, '09:00', '18:00', ['12:30', '13:30']), saat(gc, '21:00', '05:00'));
    assert.equal(((await esitMi('iki dönem')).D.donemler as unknown[]).length, 2);
    // Günü gelmiş ama işlenmemiş kayıt: ilk gün geriye alınır.
    await sahip().sorgu("UPDATE vardiya_ileri_degisiklik SET ilk_gun = ilk_gun - 4 WHERE durum = 'bekliyor'");
    // Dün eski düzendeydi: dün başlayan gece bugün eski saatiyle biter.
    const { D } = await esitMi('günü gelmiş, işlenmemiş');
    assert.equal((D.dunkuDuzen as { ilkGun: string }).ilkGun, g(-1));
    await iptal();
    await o.tamam(o.c.yonetici, 'POST', `/takvim-gunleri/${g(11)}/kaldir`, {});
    await esitMi('iptal sonrası');
  });

  test('K-6: tipli okuma açıkken dönemler ve motor girdisi aynıdır', async () => {
    await ileri(4, YENI_GECE(), { tur: 'kisi', hedef: kisi, deger: gc });
    const oku = async () => { const r = await motorGirdisi(); return JSON.parse(JSON.stringify(r.st)) as { D: { donemler: unknown[] } }; };
    const eski = await oku();
    assert.equal(eski.D.donemler.length, 1);
    await sahip().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('plan.tipli-girdi', 'true', $1)", [yonetici.id]);
    const yeni = await oku();
    await sahip().sorgu("DELETE FROM ayar WHERE anahtar = 'plan.tipli-girdi'");
    assert.deepEqual(yeni.D, eski.D);
    await iptal();
  });

  // Çalışma ve plan
  type Calisma = Record<string, unknown> & { dataVer: number; plan: (Record<string, unknown> & { ops: Record<string, { m: string; S: number; C: number }> }) | null };
  const calismaOku = async () => {
    const r = await o.tamam<PlanlamaCalismasiCevabi>(o.c.planlama, 'GET', '/plan/planlama-calismasi');
    return { calisma: r.calisma as unknown as Calisma, surum: r.surum };
  };
  const kaydet = async (deger: Calisma, beklenenSurum: number | null) =>
    (await o.tamam<{ kayit: { surum: number } }>(o.c.planlama, 'POST', '/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger, beklenenSurum })).kayit.surum;
  const planKur = async (): Promise<number> => {
    const bos = await calismaOku();
    const { is } = await o.tamam<{ is: string }>(o.c.planlama, 'POST', '/plan/planlama-degerlendirmesi', { surum: await kaydet(bos.calisma, bos.surum), istek: { tur: 'plan-kur' } });
    for (let i = 0; i < 600; i++) {
      const d = await o.tamam<DegerlendirmeDurumuCevabi>(o.c.planlama, 'GET', `/plan/planlama-degerlendirmesi/${is}`);
      if (d.durum === 'bitti') {
        assert.equal(d.cevap.sonuc.tur, 'plan-kur');
        const { calisma, surum } = await calismaOku();
        const dataVer = calisma.dataVer + 1;
        return kaydet({ ...calisma, dataVer, plan: { ...(d.cevap.sonuc as unknown as { plan: NonNullable<Calisma['plan']> }).plan, dataVer, kaynak: 'sifir' } }, surum);
      }
      assert.notEqual(d.durum, 'hata', JSON.stringify(d));
      await new Promise((t) => { setTimeout(t, 100); });
    }
    return assert.fail('plan kurma sonucu gelmedi');
  };
  const isAc = async (kaynak: { tur: 'istasyon' | 'makine'; id: number }, birimSureDk: number, ayarSuresiDk = 0) =>
    (await o.isEmirleriAc([o.yeniAdim({ kaynak, ayarSuresiDk, birimSureDk })]))[0]!;
  // Yerin vardiya takvimine göre açık dakikası ve başının açık olup olmadığı.
  const acik = async (y: PlanCevabi['yerlesimler'][number]) => {
    const k: TakvimKaynagi = y.kaynak.tur === 'kisi' ? { tur: 'kisi', id: y.kaynak.id, istasyonId: elIstasyonu } : { tur: 'makine', id: y.kaynak.id };
    const t = [...(await o.vt().tx((db) => calismaTakvimleri(db, [k], { baslangic: g(-1), bitis: g(40) }))).values()][0]!;
    const [bas, bit] = [Date.parse(y.baslangic), Date.parse(y.bitis)];
    const l = t.araliklar.map((a) => [Date.parse(a.baslangic), Date.parse(a.bitis)] as const);
    return { dk: l.reduce((s, [a, z]) => s + Math.max(0, Math.min(z, bit) - Math.max(a, bas)), 0) / 60_000, basta: l.some(([a, z]) => a - 60_000 <= bas && bas < z) };
  };

  test('K-4: bekleyen değişiklikle kurulup canlıya alınan planda her yer açık saatte başlar ve açık dakikası işin süresidir', async () => {
    await ileri(2, YENI_GECE(), ...hafta(merkez, gc), { tur: 'kisi', hedef: kisi, deger: gc }, ...hafta(elMerkezi, gd, gc));
    // Değişime kadar açık süre test gece yarısı başlayınca en uzundur: tezgâhta 2220, kişide 960 dk. Tezgâhta son iş, kişide iki iş de aşar.
    const sure = new Map<number, number>();
    for (const dk of [90, 120, 100]) sure.set(await isAc({ tur: 'makine', id: makine }, dk), dk * 10);
    for (const dk of [100, 110]) sure.set(await isAc({ tur: 'istasyon', id: elIstasyonu }, dk), dk * 10);
    const calismaSurumu = await planKur();
    await o.tamam(o.c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ad: 'Dönemli', calismaSurumu, dortSaatGerekcesi: 'Deneme gerekçesi' });
    const p = await o.planOku();
    for (const [i, dk] of sure) {
      const y = o.yer(p, i);
      assert.ok(y, `iş ${String(i)} canlıda`);
      const a = await acik(y);
      assert.ok(a.basta, `kapalı saatte başladı: ${JSON.stringify(y)}`);
      assert.ok(Math.abs(a.dk - dk) <= 2, `açık ${String(a.dk)} dk, süre ${String(dk)}: ${y.baslangic} ${y.bitis}`);
    }
    const degisimi = tesisGunBasi(g(2)) + 7 * SAAT;
    assert.ok([...sure.keys()].filter((i) => Date.parse(o.yer(p, i).bitis) > degisimi).length >= 3, 'işler değişim gününü geçer');
  });

  const bayat = async () => (await o.tamam<{ bayat?: { sayilar?: Record<string, number> } }>(o.c.planlama, 'GET', '/plan/surum')).bayat?.sayilar?.['vardiya-duzeni'] ?? 0;
  test('K-24: canlı plan yalnız değişen merkezde ya da kişide, o günden sonra işi varsa "vardiya düzeni" ile bayattır; bir emir bir kez sayılır', async () => {
    const olay = (ek: Partial<Parameters<typeof bayatVardiyaDuzeniYansit>[1]>) =>
      o.vt().tx((db) => bayatVardiyaDuzeniYansit(db, { ilkGun: g(2), isMerkeziIdleri: [], kisiIdleri: [], hepsi: false, ...ek }));
    assert.equal(await bayat(), 0, 'işlenmeyi bekleyen kayıt kurulumda vardı, işaret yok');
    await olay({ isMerkeziIdleri: [o.durum().merkezId] });
    assert.equal(await bayat(), 0, 'işi olmayan merkez');
    await olay({ ilkGun: g(60), hepsi: true });
    assert.equal(await bayat(), 0, 'o günden sonra iş yok');
    await olay({ kisiIdleri: [kisi] });
    const kisiyle = await bayat();
    assert.ok(kisiyle >= 1 && kisiyle <= 2, `kişinin emirleri: ${String(kisiyle)}`);
    await olay({ isMerkeziIdleri: [merkez] });
    const ikisiyle = await bayat();
    assert.ok(ikisiyle > kisiyle, 'merkezin emirleri eklendi');
    await olay({ isMerkeziIdleri: [merkez], kisiIdleri: [kisi] });
    assert.equal(await bayat(), ikisiyle, 'aynı canlı planda emir bir kez');
    // Vardiya modülünün komutundan (bağ kablolamadadır): bugünden değişen hafta bütün işlerin merkezini işaretler.
    await sahip().sorgu('DELETE FROM plan_bayat_olayi');
    const iki = await o.tamam<{ matris: unknown[] }>(o.c.yonetici, 'POST', '/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: 1, vardiyaId: gd, acik: false });
    assert.ok(iki.matris);
    assert.ok(await bayat() >= 1, 'komut işaretler');
    await o.tamam(o.c.yonetici, 'POST', '/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: 1, vardiyaId: gd, acik: true });
  });

  // Yalnız 03:00-03:30 çalışan vardiya; yalnız ileri düzende kullanılır.
  const dar = () => id("INSERT INTO vardiya (ad, baslangic, bitis) VALUES ('VD dar', '03:00', '03:30') RETURNING id");
  // Yerin tesis günleri ve her gündeki saat aralığı ('00:00' gün sonudur).
  const isGunleri = async (y: PlanCevabi['yerlesimler'][number]): Promise<[string, string, string][]> => {
    const [bas, bit] = [Date.parse(y.baslangic) - 600_000, Date.parse(y.bitis) + 600_000], l: [string, string, string][] = [];
    const yazi = (an: number) => new Date(an + 3 * SAAT).toISOString().slice(11, 16);
    for (let gunu = tesisGunu(bas); tesisGunBasi(gunu) < bit; gunu = gunEkle(gunu, 1)) {
      const g0 = tesisGunBasi(gunu), g1 = g0 + 24 * SAAT;
      l.push([gunu, yazi(Math.max(bas, g0)), yazi(Math.min(bit, g1))]);
    }
    return Promise.resolve(l);
  };

  test('K-22, K-23: taslak onaydayken düzen değişirse canlıya alma kapalı saate düşen işleri iş iş söyler; kabulle saatler aynen yayınlanır ve kayda geçer', async () => {
    await iptal();
    const [a, b] = [await isAc({ tur: 'makine', id: makine }, 60, 30), await isAc({ tur: 'istasyon', id: elIstasyonu }, 30)];
    const p0 = await o.planOku();
    const satir = (i: number) => { const x = p0.yerlesmemis.find((y) => y.isEmriId === i)!; return { emirNo: x.emirNo, opNo: x.opNo, dondurulmus: false, elle: false }; };
    const bas = new Date(tesisGunBasi(g(12)) + 8 * SAAT).toISOString();
    const { taslak } = await o.tamam<{ taslak: number }>(o.c.planlama, 'POST', '/plan/kuyruklari-yaz', { planSurumu: p0.surum, kuyruklar: [
      { kaynak: { tur: 'makine', id: makine }, baslangic: bas, isler: [satir(a)] }, { kaynak: { tur: 'kisi', id: kisi }, baslangic: bas, isler: [satir(b)] }] });
    const p = await o.planOku(taslak);
    const surum = (await o.tamam<SenaryolarCevabi>(o.c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/onaya-gonder`, { surum: p.taslak!.surum })).senaryolar.find((x) => x.id === taslak)!.surum;
    const onizle = async () => (await o.tamam<{ kapaliSaat?: { isEmriId: number }[] }>(o.c.mudur, 'GET', `/plan/senaryolar/${String(taslak)}/canliya-al-onizlemesi`)).kapaliSaat;
    assert.equal(await onizle(), undefined, 'düzen değişmeden uyarı yok');
    // Planlı duruş düzen değildir: işin tam üstüne konsa da bu uyarıyı doğurmaz.
    await o.tamam(o.c.yonetici, 'POST', '/planli-duruslar', { baslik: 'Deneme bakımı', kapsam: 'istasyon', istasyonId: istasyon, baslangic: o.yer(p, a).baslangic, bitis: o.yer(p, a).bitis });
    assert.equal(await onizle(), undefined, 'duruş uyarmaz');
    // Tezgâhın işi boşluğa oturur (en erken 2. gün), kişininki 12. gün gündüz başlar. 2. günden başlayarak tezgâhın merkezi bütünüyle
    // kapanır, el işi yalnız gece yapılır.
    assert.ok(Date.parse(o.yer(p, a).baslangic) > tesisGunBasi(g(2)) + 6 * SAAT);
    await ileri(2, ...hafta(merkez), ...hafta(elMerkezi, gc), { tur: 'kisi', hedef: kisi, deger: gc });
    assert.deepEqual((await onizle())?.map((x) => x.isEmriId).sort((x, y) => x - y), [a, b].sort((x, y) => x - y));
    // Işıksız tezgâh vardiyalı günde bütün gün, fazla mesai açılan saatte tezgâh açıktır; bütünüyle kapalı günde ışıksız da kapalıdır.
    const isiksiz = (acik: boolean) => sahip().sorgu(`UPDATE plan_planlama_kaydi SET deger = jsonb_set(deger, '{D,tezgahlar}', $2::jsonb) WHERE anahtar = $1`,
      [PLANLAMA_ANAHTARI, JSON.stringify([{ id: String(makine), isiksiz: acik }])]);
    const uyaranlar = async () => (await onizle())?.map((x) => x.isEmriId) ?? [];
    await isiksiz(true);
    assert.deepEqual((await uyaranlar()).includes(a), true, 'merkezin hiç vardiyası yok');
    await sahip().sorgu("DELETE FROM vardiya_ileri_degisiklik WHERE tur = 'matris' AND hedef_id = $1", [merkez]);
    await ileri(2, ...hafta(merkez, await dar()));
    assert.deepEqual(await uyaranlar(), [b], 'ışıksız: dar vardiyalı gün bütünüyle açık');
    await isiksiz(false);
    assert.deepEqual((await uyaranlar()).includes(a), true);
    for (const [gunu, bas, bit] of await isGunleri(o.yer(p, a))) await o.tamam(o.c.yonetici, 'POST', '/fazla-mesai', { tarih: gunu, baslangic: bas, bitis: bit, kapsam: 'istasyon', istasyonId: istasyon });
    assert.deepEqual(await uyaranlar(), [b], 'fazla mesai açık saattir');
    await sahip().sorgu("DELETE FROM vardiya_ileri_degisiklik WHERE tur = 'matris' AND hedef_id = $1", [merkez]);
    await sahip().sorgu('DELETE FROM vardiya_fazla_mesai');
    await ileri(2, ...hafta(merkez));
    const al = (ek: object = {}) => o.istek(o.c.mudur, 'POST', `/plan/senaryolar/${String(taslak)}/canliya-al`, { surum, dortSaatGerekcesi: 'Deneme gerekçesi', ...ek });
    const ret = async (ek: object) => {
      const r = await al(ek);
      assert.equal(r.statusCode, 409, r.body);
      return r.json<{ mesaj: string; ayrinti: KapaliSaatAyrintisi }>();
    };
    const canli = await o.planOku();
    const r = await ret({ cakismalariKabul: true });
    assert.equal(r.ayrinti.neden, 'kapali-saat');
    assert.equal(r.ayrinti.isler.length, 2);
    const ia = r.ayrinti.isler.find((x) => x.isEmriId === a)!;
    assert.deepEqual([ia.emirNo, ia.opNo, ia.baslangic, ia.bitis], [o.yer(p, a).emirNo, o.yer(p, a).opNo, o.yer(p, a).baslangic, o.yer(p, a).bitis]);
    assert.match(ia.kaynak, /VD-MK/);
    assert.ok(r.mesaj.includes(ia.emirNo), r.mesaj);
    assert.equal((await ret({ cakismalariKabul: true, kapaliSaatKabul: [a] })).ayrinti.isler.length, 2, 'görülmemiş iş yeniden sorulur');
    assert.deepEqual((await o.planOku()).yerlesimler, canli.yerlesimler, 'ret canlıyı değiştirmez');
    const t = await al({ cakismalariKabul: true, kapaliSaatKabul: [a, b] });
    assert.equal(t.statusCode, 200, t.body);
    const son = await o.planOku();
    for (const i of [a, b]) assert.deepEqual([o.yer(son, i).baslangic, o.yer(son, i).bitis], [o.yer(p, i).baslangic, o.yer(p, i).bitis]);
    const kayit = (await sahip().tek<{ metin: string }>("SELECT metin FROM plan_senaryo_onay_kaydi WHERE senaryo_id = $1 AND islem = 'canliya_al'", [taslak]))!.metin;
    assert.ok(kayit.startsWith('Kapalı saatte yayınlanan iş (2): ') && kayit.includes(ia.emirNo), kayit);
    await iptal();
  });

  test('K-22, K-31, K-33: bütün vardiyaları kapatılan merkez ve vardiyası kaldırılan kişi, aynı gün de ertesi gün de kapalıdır', async () => {
    const bosMerkez = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/is-merkezleri', { kod: 'VD-T', ad: 'Deneme VD-T', aciklama: null })).id;
    const bosIstasyon = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/istasyonlar', { kod: 'VD-TI', ad: 'Deneme VD-TI', isMerkeziId: bosMerkez })).id;
    const [a, b] = [await isAc({ tur: 'makine', id: makine }, 60), await isAc({ tur: 'istasyon', id: elIstasyonu }, 30)];
    const p0 = await o.planOku();
    const satir = (i: number) => { const x = p0.yerlesmemis.find((y) => y.isEmriId === i)!; return { emirNo: x.emirNo, opNo: x.opNo, dondurulmus: false, elle: false }; };
    const bas = new Date(tesisGunBasi(g(14)) + 8 * SAAT).toISOString();
    const { taslak } = await o.tamam<{ taslak: number }>(o.c.planlama, 'POST', '/plan/kuyruklari-yaz', { planSurumu: p0.surum, kuyruklar: [
      { kaynak: { tur: 'makine', id: makine }, baslangic: bas, isler: [satir(a)] }, { kaynak: { tur: 'kisi', id: kisi }, baslangic: bas, isler: [satir(b)] }] });
    const surum = (await o.tamam<SenaryolarCevabi>(o.c.planlama, 'POST', `/plan/senaryolar/${String(taslak)}/onaya-gonder`, { surum: (await o.planOku(taslak)).taslak!.surum })).senaryolar.find((x) => x.id === taslak)!.surum;
    const uyaranlar = async (ad: string, ...beklenen: number[]) => {
      const oz = await o.tamam<{ kapaliSaat?: { isEmriId: number }[] }>(o.c.mudur, 'GET', `/plan/senaryolar/${String(taslak)}/canliya-al-onizlemesi`);
      assert.deepEqual((oz.kapaliSaat ?? []).map((x) => x.isEmriId).sort((x, y) => x - y), beklenen, `${ad}: önizleme`);
      if (beklenen.length === 0) return;
      const r = await o.istek(o.c.mudur, 'POST', `/plan/senaryolar/${String(taslak)}/canliya-al`, { surum, cakismalariKabul: true, dortSaatGerekcesi: 'Deneme gerekçesi' });
      assert.equal(r.statusCode, 409, `${ad}: ${r.body}`);
      const { ayrinti } = r.json<{ ayrinti: KapaliSaatAyrintisi }>();
      assert.deepEqual([ayrinti.neden, ayrinti.isler.map((x) => x.isEmriId).sort((x, y) => x - y)], ['kapali-saat', beklenen], `${ad}: canlıya alma`);
    };
    // Bugün 23:59'da kapatılıp 00:01'de canlıya almak: saklanan eski düzenin son günü dün değil evvelsi gündür.
    await sahip().sorgu('ALTER TABLE vardiya_duzen_gecmisi DISABLE TRIGGER USER');
    const gunIlerlet = () => sahip().sorgu('UPDATE vardiya_duzen_gecmisi SET son_gun = son_gun - 1');
    const geriAl = () => sahip().sorgu('UPDATE vardiya_duzen_gecmisi SET son_gun = son_gun + 1');
    const merkezVardiyalari = async (acik: boolean) => {
      for (let gun = 1; gun <= 7; gun++) for (const vardiyaId of [gd, gc]) await o.tamam(o.c.yonetici, 'POST', '/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun, vardiyaId, acik });
    };
    const kisiVardiyasi = (vardiyaId: number | null) => o.tamam(o.c.yonetici, 'POST', `/kisi-vardiyalari/${String(kisi)}/belirle`, { vardiyaId });
    await uyaranlar('düzen yerinde');
    await merkezVardiyalari(false);
    await uyaranlar('merkez, aynı gün', a);
    await gunIlerlet();
    await uyaranlar('merkez, ertesi gün', a);
    await geriAl();
    await merkezVardiyalari(true);
    await kisiVardiyasi(null);
    await uyaranlar('kişi, aynı gün', b);
    await gunIlerlet();
    await uyaranlar('kişi, ertesi gün', b);
    // Hiç vardiyası olmamış merkez tanımsız kalır; öteki okumalar kaldırılmış vardiyayı bugünkü gibi tanımsız sayar.
    const tanimli = async (k: TakvimKaynagi, yalnizDuzen: boolean) =>
      [...(await o.vt().tx((db) => calismaTakvimleri(db, [k], { baslangic: bugun, bitis: g(7) }, yalnizDuzen))).values()][0]?.vardiyaTanimli;
    assert.equal(await tanimli({ tur: 'istasyon', id: bosIstasyon }, true), false);
    assert.deepEqual([await tanimli({ tur: 'kisi', id: kisi }, true), await tanimli({ tur: 'kisi', id: kisi }, false)], [true, false]);
    await geriAl();
    await kisiVardiyasi(gd);
    await uyaranlar('geri açıldı');
    // Onaylanınca kapatılmış merkezin işi de seçilen saatiyle yayınlanır, geride kalmaz.
    const yeri = o.yer(await o.planOku(taslak), a);
    await merkezVardiyalari(false);
    await gunIlerlet();
    await o.tamam(o.c.mudur, 'POST', `/plan/senaryolar/${String(taslak)}/canliya-al`, { surum, cakismalariKabul: true, dortSaatGerekcesi: 'Deneme gerekçesi', kapaliSaatKabul: [a] });
    const canlida = o.yer(await o.planOku(), a);
    assert.deepEqual([canlida.baslangic, canlida.bitis], [yeri.baslangic, yeri.bitis]);
    await geriAl();
    await merkezVardiyalari(true);
  });

  test('K-11: değişim gününden sonraki güne yazılan ek mesaide plan o günün saatini kullanır ve canlıya alma aynı saati açık sayar', async () => {
    await iptal();
    // Gece vardiyası 2. günden başlayarak molasız 21-07 (10 saat; eskisi 7,5) ve merkez yalnız gündüz çalışır; ek mesai 3. günün gecesinedir.
    const bosIstasyon = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/istasyonlar', { kod: 'VD-I2', ad: 'Deneme VD-I2', isMerkeziId: merkez })).id;
    const bos = (await o.tamam<{ id: number }>(o.c.yonetici, 'POST', '/makineler', { kod: 'VD-MK2', ad: 'Deneme VD-MK2', istasyonId: bosIstasyon })).id;
    const { calisma, surum } = await calismaOku();
    const eksen = (calisma as unknown as { D: { meta: { baslangic: string } } }).D.meta.baslangic;
    const gunu = Math.round((Date.parse(g(3)) - Date.parse(eksen)) / 86_400_000);
    await kaydet({ ...calisma, dataVer: calisma.dataVer + 1, ekMesai: [{ m: String(bos), gun: gunu, vardiya: String(gc) }], param: { ...(calisma['param'] as object), mesaiHafta: 0 } } as Calisma, surum);
    await ileri(2, saat(gc, '21:00', '07:00'), ...hafta(merkez, gd));
    const i = await isAc({ tur: 'makine', id: bos }, 400);
    const calismaSurumu = await planKur();
    const plan = (await calismaOku()).calisma.plan!;
    const [, yer] = Object.entries(plan.ops).find(([, x]) => x.m === String(bos) && x.C - x.S > 60)!;
    // İşin çubuğu ek mesainin yeni saatlerini (21:00-07:00) kapsar: açık dakika ancak onlarla işin süresine varır, eski saat okunsa canlıya alma kapalı saat sorardı.
    assert.ok(yer.S < gunu * 24 + 21 && yer.C > (gunu + 1) * 24 + 7, JSON.stringify(yer));
    const r = await o.istek(o.c.planlama, 'POST', '/plan/planlama-calismasi/canliya-al', { ad: 'Ek mesaili', calismaSurumu, dortSaatGerekcesi: 'Deneme gerekçesi' });
    assert.equal(r.statusCode, 200, r.body);
    const y = o.yer(await o.planOku(), i), a = await acik(y);
    assert.ok(Math.abs(a.dk + 10 * 60 - 4000) <= 2, `vardiya ${String(a.dk)} + ek mesai 600 = 4000: ${y.baslangic} ${y.bitis}`);
    await iptal();
  });

  test('K-27: ileri düzende açılan vardiyanın ek mesaisi, kayıt iptal edilince satırda durur, saat açmaz; liste aynen kaydedilir, yenisi reddedilir', async () => {
    const yeniVardiya = await id("INSERT INTO vardiya (ad, baslangic, bitis, aktif) VALUES ('VD ek', '17:00', '21:00', false) RETURNING id");
    await ileri(2, saat(yeniVardiya, '17:00', '21:00'));
    await isAc({ tur: 'makine', id: makine }, 5);
    let p = await o.taslaktaOner();
    const yaz = async (satirlar: unknown[]) => {
      const r = await o.istek(o.c.planlama, 'POST', `/plan/senaryolar/${String(p.taslak!.id)}/ek-mesai`, { surum: p.taslak!.surum, satirlar });
      if (r.statusCode === 200) p = r.json<PlanCevabi>();
      return r;
    };
    const satir = (n: number) => ({ makineId: makine, gun: g(n), vardiyaId: yeniVardiya });
    const kalan = p.ekMesai!.satirlar.map(({ makineId, gun, vardiyaId }) => ({ makineId, gun, vardiyaId }));
    assert.equal((await yaz([...kalan, satir(1)])).statusCode, 400, 'değişim gününden önce o vardiya yok');
    assert.equal((await yaz([...kalan, satir(5)])).statusCode, 200);
    await iptal();
    const ayni = p.ekMesai!.satirlar.map(({ makineId, gun, vardiyaId }) => ({ makineId, gun, vardiyaId }));
    assert.ok(ayni.some((x) => x.vardiyaId === yeniVardiya));
    assert.equal((await yaz(ayni)).statusCode, 200, 'liste aynen');
    const r = await yaz([...ayni, satir(6)]);
    assert.equal(r.statusCode, 400, r.body);
    assert.match(r.json<{ mesaj: string }>().mesaj, /o gün kullanımda değil/);
  });

  test('K-19: teklif denemesi ve plan seçenekleri değişim gününü geçen ufukta aynı takvimi okur', async () => {
    await ileri(2, YENI_GECE(), ...hafta(merkez, gc));
    const urun = await o.mamulAc();
    await o.yururlugeAlinmisRota(urun, [o.yeniAdim({ kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 0, birimSureDk: 60 })]);
    const t = await o.vt().tx((db) => teklifDene(db, yonetici, { kalemler: [{ malzemeNo: urun, adet: 40 }], gecerlilik: g(30), istenenTermin: null, taslakId: null, taslaklar: [] }));
    const isler = t!.kalemler[0]!.islemler.filter((x) => x.makineId === String(makine));
    assert.ok(isler.length > 0, JSON.stringify(t!.kalemler[0]));
    let toplam = 0;
    for (const x of isler) {
      const a = await acik({ kaynak: { tur: 'makine', id: makine }, baslangic: x.baslangic, bitis: x.bitis } as PlanCevabi['yerlesimler'][number]);
      assert.ok(a.basta, `kapalı saatte başladı: ${x.baslangic}`);
      toplam += a.dk;
    }
    assert.ok(Math.abs(toplam - 2400) <= 2 * isler.length, String(toplam));
    await iptal();
  });
});
