import { describe, expect, it } from 'vitest';
import { gununOzeti } from './ana/ozet.ts';
import { yapilacaklar } from './ana/yapilacaklar.ts';
import { duzenliOdendiKomutu } from './akislar.ts';
import { finansMotoru, sum, taxDay, type DuzenliOdeme, type FinansMotoru, type Islem, type MotorDurumu } from './motor.ts';
import { belge, cek, ornekHamVeri } from './ornek-ham-veri.ts';
import { nakitKoprusu } from './plan/plan.ts';
import { finansiKur } from './veri.ts';

// 4937 ve 4941: ödenmemiş para bakiyede durur; günü geçmiş çek, düzenli ödeme ve KDV plana bugün yazılır.
type Ek = Partial<Pick<MotorDurumu, 'tx' | 'cheques' | 'recurring' | 'bakiyeGunu'>>;
function kur(bugun: string, ek: Ek): FinansMotoru {
  const m = finansMotoru(bugun);
  m.setToday(bugun);
  const s = m.emptyState();
  s.scen.newBiz = false; s.company.openingCash = 1_000_000; s.company.openingDate = '2020-01-01';
  Object.assign(s, ek);
  m.durum = s;
  return m;
}
const gider = (id: string, date: string, amount: number, ek: Partial<Islem> = {}): Islem =>
  ({ id, type: 'gider', cat: 'Personel (net maaş)', party: 'Personel', date, due: date, amount, kdv: 0, status: 'odendi', paidDate: date, ...ek });
const maas = (ek: Partial<DuzenliOdeme> = {}): DuzenliOdeme => ({ id: 'r1', name: 'Maaş', cat: 'Personel (net maaş)', amount: 100_000, day: 28, _duzenliId: 1, ...ek });
// Plandaki kalemler: [hafta, tutar, asıl vade].
const kalemler = (m: FinansMotoru, ad: string) => m.forecast().weeks.flatMap((w) => w.items.filter((x) => x.label.startsWith(ad)).map((x) => [x.date, -x.amt, x.vade ?? null]));
const isler = (m: FinansMotoru) => yapilacaklar(m).filter((x) => x.kind !== 'in').map((x) => [x.g, x.date, x.baslik]);

describe('gecikmiş çek', () => {
  const c = (id: string, due: string, status = 'bekliyor') => ({ id, dir: 'verilen' as const, kind: 'Çek', party: 'ORN-A', date: '2026-10-01', due, amount: 1000, status });
  it('dün, bugün ve yarın vadeli çek ilk haftadadır; yalnız dünkü gecikmiştir; ödenen ve iptal edilen yoktur', () => {
    const m = kur('2026-12-23', { cheques: [c('1', '2026-12-22'), c('2', '2026-12-23'), c('3', '2026-12-24'), c('4', '2026-12-10', 'odendi'), c('5', '2026-12-10', 'iptal')] });
    expect(kalemler(m, 'Verilen')).toEqual([['2026-12-23', 1000, '2026-12-22'], ['2026-12-23', 1000, null], ['2026-12-24', 1000, null]]);
    expect(m.forecast().weeks[0]!.outflow).toBe(3000);
  });
  it('olasılık simülasyonunun ilk haftası da aynı çıkışı taşır', () => {
    const m = kur('2026-12-23', { cheques: [c('1', '2026-12-22')], tx: [gider('x', '2026-12-01', 1)] });
    expect(m.cashToday() - m.runAnalysis().mc!.bands[0]!.p50).toBe(1000);
  });
});

