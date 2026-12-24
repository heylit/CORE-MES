import { describe, expect, it } from 'vitest';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { baslikSatiri, dallar, dikkatAcikMi, dikkatKapali, dikkatMetni, hazirlikMetni, isPaketiMi, kutudaMi, kutuGorunumleri, makineBilgisi, satirEylemi, satirlar, tesiseGore, yapilanDegeri, yarinaCevir, type Bakis, type EylemYetkisi, type Kutu, type Satir } from './kurallar.ts';
import { AN, ornekCevap } from './ornek.ts';
import { ekipAdi, kumeler, sutunlariKur } from './sutunlar.tsx';

// 4714: Üretim tablosunun kuralları. Veri uydurmadır (ornek.ts).
const c = ornekCevap();
const kur = (b: Bakis, x = c): Satir[] => satirlar(x, dallar(x, b));
const adlar = (l: readonly Satir[]) => l.map((s) => `${s.ust.kod}:${String(s.is?.isEmriId ?? '-')}`);
const dal = (b: Bakis, kod: string) => baslikSatiri(dallar(c, b).find((u) => u.kod === kod)!);
const dikkat = (s: Satir) => dikkatMetni(c, s, HAZIRLIK_MADDE_BILGISI, Date.parse(AN), ekipAdi);

describe('satırlar', () => {
  it('makine bakışı: işi olmayan makine de satırdır, bölünmüş iş iki makinede, makinesi belli olmayan iş istasyon dalında', () => {
    expect(adlar(kur('makine'))).toEqual(['ORN-M1:11', 'ORN-M1:12', 'ORN-M1:13', 'ORN-M2:13', 'ORN-M3:-', 'ORN-S2:14']);
  });
  it('emir bakışı: iş bir kez, operasyon sırasıyla; emir satırında adet toplanmaz', () => {
    expect(adlar(kur('emir'))).toEqual(['ORN-UE-1:11', 'ORN-UE-1:13', 'ORN-UE-2:12', 'ORN-UE-3:14']);
    expect(dal('emir', 'ORN-UE-1').hedef).toBeNull();
  });
  it('kişi bakışı: toplam sunucunun kişi satırıdır; işi olmayan hedefli kişi ve atanmamış işler görünür', () => {
    expect(adlar(kur('kisi'))).toEqual(['ORN Kişi A:11', 'ORN Kişi A:13', 'ORN Kişi B:-', 'Atanmadı:12', 'Atanmadı:14']);
    expect(dal('kisi', 'ORN Kişi A').hedef).toEqual({ planlanan: 40, yapilan: 12, planDisi: 0, hedefsiz: 0, fark: -5 });
  });
  it('bölünmüş işin hedefi makinede kendi payı, emirde paylarının toplamı; farkı bilinmeyen pay sıfır sayılmaz', () => {
    const m = kur('makine').filter((s) => s.is?.isEmriId === 13).map((s) => s.hedef);
    expect(m).toEqual([{ planlanan: 20, yapilan: 4, planDisi: 0, hedefsiz: 0, fark: null }, { planlanan: 30, yapilan: 6, planDisi: 0, hedefsiz: 0, fark: null }]);
    expect(kur('emir').find((s) => s.is?.isEmriId === 13)!.hedef).toEqual({ planlanan: 50, yapilan: 10, planDisi: 0, hedefsiz: 0, fark: null });
  });
});

