import { describe, expect, it } from 'vitest';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { bolunmezSure, baslikSatiri, dallar, dikkatAcikMi, dikkatKapali, dikkatMetni, hazirlikMetni, isinDurumu, isPaketiMi, kutudaMi, kutuGorunumleri, kutuSatirlari, ustBilgisi, satirEylemi, satirlar, tesiseGore, yapilanDegeri, yarinaCevir, type Bakis, type EylemYetkisi, type Kutu, type Satir } from './kurallar.ts';
import { isHali, paketKartDurumu } from '../hazirlik/kurallar.ts';
import { AN, ornekCevap } from './ornek.ts';
import { durusNedeni, ekipAdi, gonderme, hedefNotu, kumeler, paketMetni, sutunlariKur, vardiyaMetni } from './sutunlar.tsx';

// 4714: Üretim tablosunun kuralları. Veri uydurmadır (ornek.ts).
const c = ornekCevap();
const kur = (b: Bakis, x = c): Satir[] => satirlar(x, dallar(x, b));
const adlar = (l: readonly Satir[]) => l.map((s) => `${s.ust.kod}:${String(s.is?.isEmriId ?? '-')}`);
const dal = (b: Bakis, kod: string) => baslikSatiri(dallar(c, b).find((u) => u.kod === kod)!);
const dikkat = (s: Satir) => dikkatMetni(c, s, HAZIRLIK_MADDE_BILGISI, Date.parse(AN), ekipAdi);

describe('satırlar', () => {
  it('makine bakışı: işi olmayan makine de satırdır, bölünmüş iş iki makinede, makinesi belli olmayan iş istasyon dalında', () => {
    expect(adlar(kur('makine'))).toEqual(['ORN-M1:11', 'ORN-M1:12', 'ORN-M1:13', 'ORN-M2:13', 'ORN-M3:-', 'ORN-S3:-', 'ORN-S2:14']);
  });
  it('emir bakışı: iş bir kez, operasyon sırasıyla; emir satırında adet toplanmaz', () => {
    expect(adlar(kur('emir'))).toEqual(['ORN-UE-1:11', 'ORN-UE-1:13', 'ORN-UE-2:12', 'ORN-UE-3:14']);
    expect(dal('emir', 'ORN-UE-1').hedef).toBeNull();
  });
  it('kişi bakışı: toplam sunucunun kişi satırıdır; işi olmayan hedefli kişi ve atanmamış işler görünür', () => {
    expect(adlar(kur('kisi'))).toEqual(['ORN Kişi A:11', 'ORN Kişi A:13', 'ORN Kişi B:-', 'Atanmadı:12', 'Atanmadı:14']);
    expect(dal('kisi', 'ORN Kişi A').hedef).toEqual({ planlanan: 40, yapilan: 12, planDisi: 0, hedefsiz: 0, fark: -5, kesin: 40, neden: null });
  });
  it('bölünmüş işin hedefi makinede kendi payı, emirde paylarının toplamı; farkı bilinmeyen pay sıfır sayılmaz', () => {
    const m = kur('makine').filter((s) => s.is?.isEmriId === 13).map((s) => s.hedef);
    expect(m).toEqual([{ planlanan: 20, yapilan: 4, planDisi: 0, hedefsiz: 0, fark: null, kesin: 20, neden: null }, { planlanan: 30, yapilan: 6, planDisi: 0, hedefsiz: 0, fark: null, kesin: 30, neden: null }]);
    expect(kur('emir').find((s) => s.is?.isEmriId === 13)!.hedef).toEqual({ planlanan: 50, yapilan: 10, planDisi: 0, hedefsiz: 0, fark: null, kesin: 50, neden: null });
  });
});