describe('günün özeti', () => {
  const metin = (m: FinansMotoru) => gununOzeti(m, m.runAnalysis(), yapilacaklar(m)).map((p) => p.map((x) => (typeof x === 'string' ? x : x.kalin)).join('')).join(' ');
  it('günü geçmiş çek, düzenli ödeme ve KDV toplamını söyler; gecikmiş yoksa cümle yoktur', () => {
    const cekler = [{ id: '1', dir: 'verilen' as const, kind: 'Çek', party: 'ORN-A', date: '2026-10-01', due: '2026-12-22', amount: 1000, status: 'bekliyor' }];
    const satis: Islem = { ...gider('s', '2026-11-10', 1000), type: 'gelir', cat: 'Ürün satışı', kdv: 20 };
    expect(metin(kur('2026-12-30', { cheques: cekler, recurring: [maas()], tx: [satis] }))).toContain('Günü geçmiş ödeme toplamı ₺101.200.');
    expect(metin(kur('2026-12-20', { cheques: cekler }))).not.toContain('Günü geçmiş');
  });
  it('yalnız günü geçmiş ödeme varken "bu hafta ödeme yok" demez; neyin olmadığını söyler', () => {
    const ozet = metin(kur('2026-12-30', { cheques: [{ id: '1', dir: 'verilen', kind: 'Çek', party: 'ORN-A', due: '2026-12-22', amount: 1000, status: 'bekliyor' }] }));
    expect(ozet).toContain('Bu hafta vadesi gelen fatura, çek ya da düzenli ödeme yok. Günü geçmiş ödeme toplamı ₺1.000.');
  });
});