describe('kutular', () => {
  const kalan = (b: Bakis, k: Kutu) => adlar(kur(b).filter(kutudaMi(c, k)));
  it('kutu, sayısını yazdığı kümeyi bırakır', () => {
    expect(kalan('makine', 'calisan')).toEqual(['ORN-M1:11', 'ORN-M1:12', 'ORN-M1:13']);
    expect(kalan('makine', 'duran')).toEqual(['ORN-M2:13']);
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
      ['calisan', '1 / 3', 'OEE %50'], ['geride', '22 / 90', '1 makine geride'], ['duran', '1', '0 planlı duruş'], ['eksik', '1', '1 iş uyarılı'],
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
    expect(kutuGorunumleri(p).find((x) => x.kutu === 'geride')).toMatchObject({ deger: '22 / 90', alt: '90 plan dışı\n1 makine geride' });
    const m2 = baslikSatiri(dallar(p, 'makine').find((u) => u.kod === 'ORN-M2')!);
    expect(m2.hedef).toEqual({ planlanan: 30, yapilan: 6, planDisi: 90, hedefsiz: 0, fark: null });
    expect(yapilanDegeri(m2.hedef!)).toBe('6 · 90 plan dışı');
    const is12 = kur('emir', p).find((s) => s.is?.isEmriId === 12)!.hedef!;
    expect([is12.planlanan, yapilanDegeri(is12)]).toEqual([null, '90 plan dışı']);
    expect(yapilanDegeri({ planlanan: 30, yapilan: 6, planDisi: 0, hedefsiz: 0 })).toBe(6);
  });
  it('4953: yalnız kişiye planlı iş kişi bakışında orandadır, makine bakışında "hedefsiz" yazılır', () => {
    const kaynaklar = c.hedef!.kaynaklar.map((k) => (k.tur === 'makine' ? { ...k, isler: k.isler.map((i) => (i.isEmriId === 11 ? { ...i, planlanan: null, planDisi: true } : i)) } : k));
    const p = { ...c, hedef: { kaynaklar } };
    const kisi = { planlanan: 40, yapilan: 12, planDisi: 0, hedefsiz: 0, fark: -5 };
    expect(baslikSatiri(dallar(p, 'kisi').find((u) => u.kod === 'ORN Kişi A')!).hedef).toEqual(kisi);
    expect(kur('kisi', p).find((s) => s.is?.isEmriId === 11)!.hedef).toEqual(kisi);
    const makinede = kur('makine', p).find((s) => s.is?.isEmriId === 11)!.hedef!;
    expect([makinede.planDisi, makinede.hedefsiz, yapilanDegeri(makinede)]).toEqual([0, 12, expect.stringMatching(/^12.*hedefsiz$/)]);
  });
  it('makinesi yazılmamış çağrı istasyonunun makinelerine düşer', () => {
    const p = { ...c, makine: { ...c.makine!, cagrilar: c.makine!.cagrilar.map((x) => ({ ...x, makineId: null, istasyonId: 2 })) } };
    expect(p.makineler.filter((m) => makineBilgisi(p, m).cagrilar.length > 0).map((m) => m.kod)).toEqual(['ORN-M3']);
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
  it('en yakın bakım: hiç yapılmamış plan önce gelir', () => {
    const y = ornekCevap();
    y.bakim!.planlar.push({ id: 'p3', makineId: 1, baslik: 'Kayış', sonraki: null, kalanGun: null, durum: 'gecikti' });
    expect(makineBilgisi(y, y.makineler[0]!).bakim!.id).toBe('p3');
    expect(makineBilgisi(c, c.makineler[0]!).bakim!.id).toBe('p2');
  });
});

describe('işlem', () => {
  const HEPSI: EylemYetkisi = { hazirlik: true, gonder: true, bakim: true };
  const is = (id: number) => kur('emir').find((s) => s.is!.isEmriId === id)!;
  const hazirla = (o: Partial<NonNullable<Satir['hazirlik']>>, y = HEPSI) => satirEylemi(c, { ...is(12), hazirlik: { ...is(12).hazirlik!, ...o } }, y);

  it('bekleyen işin sıradaki adımı: eksikse hazırla, terminaldeyse geri çek; süren işte düğme yok', () => {
    expect([11, 12, 13].map((id) => satirEylemi(c, is(id), HEPSI))).toEqual([null, 'hazirla', 'geri-cek']);
  });
  it('yalnız "terminale gönderildi" eksikse iş hazırdır: taslak gönderilir, paketi olmayan önce hazırlanır; fason işte düğme yok', () => {
    const yayin = (hal: 'eksik' | 'gerekmez') => ({ maddeler: [{ madde: 'malzeme' as const, hal: 'tamam' as const }, { madde: 'yayin' as const, hal }], eksik: hal === 'eksik' ? 1 : 0 });
    expect(hazirla({ ...yayin('eksik'), paket: 'draft' })).toBe('gonder');
    expect(hazirla({ ...yayin('eksik'), paket: null })).toBe('hazirla');
    expect(hazirla({ ...yayin('eksik'), paket: 'done' })).toBeNull();
    expect(hazirla({ ...yayin('gerekmez'), paket: null })).toBeNull();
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