describe('kutular', () => {
  const kalan = (b: Bakis, k: Kutu, x = c) => adlar(kur(b, x).filter(kutudaMi(x, k)));
  const duran = { ...c, makine: { ...c.makine!, durumlar: c.makine!.durumlar.map((d) => (d.makineId === 2 ? { ...d, durum: 'durdu' as const } : d)) } };
  it('kutu, sayısını yazdığı kümeyi bırakır', () => {
    expect(kalan('makine', 'calisan')).toEqual(['ORN-M1:11', 'ORN-M1:12', 'ORN-M1:13']);
    expect(kalan('makine', 'duran', duran)).toEqual(['ORN-M2:13']);
    // Arızalı makine plansız duruş kutusunda değil, bakım kutusundadır.
    expect(kalan('makine', 'duran')).toEqual([]);
    expect(kalan('makine', 'geride')).toEqual(['ORN-M1:11', 'ORN-M1:12', 'ORN-M1:13']);
    expect(kalan('emir', 'geride')).toEqual(['ORN-UE-1:11']);
    expect(kalan('emir', 'eksik')).toEqual(['ORN-UE-2:12']);
    expect(kalan('emir', 'sapma')).toEqual(['ORN-UE-1:11']);
    expect(kalan('makine', 'bakim')).toEqual(['ORN-M2:13', 'ORN-M3:-']);
    expect(kalan('emir', 'cagri')).toEqual(['ORN-UE-1:13']);
  });
  it('sayılar ve birimleri; eksik ve sapan iş sayısı süzülen iş sayısıdır', () => {
    const g = kutuGorunumleri(c);
    expect(g.map((x) => [x.kutu, x.deger, x.alt])).toEqual([
      ['calisan', '1 / 3', 'OEE %50'], ['geride', '22 / 90', '3 hatalı\n1 makine geride'], ['duran', '0', 'Bugün 1 sa 35 dk\n0 planlı duruş'], ['eksik', '1', '1 iş uyarılı'],
      ['sapma', '1', '1 açık olay'], ['bakim', '2', '1 arıza, 1 geciken bakım'], ['cagri', '1', '1 yükseltildi'],
    ]);
    for (const k of ['eksik', 'sapma'] as const) expect(String(kalan('emir', k).length)).toBe(g.find((x) => x.kutu === k)!.deger);
  });
  it('planı olmayan günün hedefi çizgidir, sıfır değil', () => {
    const p = { ...c, ozet: { ...c.ozet, hedef: { ...c.ozet.hedef!, planlanan: null } } };
    expect(kutuGorunumleri(p).find((x) => x.kutu === 'geride')!.deger).toBe('22 / —');
  });
  it('4953: plan dışı üretim orana girmez; kutuda, makine satırında, işte ve CSV değerinde ayrı yazılır', () => {
    const kaynaklar = c.hedef!.kaynaklar.map((k) => (k.tur === 'makine' && k.id === 2 ? { ...k, isler: k.isler.concat({ ...k.isler[0]!, isEmriId: 12, planlanan: null, kesin: 95, yapilan: 90, planDisi: true }) } : k));
    const p = tesiseGore({ ...c, hedef: { kaynaklar } }, null);
    expect(kutuGorunumleri(p).find((x) => x.kutu === 'geride')).toMatchObject({ deger: '22 / 90', alt: '90 plan dışı\n3 hatalı\n1 makine geride' });
    const m2 = baslikSatiri(dallar(p, 'makine').find((u) => u.kod === 'ORN-M2')!);
    expect(m2.hedef).toEqual({ planlanan: 30, yapilan: 6, planDisi: 90, hedefsiz: 0, fark: null, kesin: 30, neden: null });
    expect(yapilanDegeri(m2.hedef!)).toBe('6 · 90 plan dışı');
    const is12 = kur('emir', p).find((s) => s.is?.isEmriId === 12)!.hedef!;
    expect([is12.planlanan, yapilanDegeri(is12)]).toEqual([null, '90 plan dışı']);
    expect(yapilanDegeri({ planlanan: 30, yapilan: 6, planDisi: 0, hedefsiz: 0 })).toBe(6);
  });
  it('4953: yalnız kişiye planlı iş kişi bakışında orandadır, makine bakışında "hedefsiz" yazılır', () => {
    const kaynaklar = c.hedef!.kaynaklar.map((k) => (k.tur === 'makine' ? { ...k, isler: k.isler.map((i) => (i.isEmriId === 11 ? { ...i, planlanan: null, planDisi: true } : i)) } : k));
    const p = { ...c, hedef: { kaynaklar } };
    const kisi = { planlanan: 40, yapilan: 12, planDisi: 0, hedefsiz: 0, fark: -5, kesin: 40, neden: null };
    expect(baslikSatiri(dallar(p, 'kisi').find((u) => u.kod === 'ORN Kişi A')!).hedef).toEqual(kisi);
    expect(kur('kisi', p).find((s) => s.is?.isEmriId === 11)!.hedef).toEqual(kisi);
    const makinede = kur('makine', p).find((s) => s.is?.isEmriId === 11)!.hedef!;
    expect([makinede.planDisi, makinede.hedefsiz, yapilanDegeri(makinede)]).toEqual([0, 12, expect.stringMatching(/^12.*hedefsiz$/)]);
  });
  it('makinesi yazılmamış çağrı istasyonunun makinelerine düşer', () => {
    const p = { ...c, makine: { ...c.makine!, cagrilar: c.makine!.cagrilar.map((x) => ({ ...x, makineId: null, istasyonId: 2 })) } };
    expect(dallar(p, 'makine').filter((u) => (ustBilgisi(p, u)?.cagrilar.length ?? 0) > 0).map((u) => u.kod)).toEqual(['ORN-M3']);
  });
  it('makinesiz istasyonun çağrısı ve arızası kendi satırındadır; açık çağrı kutusu onu da listeler, süren hedefi ve bakımı uydurulmaz', () => {
    const cagri = { ...c.makine!.cagrilar[0]!, id: 'c2', makineId: null, istasyonId: 3 };
    const p = { ...c, istasyonlar: [{ ...c.istasyonlar[0]!, dikkat: 'cagri' as const, isler: [14] }], isler: c.isler.map((i) => (i.isEmriId === 14 ? { ...i, istasyonId: 3 } : i)), makine: { ...c.makine!, cagrilar: [...c.makine!.cagrilar, cagri] } };
    expect(adlar(kur('makine', p)).slice(-2)).toEqual(['ORN-M3:-', 'ORN-S3:14']);
    expect(adlar(kur('makine', p).filter(kutudaMi(p, 'cagri')))).toEqual(['ORN-M2:13', 'ORN-S3:14']);
    expect(adlar(kur('emir', p).filter(kutudaMi(p, 'cagri')))).toEqual(['ORN-UE-1:13', 'ORN-UE-3:14']);
    const s = baslikSatiri(dallar(p, 'makine').find((u) => u.kod === 'ORN-S3')!);
    expect(dikkatMetni(p, s, HAZIRLIK_MADDE_BILGISI, Date.parse(AN), ekipAdi)!.metin).toMatch(/^Çağrı: /);
    expect([s.hedef, ustBilgisi(p, s.ust)!.bakim, ustBilgisi(p, s.ust)!.oee]).toEqual([null, null, null]);
    expect(['calisan', 'duran', 'bakim', 'geride'].flatMap((k) => kur('makine', p).filter(kutudaMi(p, k as Kutu)).filter((x) => x.ust.kod === 'ORN-S3'))).toEqual([]);
  });
  it('açık çağrı süzgecinde arızalı makinenin çağrısı yazılır; süre satır sonunda bölünmez', () => {
    const s = baslikSatiri(dallar(c, 'makine').find((u) => u.kod === 'ORN-M2')!);
    const yazi = (kutu: Kutu | null) => dikkatMetni(c, s, HAZIRLIK_MADDE_BILGISI, Date.parse(AN), ekipAdi, kutu)!.metin;
    expect([yazi(null), yazi('bakim'), yazi('cagri')]).toEqual(['Arıza: İş mili sesi', 'Arıza: İş mili sesi', 'Çağrı: Bakım 20 dk']);
    expect(bolunmezSure('Çağrı: Kalite 2 g 20 sa')).toBe('Çağrı: Kalite 2\u00a0g\u00a020\u00a0sa');
    expect(bolunmezSure('3 madde yok')).toBe('3 madde yok');
  });
  // Test 5 kabul K4: kutunun saydığı her çağrı listede bulunur; aynı çağrı iki makinede görünse de sayı çağrıların sayısıdır.
  it('açık çağrı kutusunun sayısı listelenen çağrıların sayısıdır: üç bakışta ve tesis seçiliyken; yeri bilinmeyen çağrı kendi satırında', () => {
    const temel = c.makine!.cagrilar[0]!;
    const cagrilar = [temel, { ...temel, id: 'c2', makineId: null }, { ...temel, id: 'c3', makineId: null, istasyonId: 3 }, { ...temel, id: 'c4', makineId: null, istasyonId: null }];
    const p = tesiseGore({ ...c, makine: { ...c.makine!, cagrilar } }, null);
    // Emir ve kişi bakışında çağrı, makinesindeki ya da istasyonundaki işin satırıyla görünür.
    const iste = (x: typeof p, i: NonNullable<Satir['is']>) => x.makine!.cagrilar.filter((k) => (k.makineId === null ? k.istasyonId === i.istasyonId : i.makineler.includes(k.makineId)));
    const listelenen = (x: typeof p, b: Bakis) => [...new Set(kutuSatirlari(x, b, 'cagri').flatMap((s) => (ustBilgisi(x, s.ust)?.cagrilar ?? (s.is === null ? [] : iste(x, s.is))).map((k) => k.id)))].sort();
    for (const b of ['makine', 'emir', 'kisi'] as const) {
      expect(listelenen(p, b), b).toEqual(['c1', 'c2', 'c3', 'c4']);
      const kendi = kutuSatirlari(p, b, 'cagri').map((s) => s.anahtar);
      expect(new Set(kendi).size, `${b}: satır yinelenmez`).toBe(kendi.length);
    }
    expect(p.ozet.makine!.acikCagri).toBe(4);
    expect(dallar(p, 'makine').filter((u) => u.kod === 'Yeri belli değil')).toHaveLength(1);
    const s3 = tesiseGore(p, (kod) => kod === 'ORN-S3');
    expect([s3.ozet.makine!.acikCagri, ...(['makine', 'emir', 'kisi'] as const).map((b) => listelenen(s3, b))]).toEqual([1, ['c3'], ['c3'], ['c3']]);
    expect(kutuSatirlari(p, 'emir', null).some((s) => s.ust.istasyon?.kod === 'ORN-S3')).toBe(false);
  });
  it('kapalı bölümün kutusu ve sütun kümesi yoktur', () => {
    const k = ornekCevap(['hazirlik', 'bakim', 'makine']);
    expect(kutuGorunumleri(k).map((x) => x.kutu)).toEqual(['geride', 'sapma']);
    expect(kumeler(k)).toEqual(['ozet', 'plan', 'sapma', 'hepsi']);
  });
});