describe('gecikmiş düzenli ödeme', () => {
  const R = [maas()];
  it.each<[string, string, Islem[], unknown[]]>([
    ['günü geçti, ödenmedi: bugüne bir kez', '2026-12-30', [], [['2026-12-30', 100_000, '2026-12-28'], ['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
    ['günü bugün: ilk haftada, gecikmiş değil', '2026-12-28', [], [['2026-12-28', 100_000, null], ['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
    ['ay dönünce kaybolmaz', '2027-01-02', [], [['2027-01-02', 100_000, '2026-12-28'], ['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
    ['aylar birikmez: 28 Ocak\'ta yalnız Ocak', '2027-01-28', [], [['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null], ['2027-04-28', 100_000, null]]],
    ['kendi ayında ödendi', '2026-12-30', [gider('a', '2026-12-29', 100_000)], [['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
    ['geç ödenen Aralık Ocak\'ı düşürmez', '2027-01-03', [gider('a', '2027-01-02', 100_000)], [['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
    ['geç ödeme ayın gününe yakınsa da önce eskisini kapatır', '2027-01-26', [gider('a', '2027-01-25', 100_000)], [['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null], ['2027-04-28', 100_000, null]].slice(0, 3)],
    ['geç ödenen Aralık ve zamanında ödenen Ocak', '2027-01-29', [gider('a', '2027-01-02', 100_000), gider('b', '2027-01-28', 100_000)], [['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null], ['2027-04-28', 100_000, null]]],
    ['hep iki gün geç ödeyenin ödenmeyen ayı kaybolmaz', '2026-12-30', [gider('a', '2026-11-02', 100_000), gider('b', '2026-12-02', 100_000)], [['2026-12-30', 100_000, '2026-12-28'], ['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
    ['bir iki gün erken ödeyen kendi ayını kapatır', '2026-12-28', [gider('a', '2026-12-26', 100_000)], [['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
    ['ay ortasından sonra kesilen fatura kendi ayınındır; atlanmış ay zinciri kaydırmaz', '2026-12-30', [gider('a', '2026-12-20', 100_000)], [['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
    ['faturası girilmiş ama ödenmemişse yalnız açık fatura sayılır', '2026-12-30', [gider('a', '2027-01-01', 100_000, { date: '2026-12-29', status: 'acik', paidDate: null })], [['2027-01-28', 100_000, null], ['2027-02-28', 100_000, null], ['2027-03-28', 100_000, null]]],
  ])('%s', (_ad, bugun, tx, beklenen) => { expect(kalemler(kur(bugun, { recurring: R, tx }), 'Maaş')).toEqual(beklenen); });

  // Ayın başındaki kira önceki ayın sonunda ödenir; bağ kayıtlardan birinde, ikisinde ya da hiçbirinde olabilir.
  const kira = (id: string, date: string, ek: Partial<Islem> = {}): Islem => gider(id, date, 1000, { cat: 'Kira', ...ek });
  const kiraTanimi = (day: number): DuzenliOdeme => maas({ name: 'Kira', cat: 'Kira', amount: 1000, day });
  const ERKEN = [1, 2].flatMap((day) => ['2026-12-30', '2026-12-31'].flatMap((odeme) =>
    [[], ['a'], ['o'], ['k', 'a', 'o']].map((bagli): [number, string, string[]] => [day, odeme, bagli])));
  it.each(ERKEN)('ayın %i\'i, %s\'da erken ödendi (bağlı: %j): ay dönünce gecikmiş değildir, planda bir sonraki ay durur', (day, odeme, bagli) => {
    const b = (id: string): Partial<Islem> => (bagli.includes(id) ? { recId: 'r1' } : {}), g = `0${day}`;
    const tx = [kira('k', `2026-11-${g}`, b('k')), kira('a', `2026-12-${g}`, b('a')), kira('o', odeme, b('o'))];
    for (const bugun of ['2026-12-31', '2027-01-04']) {
      const m = kur(bugun, { recurring: [kiraTanimi(day)], tx });
      expect(m.duzenliGecikmesi(m.durum.recurring[0]!)).toBeNull();
      expect(kalemler(m, 'Kira')[0]).toEqual([`2027-02-${g}`, 1000, null]);
    }
  });
  it('erken ödeme yalnız kendi ayı doluysa ve gününe en çok 15 gün kala sonraki aya sayılır; tutarı uzak kayıt saymaz', () => {
    const ilk = (bugun: string, tx: Islem[]) => kalemler(kur(bugun, { recurring: [kiraTanimi(1)], tx }), 'Kira')[0];
    expect(ilk('2026-12-31', [kira('o', '2026-12-30')])).toEqual(['2027-01-01', 1000, null]);
    const aralik = kira('a', '2026-12-01');
    expect(ilk('2026-12-31', [aralik, kira('o', '2026-12-17')])![0]).toBe('2027-02-01');
    expect(ilk('2026-12-31', [aralik, kira('o', '2026-12-16')])![0]).toBe('2027-01-01');
    expect(ilk('2027-01-04', [aralik, kira('o', '2026-12-30', { amount: 1500 })])).toEqual(['2027-01-04', 1000, '2027-01-01']);
    expect(ilk('2027-01-04', [kira('a', '2026-12-01', { amount: 1500 }), kira('o', '2026-12-30')])![0]).toBe('2027-02-01');
  });

  it('ayın 31\'i ayın son günüdür; 1 Mart\'ta Şubat gecikmiştir', () => {
    const ilk = (bugun: string) => kalemler(kur(bugun, { recurring: [maas({ day: 31 })] }), 'Maaş')[0];
    expect(ilk('2026-12-01')).toEqual(['2026-12-01', 100_000, '2026-11-30']);
    expect(ilk('2027-03-01')).toEqual(['2027-03-01', 100_000, '2027-02-28']);
    expect(ilk('2028-03-01')).toEqual(['2028-03-01', 100_000, '2028-02-29']);
  });

  it('günü geçtikten sonra tanımlanan ödeme gecikmiş değildir; aynı gün tanımlanan gecikmiştir', () => {
    const ilk = (tanimGunu: string) => kalemler(kur('2026-12-30', { recurring: [maas({ tanimGunu })] }), 'Maaş')[0]![0];
    expect(ilk('2026-12-29')).toBe('2027-01-28');
    expect(ilk('2026-12-28')).toBe('2026-12-30');
  });

  it('gün geriye alınırsa geçmiş gün gecikmiş görünür (V4)', () => {
    expect(kalemler(kur('2026-12-23', { recurring: [maas({ day: 5, tanimGunu: '2026-01-01' })] }), 'Maaş')[0]).toEqual(['2026-12-23', 100_000, '2026-12-05']);
  });

  it('hesap o günden sonra açılmış ya da eşitlenmişse ödeme bakiyeden düşmüştür, gecikmiş yazılmaz', () => {
    const ilk = (bakiyeGunu: string) => kalemler(kur('2026-12-30', { recurring: [maas({ bakiyeGunu })] }), 'Maaş')[0]![0];
    expect(ilk('2026-12-29')).toBe('2027-01-28');
    expect(ilk('2026-12-28')).toBe('2026-12-30');
  });

  it('bir kayıt tek ödemeyi kapatır: iki maaştan biri ödendiyse öteki gecikmiştir', () => {
    const recurring = [maas(), maas({ id: 'r2', name: 'Yönetim maaşı', amount: 110_000, _duzenliId: 2 })];
    const m = kur('2026-12-30', { recurring, tx: [gider('a', '2026-12-28', 110_000)] });
    expect(kalemler(m, 'Maaş')[0]).toEqual(['2026-12-30', 100_000, '2026-12-28']);
    expect(kalemler(m, 'Yönetim')[0]![0]).toBe('2027-01-28');
    const bagli = kur('2026-12-30', { recurring, tx: [gider('a', '2026-12-28', 110_000, { recId: 'r1' })] });
    expect(kalemler(bagli, 'Maaş')[0]![0]).toBe('2027-01-28');
    expect(kalemler(bagli, 'Yönetim')[0]).toEqual(['2026-12-30', 110_000, '2026-12-28']);
  });

  it('tutarı oynayan fatura günü geçmiş dönemi kapatır; maaş avansı kapatmaz', () => {
    const acikMi = (tutar: number) => kur('2026-12-30', { recurring: R, tx: [gider('a', '2026-12-20', tutar)] }).duzenliGecikmesi(R[0]!) !== null;
    expect(acikMi(130_000)).toBe(false);
    expect(acikMi(60_000)).toBe(false);
    expect(acikMi(5_000)).toBe(true);
    // Günü gelmemiş dönemi uzak tutar kapatmaz: aynı gruptan başka bir gider olabilir.
    const gelmemis = (tutar: number) => kalemler(kur('2026-12-20', { recurring: R, tx: [gider('k', '2026-11-28', 100_000), gider('a', '2026-12-20', tutar)] }), 'Maaş')[0]![0];
    expect([gelmemis(119_000), gelmemis(130_000)]).toEqual(['2027-01-28', '2026-12-28']);
  });

  it('önceki ay kesilip vadesi ödeme günü olan fatura o ödemenindir', () => {
    const r = maas({ day: 5, cat: 'Kira', amount: 1000 });
    const m = kur('2026-12-10', { recurring: [r], tx: [gider('a', '2026-10-20', 1000, { cat: 'Kira', due: '2026-11-05' }), gider('b', '2026-11-20', 1000, { cat: 'Kira', due: '2026-12-05', status: 'acik', paidDate: null })] });
    expect(m.duzenliGecikmesi(r)).toBeNull();
    expect(kalemler(m, 'Maaş')[0]![0]).toBe('2027-01-05');
  });

  it('tanımda firma varsa yalnız o firmanın kaydı eşleşir; kısmi ödenmiş belge tek kayıttır', () => {
    const r = maas({ cat: 'Kira', party: 'ORN-KIRA', amount: 1000 });
    const m = (tx: Islem[]) => kur('2026-12-30', { recurring: [r], tx }).duzenliGecikmesi(r);
    expect(m([gider('a', '2026-12-28', 1000, { cat: 'Kira', party: 'ORN-B' })])).toBe('2026-12-28');
    const parca = { cat: 'Kira', party: 'ORN-KIRA', _belgeId: 7 };
    expect(m([gider('a', '2026-12-28', 400, parca), gider('b', '2026-12-28', 600, { ...parca, status: 'acik', paidDate: null })])).toBeNull();
  });
});

describe('gecikmiş KDV', () => {
  const satis = (id: string, ay: string, kdvTl = 6000): Islem => ({ id, type: 'gelir', cat: 'Ürün satışı', party: 'ORN-M', date: `${ay}-10`, due: `${ay}-10`, amount: 30_000, kdv: 20, kdvTl, status: 'odendi', paidDate: `${ay}-10` });
  const kdv = (id: string, date: string) => gider(id, date, 6000, { cat: 'KDV / vergi ödemesi' });
  const plan = (bugun: string, tx: Islem[], ek: Ek = {}) => kalemler(kur(bugun, { tx, ...ek }), 'Tahmini KDV').slice(0, 2);

  it('Şubat 2027\'nin günü 1 Mart\'a kayar', () => { expect(taxDay('2027-02', 28)).toBe('2027-03-01'); });
  it.each<[string, string, Islem[], unknown[]]>([
    ['28 Şubat: henüz günü gelmedi', '2027-02-28', [], [['2027-03-01', 6000, null], ['2027-03-29', 6000, null]]],
    ['1 Mart: bugün', '2027-03-01', [], [['2027-03-01', 6000, null], ['2027-03-29', 6000, null]]],
    ['2 Mart: gecikmiş', '2027-03-02', [], [['2027-03-02', 6000, '2027-03-01'], ['2027-03-29', 6000, null]]],
    ['1 Mart\'ta ödenen Şubat Mart\'ı düşürmez', '2027-03-02', [kdv('k', '2027-03-01')], [['2027-03-29', 6000, null], ['2027-04-28', 6000, null]]],
  ])('%s', (_ad, bugun, tx, beklenen) => { expect(plan(bugun, [satis('s1', '2027-01'), satis('s2', '2027-02'), ...tx])).toEqual(beklenen); });

  it('28 Şubat cumartesiyse gün 2 Mart\'tır; 1 Mart\'ta planda durur', () => {
    expect(plan('2026-03-01', [satis('s1', '2026-01')])[0]).toEqual(['2026-03-02', 6000, null]);
  });
  it('geç ödenen dönem ve ardından zamanında ödenen', () => {
    const s = [satis('s1', '2026-10'), satis('s2', '2026-11'), satis('s3', '2026-12')];
    expect(plan('2026-12-29', [...s, kdv('a', '2026-12-10'), kdv('b', '2026-12-28')])[0]).toEqual(['2027-01-28', 6000, null]);
  });
  it('tutar yalnız kayıttan: dönemde KDV yoksa ya da devrediyorsa gecikmiş yazılmaz', () => {
    expect(plan('2026-12-29', [satis('s1', '2026-10')])[0]![0]).not.toBe('2026-12-29');
    expect(plan('2026-12-29', [satis('s1', '2026-11', 0)])).toEqual([]);
  });
  it('hesap son günden sonra açılmışsa yazılmaz', () => {
    expect(plan('2026-12-29', [satis('s2', '2026-11')], { bakiyeGunu: '2026-12-29' })[0]![0]).toBe('2027-01-28');
  });
  it('Yapılacaklar\'da gecikmiş grubundadır', () => {
    expect(isler(kur('2026-12-29', { tx: [satis('s2', '2026-11')] }))[0]).toEqual([0, '2026-12-28', 'KDV ödendi mi?']);
  });
});

describe('Yapılacaklar ve nakit köprüsü', () => {
  it('gecikmiş ödeme "Gecikmiş" grubunda, günü bugün olan "Bu hafta"da; planla aynı gün', () => {
    const is = (bugun: string, day: number) => yapilacaklar(kur(bugun, { recurring: [maas({ day })] })).filter((x) => x.baslik.startsWith('Maaş'));
    expect(is('2026-12-30', 28)).toMatchObject([{ g: 0, date: '2026-12-28', tutar: 100_000, eylemler: [{ tur: 'duzenli', duzenliId: 1, gun: '2026-12-28' }] }]);
    expect(is('2026-12-28', 28)).toMatchObject([{ g: 1, date: '2026-12-28' }]);
    expect(is('2026-12-28', 31)).toMatchObject([{ g: 0, date: '2026-11-30' }, { g: 1, date: '2026-12-31' }]);
    expect(is('2026-12-30', 1)).toMatchObject([{ g: 0, date: '2026-12-01' }, { g: 1, date: '2027-01-01' }]);
  });

  it('gecikmişler köprüde kendi grubundadır; grupların toplamı planın netidir', () => {
    const m = kur('2026-12-30', {
      recurring: [maas()], tx: [{ id: 's', type: 'gelir', cat: 'Ürün satışı', party: 'ORN-M', date: '2026-11-10', due: '2026-11-10', amount: 30_000, kdv: 20, status: 'odendi', paidDate: '2026-11-10' }],
      cheques: [{ id: 'c', dir: 'verilen', kind: 'Çek', party: 'ORN-A', due: '2026-12-10', amount: 7000, status: 'bekliyor' }],
    });
    const f = m.forecast(m.emptyState().scen), k = nakitKoprusu(m);
    expect(k.parts.find((p) => p.g === 'Verilen çekler')!.v).toBe(-7000);
    expect(k.parts.find((p) => p.g === 'Maaş, kira ve düzenli ödemeler')!.v).toBe(-400_000);
    expect(k.parts.some((p) => p.g === 'KDV')).toBe(true);
    expect(sum(k.parts, (p) => p.v)).toBeCloseTo(sum(f.weeks, (w) => w.net), 0);
  });
});

describe('sunucu verisinden motora', () => {
  const BUGUN = '2026-10-15';
  type Duzenli = ReturnType<typeof ornekHamVeri>['duzenliOdemeler'][number];
  const kira = (ek: Partial<Duzenli> = {}): Duzenli => ({ ...ornekHamVeri().duzenliOdemeler[0]!, ...ek });
  const veri = (ek: Partial<ReturnType<typeof ornekHamVeri>>) => finansiKur({ ...ornekHamVeri(), ...ek }, BUGUN);

  it('belgedeki düzenli ödeme bağı okunur; iptal edilen belge dönemi yeniden açar', () => {
    const b = (durum: 'kapandi' | 'iptal') => belge({ id: 50, yon: 'gider', tur: 'faturasiz', kategori: 'kira', firmaId: null, belgeTarihi: '2026-10-05', tutar: '12.00', kdvOrani: '0', kdvTutari: '0.00', toplam: '12.00', toplamTl: '12.00', durum, duzenliOdemeId: 1 });
    const gecikme = (durum: 'kapandi' | 'iptal') => { const { motor } = veri({ belgeler: [b(durum)] }); return motor.duzenliGecikmesi(motor.durum.recurring[0]!); };
    expect(gecikme('kapandi')).toBeNull();
    expect(gecikme('iptal')).toBe('2026-10-05');
  });

  it('tanım günü tesis gününe göredir (00:30 İstanbul önceki güne düşmez)', () => {
    expect(veri({ duzenliOdemeler: [kira({ olusturma: '2026-10-05T21:30:00.000Z' })] }).motor.durum.recurring[0]!.tanimGunu).toBe('2026-10-06');
  });

  it('bakiye günü ödeme hesabının; hesap yoksa aynı para birimindeki etkin banka ve kasaların en yenisidir', () => {
    const esitlemeler = [{ id: 1, hesapId: 2, tarih: '2026-10-10', gercekBakiye: '1', fark: '0', neden: null, olusturma: '2026-10-10T09:00:00.000Z' }];
    const gun = (hesapId: number | null) => veri({ esitlemeler, duzenliOdemeler: [kira({ hesapId })] }).motor.durum.recurring[0]!.bakiyeGunu;
    expect([gun(1), gun(2), gun(null)]).toEqual(['2026-01-01', '2026-10-10', '2026-10-10']);
  });

  it('gecikmişin "Ödendi"si belgeyi asıl gününe, parayı bugüne yazar', () => {
    const { V, motor } = veri({ belgeler: [], dagitimlar: [], odemeler: [] });
    const k = duzenliOdendiKomutu(V, motor, 1);
    expect('komutlar' in k && k.komutlar[0]!.govde).toMatchObject({ tarih: BUGUN, donemGunu: '2026-10-05' });
  });

  // 4941
  it('dövizli düzenli ödeme güncel kurla TL\'dir; "Ödendi" düğmesi çıkmaz', () => {
    const { motor } = veri({ belgeler: [], dagitimlar: [], odemeler: [], duzenliOdemeler: [kira({ paraBirimi: 'EUR', tutar: '1000.00' })] });
    expect(kalemler(motor, 'Kira')[0]).toEqual([BUGUN, 36_100, '2026-10-05']);
    expect(yapilacaklar(motor).find((x) => x.baslik.startsWith('Kira'))).toMatchObject({ tutar: 36_100, eylemler: [], alt: expect.stringContaining('dövizli') as string });
  });

  it('kuru girilmemiş dövizde tutar uydurulmaz: plana katılmaz, işaretlenir', () => {
    const { motor } = veri({ belgeler: [], dagitimlar: [], odemeler: [], cekler: [cek({ id: 1 })], duzenliOdemeler: [kira({ paraBirimi: 'CHF', tutar: '1000.00' })] });
    expect(kalemler(motor, 'Kira')).toEqual([]);
    expect(motor.durum.recurring[0]).toMatchObject({ kursuz: true, amount: 0 });
    expect(yapilacaklar(motor).find((x) => x.baslik.startsWith('Kira'))).toMatchObject({ tutar: 0, alt: expect.stringContaining('CHF kuru girilmedi') as string });
  });

  it('KDV\'nin bakiye günü TL hesaplarındandır: son günden sonra eşitlenmişse gecikmiş KDV yazılmaz', () => {
    const satis = belge({ id: 60, belgeTarihi: '2026-08-10', vade: '2026-08-10', tutar: '1000.00', kdvOrani: '20', kdvTutari: '200.00', toplam: '1200.00', toplamTl: '1200.00', kalan: '1200.00', durum: 'acik' });
    const gecikme = (tarih: string) => veri({ belgeler: [satis], dagitimlar: [], odemeler: [], esitlemeler: [{ id: 1, hesapId: 1, tarih, gercekBakiye: '1', fark: '0', neden: null, olusturma: `${tarih}T09:00:00.000Z` }] }).motor.kdvGecikmesi()?.gun;
    expect(gecikme('2026-09-28')).toBe('2026-09-28');
    expect(gecikme('2026-09-29')).toBeUndefined();
  });

  it('hesapsız ödemenin bakiye gününde pasif hesap ve kredi kartı sayılmaz', () => {
    const h = ornekHamVeri().hesaplar[0]!, yeni = (ek: object) => [h, { ...h, id: 90, acilisTarihi: '2026-10-12', ...ek }];
    const gun = (ek: object) => veri({ hesaplar: yeni(ek), esitlemeler: [], duzenliOdemeler: [kira({ hesapId: null })] }).motor.durum.recurring[0]!.bakiyeGunu;
    expect([gun({}), gun({ aktif: false }), gun({ tur: 'kredi_karti' }), gun({ paraBirimi: 'EUR' })]).toEqual(['2026-10-12', h.acilisTarihi, h.acilisTarihi, h.acilisTarihi]);
  });

  it('"Bu hafta"daki kalemin "Ödendi"si kendi dönemine yazılır; aynı aydaki kalem bugünün tarihiyle', () => {
    const gun = (day: number, g: string) => {
      const { V, motor } = veri({ belgeler: [], dagitimlar: [], odemeler: [], duzenliOdemeler: [kira({ ayinGunu: day, olusturma: '2026-10-15T09:00:00.000Z' })] });
      const k = duzenliOdendiKomutu(V, motor, 1, g);
      return 'komutlar' in k ? (k.komutlar[0]!.govde as { donemGunu?: string }).donemGunu : k.hata;
    };
    expect([gun(18, '2026-10-18'), gun(15, BUGUN), gun(1, '2026-11-01')]).toEqual([undefined, undefined, '2026-11-01']);
  });
});