describe('tesis seçimi', () => {
  it('kalan makine ve işlerden yeniden sayar; tesis OEE\'si uydurulmaz, seçim yokken sunucununki durur', () => {
    const t = tesiseGore(c, (kod) => kod === 'ORN-S2');
    expect(t.makineler.map((m) => m.id)).toEqual([3]);
    expect(t.isler.map((i) => i.isEmriId)).toEqual([14]);
    expect(t.ozet).toEqual({
      makine: { toplam: 1, calisiyor: 0, plansizDurus: 0, planliDurus: 0, acikCagri: 0, yukseltilenCagri: 0, arizali: 0 },
      hedef: { planlanan: null, yapilan: 0, planDisi: 0, hedefsiz: 0 }, sapma: { is: 0, olay: 1 }, hazirlik: { eksikIs: 0, uyariliIs: 0 }, bakim: { ariza: 0, geciken: 1 },
    });
    expect(t.makine!.oee.tesis.oee).toBeNull();
    expect(t.hedef!.kaynaklar.map((k) => k.ad)).toEqual(['ORN Kişi B']);
    expect(tesiseGore(c, null).ozet).toEqual(c.ozet);
    expect(tesiseGore(c, null).makine!.oee.tesis.oee).toBe(0.5);
    const v = { ...c, makine: { ...c.makine!, oee: { ...c.makine!.oee, vardiyasiz: 2 } } };
    const calisan = (x: typeof c) => kutuGorunumleri(x).find((k) => k.kutu === 'calisan')?.alt;
    expect([calisan(v), calisan(c)]).toEqual(['OEE %50, vardiyasız 2 makine hesapta yok', 'OEE %50']);
    expect(tesiseGore(v, (kod) => kod === 'ORN-S2').makine!.oee.vardiyasiz).toBe(0);
  });
  it('makinesiz istasyon ve duruş süresi seçili tesisle süzülür', () => {
    const t = tesiseGore(c, (kod) => kod === 'ORN-S3');
    expect([t.makineler, t.istasyonlar.map((i) => i.kod), t.makine!.plansizDuruslar]).toEqual([[], ['ORN-S3'], []]);
    expect(tesiseGore(c, (kod) => kod === 'ORN-S1').makine!.plansizDuruslar).toEqual([{ istasyonId: 1, dakika: 95 }]);
    expect(kutuGorunumleri(t).find((x) => x.kutu === 'duran')!.alt).toBe('0 planlı duruş');
  });
  it('işe bağlı olmayan sapma: plan olayı her tesiste, emir olayı emrin işleri o tesisteyse durur', () => {
    const olay = (id: number, uretimEmriId: number | null) => ({
      id, tur: uretimEmriId === null ? 'bayat-plan' as const : 'geciken-emir' as const, konu: uretimEmriId === null ? 'plan' as const : 'uretim_emri' as const, isEmriId: null, uretimEmriId,
      emirNo: null, opNo: null, istasyon: null, kaynak: null, deger: 1, kalanAdet: null, planaGore: false, dayanakAni: null, nedenler: [], acilis: AN, kapanis: null,
    });
    const x = ornekCevap();
    x.sapma = { isler: [], olaylar: [], eksikIsler: [olay(1, null), olay(2, 1), olay(3, 3), olay(4, 99)] };
    const t = tesiseGore(x, (kod) => kod === 'ORN-S2');
    expect(t.sapma!.eksikIsler.map((o) => o.id)).toEqual([1, 3, 4]);
    expect(t.ozet.sapma).toEqual({ is: 0, olay: 3 });
  });
});

describe('yazılar', () => {
  it('nedeni girilmemiş duruş yazılır; çalışan ve planlı duran makinede yazılmaz', () => {
    const neden = (o: object) => durusNedeni({ ust: { ...dal('makine', 'ORN-M2').ust, durum: { ...c.makine!.durumlar[1]!, ...o } } });
    expect([neden({}), neden({ neden: null, durum: 'durdu' }), neden({ neden: null, durum: 'calisiyor' }), neden({ neden: null, durum: 'planli-durus' })]).toEqual(['Takım kırıldı', 'Neden girilmedi', null, null]);
  });
  it('kesin hedef plandakinden farklıysa, hedef yoksa nedeni; bekleyen işin planı kesine katılır', () => {
    const k = c.hedef!.kaynaklar[0]!;
    const h = (isler: typeof k.isler, neden: string | null = null) => dallar({ ...c, hedef: { kaynaklar: [{ ...k, neden, isler }] } }, 'makine')[0]!.hedef!;
    const [a, b] = [k.isler[0]!, k.isler[1]!];
    expect(hedefNotu(h([a, b]))).toBeNull();
    expect(hedefNotu(h([{ ...a, kesin: 31 }, { ...b, kesin: null }]))).toBe('kesin 51');
    expect(hedefNotu(h([{ ...a, planlanan: null, kesin: null, neden: 'Çevrim süresi yok' }]))).toBe('Çevrim süresi yok');
    expect(hedefNotu(h([], 'Vardiya tanımlı değil'))).toBe('Vardiya tanımlı değil');
  });
  it('vardiya, net süre ve doluluk; vardiyası olmayanda neden', () => {
    const k = c.hedef!.kaynaklar[0]!;
    expect(vardiyaMetni({ ...k, doluluk: 79.6 })).toBe('08:00–17:00 · 8 sa 30 dk net · %80 dolu');
    expect(vardiyaMetni({ ...k, vardiya: null, vardiyaDk: null, neden: 'Vardiya tanımlı değil' })).toBe('Vardiya tanımlı değil');
    expect(vardiyaMetni(null)).toBeNull();
  });
  it('iş satırının dikkati: sapma süresiyle, tek eksik adıyla, uyarı ve ilk parça', () => {
    const m = Object.fromEntries(kur('emir').map((s) => [s.is!.isEmriId, dikkat(s)]));
    expect(m[11]!.metin).toMatch(/^\S.* 1 sa 35 dk$/);
    expect(m[12]).toEqual({ metin: 'Malzeme yok', ton: 'stop' });
    expect(m[13]).toEqual({ metin: '1 madde uyarılı', ton: 'hold' });
    expect(m[14]).toEqual({ metin: 'İlk parça bekliyor', ton: 'hold' });
  });
  it('uyarısı olmayan satır, göremediği bölümü adıyla yazar; hepsi kapalıysa sütun yoktur', () => {
    const bul = (k: Parameters<typeof ornekCevap>[0], b: Bakis, is: boolean) => { const p = ornekCevap(k); return dikkatKapali(p, satirlar(p, dallar(p, b)).find((s) => (s.is !== null) === is) ?? baslikSatiri(dallar(p, b)[0]!)); };
    expect(bul([], 'makine', true)).toBeNull();
    expect(bul(['hazirlik', 'bakim'], 'makine', true)).toBe('Yetki dışı: hazırlık');
    expect(bul(['hazirlik', 'bakim'], 'makine', false)).toBe('Yetki dışı: arıza ve bakım');
    expect(bul(['bakim', 'sapma', 'makine'], 'makine', false)).toBe('Yetki dışı: arıza ve bakım, sapma, çağrı');
    expect(bul(['bakim', 'hedef'], 'emir', false)).toBeNull();
    expect(dikkatAcikMi(ornekCevap(['sapma', 'hazirlik']), 'emir')).toBe(false);
    expect(dikkatAcikMi(ornekCevap(['sapma', 'hazirlik']), 'makine')).toBe(true);
    expect(dikkatAcikMi(ornekCevap(['sapma']), 'emir')).toBe(true);
  });
  it('dikkat sütunu: bütün kaynakları kapalıysa kurulmaz; dışa aktarılan metin de görünmeyen bölümü yazar', () => {
    const p = ornekCevap(['sapma', 'hazirlik']);
    const sutun = (b: Bakis) => sutunlariKur(p, b, Date.parse(AN)).find((s) => s.anahtar === 'dikkat');
    expect(sutun('emir')).toBeUndefined();
    const csv = sutun('makine')?.csv;
    expect(csv ? csv(satirlar(p, dallar(p, 'makine')).find((s) => s.is !== null)!) : null).toBe('Yetki dışı: sapma, hazırlık');
  });
  it('yalnız terminale gönderilmemiş iş eksik madde diye yazılmaz', () => {
    const s = kur('emir').find((x) => x.is!.isEmriId === 12)!;
    expect(dikkat({ ...s, hazirlik: { ...s.hazirlik!, maddeler: [{ madde: 'yayin', hal: 'eksik' }] } })).toEqual({ metin: 'Terminale gönderilmedi', ton: 'hold' });
  });
  it('makine satırının dikkati: arıza başlığı, geciken bakım; işlerinin sapması', () => {
    expect(dikkat(dal('makine', 'ORN-M2'))).toEqual({ metin: 'Arıza: İş mili sesi', ton: 'stop' });
    expect(dikkat(dal('makine', 'ORN-M3'))).toEqual({ metin: 'Bakım gecikti', ton: 'hold' });
    expect(dikkat(dal('makine', 'ORN-M1'))!.ton).toBe('stop');
  });
  it('hazırlık yazısı: dalda iş, işte madde sayar', () => {
    expect(hazirlikMetni(c, dal('makine', 'ORN-M1'))).toEqual({ metin: '1 iş eksik', ton: 'stop' });
    expect(hazirlikMetni(c, dal('makine', 'ORN-M2'))).toEqual({ metin: '1 iş uyarılı', ton: 'hold' });
    expect(hazirlikMetni(c, dal('makine', 'ORN-M3'))).toBeNull();
    expect(hazirlikMetni(c, kur('emir')[0]!)).toEqual({ metin: '1 / 1 madde', ton: 'run' });
  });
  it('5363: gereken maddesi olmayan işte "0 / 0 madde" değil işin terminaldeki yeri; hazır ama gönderilmemiş iş satırında ve dalında söylenir', () => {
    const s = kur('emir').find((x) => x.is!.isEmriId === 12)!;
    const metin = (h: Partial<NonNullable<Satir['hazirlik']>>, durum: 'bekliyor' | 'calisiyor' | 'tamam' = 'bekliyor') =>
      hazirlikMetni(c, { ...s, is: { ...s.is!, durum }, hazirlik: { ...s.hazirlik!, maddeler: [{ madde: 'yayin', hal: 'gerekmez' }], eksik: 0, uyari: 0, tamam: 0, gerekli: 0, ...h } })?.metin;
    expect([metin({ paket: null }), metin({ paket: 'draft' }), metin({ paket: 'published' }), metin({ paket: 'published', gonderilecek: 'degisti' }), metin({ paket: 'done' }), metin({ paket: null }, 'tamam')])
      .toEqual(['Gönderilmedi', 'Gönderilmedi', 'Terminalde', 'Değişti, gönderilmedi', 'Bitti', 'Bitti']);
    expect(metin({ paket: 'draft', maddeler: [{ madde: 'yayin', hal: 'muaf' }] })).toBe('Gönderilmedi');
    // Başlamış iş gönderilecek iş değildir.
    expect([metin({ paket: null }, 'calisiyor'), metin({ paket: 'draft' }, 'calisiyor'), metin({ paket: 'published' }, 'calisiyor')]).toEqual([undefined, undefined, 'Terminalde']);
    const dolu = { tamam: 5, gerekli: 5 };
    expect([metin({ ...dolu, paket: 'draft' }), metin({ ...dolu, paket: 'published' }), metin({ ...dolu, paket: 'draft' }, 'calisiyor'), metin({ ...dolu, tamam: 4, eksik: 1, paket: 'draft' })])
      .toEqual(['5 / 5 madde, gönderilmedi', '5 / 5 madde', '5 / 5 madde', '4 / 5 madde']);
    // Dal: iki makinede duran 13 bir kez, başlamış 11 ve kalite kararı bekleyen 14 hiç sayılmaz.
    const kapali = ornekCevap();
    kapali.hazirlik!.isler = kapali.hazirlik!.isler.map((h) => ({ ...h, maddeler: [{ madde: 'yayin' as const, hal: 'gerekmez' as const }], eksik: 0, uyari: 0, tamam: 0, gerekli: 0, paket: 'draft' as const, ...(h.isEmriId === 14 ? { terminaleGitmez: true } : {}) }));
    const dalin = (b: Bakis, kod: string) => hazirlikMetni(kapali, baslikSatiri(dallar(kapali, b).find((u) => u.kod === kod)!))?.metin;
    expect([dalin('makine', 'ORN-M1'), dalin('makine', 'ORN-M2'), dalin('emir', 'ORN-UE-1'), dalin('emir', 'ORN-UE-3')]).toEqual(['2 iş gönderilmedi', '1 iş gönderilmedi', '1 iş gönderilmedi', 'Tamam']);
    // Paketi bitmiş, durumu henüz bekleyen iş dalda gönderilmemiş sayılmaz.
    kapali.hazirlik!.isler = kapali.hazirlik!.isler.map((h) => ({ ...h, paket: 'done' as const }));
    expect([dalin('makine', 'ORN-M1'), dalin('emir', 'ORN-UE-1')]).toEqual(['Tamam', 'Tamam']);
  });
  // Aynı iş Hazırlık listesinin girdisiyle ve panonun girdisiyle okunur; iki ekran aynı durumu yazar.
  it('hazırlık durumu, Hazırlık listesinin durumudur: sekiz hâl', () => {
    const m = (hal: 'tamam' | 'eksik' | 'uyari') => [{ madde: 'malzeme' as const, hal }, { madde: 'yayin' as const, hal: 'eksik' as const }, { madde: 'cnc' as const, hal: 'gerekmez' as const }];
    const haller = [
      ['draft', 'bekliyor', m('eksik'), 'eksik'], ['draft', 'bekliyor', m('uyari'), 'uyarili'], ['draft', 'bekliyor', m('tamam'), 'hazir'], [null, 'bekliyor', m('tamam'), 'hazir'],
      ['published', 'bekliyor', m('tamam'), 'terminalde'], ['published', 'bekliyor', m('eksik'), 'eksik'], ['published', 'calisiyor', m('eksik'), 'terminalde'], ['done', 'tamam', m('tamam'), 'biten'],
    ] as const;
    for (const [paket, durum, maddeler, beklenen] of haller) {
      const s = kur('emir').find((x) => x.is!.isEmriId === 12)!;
      expect(isinDurumu({ is: { ...s.is!, durum }, hazirlik: { ...s.hazirlik!, paket, maddeler: [...maddeler] } })).toBe(beklenen);
      const sonuc = durum === 'calisiyor' ? { state: 'running' as const } : null;
      const kart = paketKartDurumu({ status: paket ?? 'draft' }, sonuc);
      const satir = { paket: { dirty: paket === null }, sonuc: null, durum: kart, bitti: kart === 'done' };
      expect(isHali(satir, maddeler.map((x) => ({ madde: x.madde, hal: x.hal === 'uyari' ? 'eksik' : x.hal, uyarir: x.hal === 'uyari' })), String).durum).toBe(beklenen);
    }
    expect(isinDurumu(dal('makine', 'ORN-M1'))).toBeNull();
  });
  it('paket: gönderildikten sonra değişen "Terminalde" yazmaz', () => {
    const h = kur('emir')[0]!.hazirlik!;
    expect([h, { ...h, uyariylaGitti: true }, { ...h, eksikleGitti: true, uyariylaGitti: true }, { ...h, gonderilecek: 'degisti' as const, eksikleGitti: true }, { ...h, gonderilecek: 'cizimsiz' as const }, { ...h, paket: null }, null].map(paketMetni))
      .toEqual(['Terminalde', 'Uyarıyla gönderildi', 'Eksikle gönderildi', 'Değişti, gönderilmedi', 'Değişti, gönderilmedi', null, null]);
  });
  it('en yakın bakım: hiç yapılmamış plan önce gelir', () => {
    const y = ornekCevap();
    y.bakim!.planlar.push({ id: 'p3', makineId: 1, baslik: 'Kayış', sonraki: null, kalanGun: null, durum: 'gecikti' });
    expect(ustBilgisi(y, dallar(y, 'makine')[0]!)!.bakim!.id).toBe('p3');
    expect(ustBilgisi(c, dallar(c, 'makine')[0]!)!.bakim!.id).toBe('p2');
  });
});

describe('işlem', () => {
  const HEPSI: EylemYetkisi = { hazirlik: true, gonder: true, bakim: true };
  const is = (id: number) => kur('emir').find((s) => s.is!.isEmriId === id)!;
  const hazirla = (o: Partial<NonNullable<Satir['hazirlik']>>, y = HEPSI) => satirEylemi(c, { ...is(12), hazirlik: { ...is(12).hazirlik!, ...o } }, y);

  it('bekleyen işin sıradaki adımı: eksikse hazırla, terminaldeyse geri çek; süren işte düğme yok', () => {
    expect([11, 12, 13].map((id) => satirEylemi(c, is(id), HEPSI))).toEqual([null, 'hazirla', 'geri-cek']);
    const duran = (id: number, hazirlikDurdu?: boolean) => satirEylemi(c, { ...is(id), is: { ...is(id).is!, durum: 'durdu', ...(hazirlikDurdu === undefined ? {} : { hazirlikDurdu }) } }, HEPSI);
    expect([12, 13].map((id) => duran(id, true)), 'hazırlığı durmuş iş başlamamıştır').toEqual(['hazirla', 'geri-cek']);
    expect([12, 13].map((id) => duran(id)), 'başladıktan sonra duran iş').toEqual([null, null]);
  });
  it('5344: hazırlığı durmuş iş her paket hâlinde bekleyen işle aynı işlemi, hazırlık yazısını ve iş durumunu verir', () => {
    const sutun = sutunlariKur(c, 'emir', Date.parse(AN)).find((x) => x.anahtar === 'isDurumu')!;
    const madde = (malzeme: 'tamam' | 'eksik', hal: 'eksik' | 'gerekmez') => [{ madde: 'malzeme' as const, hal: malzeme }, { madde: 'yayin' as const, hal }];
    for (const paket of [null, 'draft', 'published', 'done'] as const) for (const gonderilecek of [null, 'degisti'] as const) for (const maddeler of [[], madde('tamam', 'eksik'), madde('tamam', 'gerekmez'), madde('eksik', 'gerekmez')]) for (const planlanmadi of [false, true]) {
      const okunan = (hal: Partial<NonNullable<Satir['is']>>) => {
        const s = { ...is(12), is: { ...is(12).is!, ...hal }, hazirlik: { ...is(12).hazirlik!, eksik: 0, gerekli: maddeler.length, tamam: 0, paket, gonderilecek, maddeler, planlanmadi } };
        return [satirEylemi(c, s, HEPSI), hazirlikMetni(c, s), isinDurumu(s), sutun.csv === false ? null : sutun.csv?.(s)];
      };
      expect(okunan({ durum: 'durdu', hazirlikDurdu: true }), JSON.stringify({ paket, gonderilecek, maddeler, planlanmadi })).toEqual(okunan({ durum: 'bekliyor' }));
    }
  });
  // Satırlar: madde hâli, [paket yok, taslak, gönderilmiş, değişmiş, çizimsiz, bitmiş]; sonra aynısı sürerken ve duraklıyken.
  it('5363: "terminale gönderildi" maddesi şablonda kapalıyken de iş gönderilir ve geri çekilir; açıkken sonuç değişmez', () => {
    const PAKETLER = [{ paket: null }, { paket: 'draft' }, { paket: 'published' }, { paket: 'published', gonderilecek: 'degisti' }, { paket: 'published', gonderilecek: 'cizimsiz' }, { paket: 'done' }] as const;
    const sira = (hal: 'eksik' | 'tamam' | 'gerekmez', durum: 'bekliyor' | 'calisiyor' | 'durakli' = 'bekliyor') => PAKETLER.map((p) => satirEylemi(c, {
      ...is(12), is: { ...is(12).is!, durum }, hazirlik: { ...is(12).hazirlik!, maddeler: [{ madde: 'malzeme', hal: 'tamam' }, { madde: 'yayin', hal }], eksik: hal === 'eksik' ? 1 : 0, ...p },
    }, HEPSI));
    expect(sira('gerekmez')).toEqual(['gonder', 'gonder', 'geri-cek', 'gonder', 'gonder', null]);
    expect(sira('eksik')).toEqual(['hazirla', 'gonder', 'geri-cek', 'gonder', 'gonder', null]);
    expect(sira('tamam')).toEqual(['hazirla', 'gonder', 'geri-cek', 'gonder', 'gonder', null]);
    for (const hal of ['gerekmez', 'eksik'] as const) for (const durum of ['calisiyor', 'durakli'] as const) expect(sira(hal, durum)).toEqual([null, null, null, 'gonder', 'gonder', null]);
  });
  it('5363: madde kapalıyken durduran madde eksikse önce hazırlanır, yalnız uyaran eksikse gönderilir; dikkat yazısı gerçek eksiği sayar', () => {
    const kapali = (hal: 'eksik' | 'uyari') => ({ maddeler: [{ madde: 'malzeme' as const, hal }, { madde: 'yayin' as const, hal: 'gerekmez' as const }], eksik: hal === 'eksik' ? 1 : 0, uyari: hal === 'uyari' ? 1 : 0, paket: 'draft' as const });
    expect([hazirla(kapali('eksik')), hazirla(kapali('uyari'))]).toEqual(['hazirla', 'gonder']);
    expect(dikkat({ ...is(12), is: { ...is(12).is!, dikkat: 'eksik' }, hazirlik: { ...is(12).hazirlik!, ...kapali('eksik') } })?.metin).toBe('Malzeme yok');
  });
  it('5363: kararı bekleyen kalite adımı gönderilmez; yetkisi olmayan ve istasyonsuz işte madde kapalıyken de "Gönder" yok', () => {
    const kapali = { maddeler: [], eksik: 0, gerekli: 0, tamam: 0, paket: null };
    expect(hazirla({ ...kapali, terminaleGitmez: true })).toBeNull();
    expect(hazirlikMetni(c, { ...is(12), hazirlik: { ...is(12).hazirlik!, ...kapali, terminaleGitmez: true } })).toBeNull();
    const yayinKapali = { ...kapali, maddeler: [{ madde: 'yayin' as const, hal: 'gerekmez' as const }] };
    expect([hazirla(yayinKapali), hazirla(yayinKapali, { ...HEPSI, gonder: false }), hazirla(yayinKapali, { ...HEPSI, hazirlik: false })]).toEqual(['gonder', 'hazirla', null]);
    expect(satirEylemi(c, { ...is(12), is: { ...is(12).is!, istasyonId: null, istasyon: null }, hazirlik: { ...is(12).hazirlik!, ...yayinKapali } }, HEPSI)).toBe('hazirla');
  });
  it('değişmiş paket yeniden gönderilir: beklerken ve sürerken; biten işte, göndermeyen kişide değil', () => {
    const h = { maddeler: [], eksik: 0, paket: 'published' as const, gonderilecek: 'degisti' as const };
    expect(hazirla(h)).toBe('gonder');
    expect(hazirla({ ...h, paket: 'done' })).toBeNull();
    expect(hazirla(h, { ...HEPSI, gonder: false })).toBeNull();
    expect(hazirla(h, { ...HEPSI, hazirlik: false })).toBe('geri-cek');
    const suren = { ...is(11), hazirlik: { ...is(11).hazirlik!, gonderilecek: 'cizimsiz' as const } };
    expect(satirEylemi(c, suren, HEPSI)).toBe('gonder');
    expect(satirEylemi(c, suren, { ...HEPSI, gonder: false })).toBeNull();
    expect(satirEylemi(c, suren, { ...HEPSI, hazirlik: false })).toBeNull();
    // İstasyonu kalkmış iş terminale gidemez: beklerken geri çekilir, sürerken işlemi yoktur.
    const yersiz = (s: Satir): Satir => ({ ...s, is: { ...s.is!, istasyonId: null, istasyon: null } });
    expect(satirEylemi(c, yersiz(suren), HEPSI)).toBeNull();
    expect(satirEylemi(c, yersiz({ ...suren, is: { ...suren.is!, durum: 'bekliyor' }, hazirlik: { ...suren.hazirlik!, paket: 'published', maddeler: [] } }), HEPSI)).toBe('geri-cek');
    expect(satirEylemi(c, { ...suren, is: { ...suren.is!, durum: 'tamam' } }, HEPSI)).toBeNull();
  });
  it('istasyonu atanmamış iş gönderilmez, hazırlanır', () => {
    const s = { ...is(12), is: { ...is(12).is!, istasyonId: null, istasyon: null }, hazirlik: { ...is(12).hazirlik!, maddeler: [], eksik: 0, paket: 'draft' as const } };
    expect(satirEylemi(c, s, HEPSI)).toBe('hazirla');
  });
  it('yetkisi olmayana işlem yazılmaz: göndermeyen hazırlar, hazırlamayan ve göndermeyen düğme görmez', () => {
    const taslak = { maddeler: [{ madde: 'yayin' as const, hal: 'eksik' as const }], paket: 'draft' as const };
    expect(hazirla(taslak, { ...HEPSI, gonder: false })).toBe('hazirla');
    expect(hazirla(taslak, { ...HEPSI, hazirlik: false })).toBeNull();
    expect(satirEylemi(c, is(12), { ...HEPSI, hazirlik: false })).toBeNull();
    expect(satirEylemi(c, is(13), { ...HEPSI, gonder: false })).toBeNull();
  });
  it('makinede önce arıza, sonra geciken bakım; vadesi gelmemiş bakım, istasyon, emir ve yetkisiz kişide düğme yok', () => {
    expect(['ORN-M1', 'ORN-M2', 'ORN-M3', 'ORN-S2'].map((k) => satirEylemi(c, dal('makine', k), HEPSI))).toEqual([null, 'ariza', 'bakim', null]);
    expect(satirEylemi(c, dal('makine', 'ORN-M2'), { ...HEPSI, bakim: false })).toBeNull();
    expect(satirEylemi(c, dal('emir', 'ORN-UE-1'), HEPSI)).toBeNull();
  });
  it('işin paketleri: bütünü ve parçaları; numarası benzeyen iş değil', () => {
    expect(['tmi-ie-12', 'tmi-ie-12-p1', 'tmi-ie-12-p10', 'tmi-ie-123', 'tmi-ie-1', 'tmi-ie-12-px', 'elle-12'].filter((k) => isPaketiMi(k, 12))).toEqual(['tmi-ie-12', 'tmi-ie-12-p1', 'tmi-ie-12-p10']);
  });
});

describe('istasyonu atanmamış iş', () => {
  const o = ornekCevap();
  const y: typeof o = { ...o, isler: o.isler.map((i) => (i.isEmriId === 14 ? { ...i, istasyonId: null, istasyon: null } : i)) };
  it('makine bakışında "Yeri belli değil" dalında, nedeniyle ve bir kez; öteki bakışlarda da görünür', () => {
    const l = dallar(y, 'makine').filter((u) => u.isler.some((i) => i.isEmriId === 14));
    expect(l.map((u) => [u.kod, u.ad, u.isler.length])).toEqual([['Yeri belli değil', 'Planlamada kaynak bekliyor', 1]]);
    expect(kur('emir', y).filter((s) => s.is?.isEmriId === 14)).toHaveLength(1);
    expect(dallar(o, 'makine').some((u) => u.kod === 'Yeri belli değil')).toBe(false);
  });
  it('tanınmayan istasyonun çağrısıyla aynı daldadır; çağrı kutusu dalı bırakır', () => {
    const z = { ...y, makine: { ...y.makine!, cagrilar: [{ ...y.makine!.cagrilar[0]!, istasyonId: null, makineId: null }] } };
    expect(dallar(z, 'makine').filter((u) => u.kod === 'Yeri belli değil').map((u) => [u.ad, u.isler.length])).toEqual([['Kaynak bekleyen iş ve istasyonu tanınmayan kayıt', 1]]);
    expect(adlar(kutuSatirlari(z, 'makine', 'cagri'))).toEqual(['Yeri belli değil:14']);
  });
  it('tesisi yoktur: her tesiste durur', () => {
    expect(tesiseGore(y, (kod) => kod === 'ORN-S1').isler.map((i) => i.isEmriId)).toContain(14);
    expect(tesiseGore(o, (kod) => kod === 'ORN-S1').isler.map((i) => i.isEmriId)).not.toContain(14);
  });
});

describe('yarın', () => {
  const y = yarinaCevir(c, c.hedef!.kaynaklar.map((k) => ({ ...k, yapilan: 0, planaGore: null, ...(k.tur === 'makine' && k.id === 2 ? { planlanan: null, isler: [] } : {}) })));
  it('yalnız hedef değişir; kutu yarının hedefini ve hedefsiz makineleri sayar ve onlara süzer', () => {
    expect({ ...y, hedef: null, ozet: null }).toEqual({ ...c, hedef: null, ozet: null });
    expect(kutuGorunumleri(y, 'yarin').find((k) => k.kutu === 'geride')).toEqual({ kutu: 'geride', ad: 'Yarının hedefi', deger: '60', alt: '2 makine hedefsiz', ton: null });
    expect(adlar(satirlar(y, dallar(y, 'makine')).filter(kutudaMi(y, 'geride', 'yarin')))).toEqual(['ORN-M2:13', 'ORN-M3:-']);
  });
  it('hedef bölümü kapalı kişide yarın da kapalıdır', () => {
    const k = ornekCevap(['hedef']);
    expect(yarinaCevir(k, c.hedef!.kaynaklar).hedef).toBeNull();
  });
});

describe('istasyonu tanınmayan kayıt (4714)', () => {
  const yersizIs = { ...c, isler: c.isler.map((i) => (i.isEmriId === 14 ? { ...i, istasyonId: null, istasyon: null } : i)) };
  const x = {
    ...yersizIs, makine: { ...c.makine!, cagrilar: [{ ...c.makine!.cagrilar[0]!, istasyonId: null, makineId: null }] },
    bakim: { planlar: [], arizalar: [{ ...c.bakim!.arizalar[0]!, istasyonId: null, makineId: null }] },
  };
  it.each(['emir', 'kisi'] as const)('%s bakışında çağrı ve arıza kendi satırıyla görünür, ilgisiz istasyonsuz iş listelenmez', (b) => {
    for (const k of ['cagri', 'bakim'] as const) {
      expect(adlar(kutuSatirlari(x, b, k))).toEqual(['Yeri belli değil:-']);
      expect(kutuSatirlari({ ...x, makine: { ...x.makine, cagrilar: [] }, bakim: { planlar: [], arizalar: [] } }, b, k)).toEqual([]);
    }
  });
  it('işi olmayan makinenin geciken bakımı emir bakışında kendi satırıyla görünür', () => {
    expect(adlar(kutuSatirlari(c, 'emir', 'bakim'))).toEqual(['ORN-UE-1:13', 'ORN-M3:-']);
  });
});

describe('gönderme hücresi (5560)', () => {
  const is = ornekCevap().isler.find((i) => i.isEmriId === 12)!;
  const h = ornekCevap().hazirlik!.isler.find((x) => x.isEmriId === 12)!;
  const hucre = (o: Partial<typeof h> = {}, g: Partial<NonNullable<typeof h.gonderim>> = {}, i: Partial<typeof is> = {}) => {
    const s = gonderme({ is: { ...is, ...i }, hazirlik: { ...h, eksik: 0, ...o, gonderim: { giden: 0, toplam: 1, an: null, kisi: null, gonderilmedenAcik: false, ...g } } });
    return s === null ? null : [s.metin, ...s.alt].join(' | ');
  };
  const AN2 = '2026-12-20T06:30:00.000Z', gitti = { giden: 1, an: AN2, kisi: 'ORN A' };
  it('gönderilende an ve kişi, bilinmeyen kişi uydurulmaz; değişende son gönderim', () => {
    expect(hucre({ paket: 'published' }, gitti)).toMatch(/^20[./]12 \d\d:30 \| ORN A$/);
    expect(hucre({ paket: 'published' }, { giden: 1 })).toBe('Gönderildi');
    expect(hucre({ paket: 'published', gonderilecek: 'degisti' }, gitti)).toMatch(/^Değişti \| son gönderim 20/);
    expect(hucre({ paket: 'published', gonderilecek: 'cizimsiz' }, { giden: 1 })).toBe('Çizimsiz gitti');
  });
  it('bölünmüş işte giden pay sayısı; elle onaylı ve değişen pay birlikte söylenir', () => {
    expect(hucre({ paket: 'draft' }, { giden: 1, toplam: 2 })).toBe('1/2 pay gönderildi');
    expect(hucre({ paket: 'draft', gonderilecek: 'degisti' }, { giden: 1, toplam: 2, gonderilmedenAcik: true })).toBe('1/2 pay gönderildi | giden pay değişti | göndermeden de açık');
    expect(hucre({ paket: 'published', gonderilecek: 'degisti' }, { ...gitti, giden: 2, toplam: 2 })).toMatch(/^Değişti/);
  });
  it('gönderilmeyende yalnız bilinen eksik, sabit sırayla; bilinmeyen plan "yok" sayılmaz', () => {
    expect(hucre({ paket: null, kontrolPlani: null })).toBe('Gönderilmedi');
    expect(hucre({ paket: 'draft', kontrolPlani: null, planlanmadi: true, eksik: 2 })).toBe('Gönderilmedi | Kontrol planı yok | Canlı planda değil | 2 hazırlık eksiği');
    expect(hucre({ paket: 'draft', kontrolPlani: 'bagsiz' })).toBe('Gönderilmedi | Kalite Merkezi’ne bağlı değil');
    expect(hucre({ paket: 'draft', kontrolPlani: null }, { toplam: 2 })).toBe('Gönderilmedi');
    expect(hucre({ paket: null }, { gonderilmedenAcik: true })).toBe('Göndermeden açık');
    expect(hucre({ paket: null }, {}, { istasyonId: null })).toBe('İstasyon bekliyor');
    expect([hucre({ terminaleGitmez: true }), hucre({ paket: 'done' }, gitti), hucre({}, {}, { durum: 'tamam' })]).toEqual(['Terminale gitmez', 'Bitti', 'Bitti']);
  });
});
