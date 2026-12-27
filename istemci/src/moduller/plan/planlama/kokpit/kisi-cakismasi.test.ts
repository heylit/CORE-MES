import { describe, expect, it } from 'vitest';
import { derle, girdiKur, saatYaz, type OkunanPlan, type PlanIslemi } from '../motor/kurallar.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { personelUyarisi } from './personel-uyarisi.ts';
import { cakismaYazisi, kisiCakismalari } from './kisi-cakismasi.ts';

// 5291 b: kısıt açıkken aynı saatte aynı kişiye düşen işler söylenir; plan değişmez. T1 D, T2 E, T3 F istasyonunda; vardiya 08-16 (V) ve 16-24 (N).
type Kisi = Record<string, unknown> & { id: string };
const kisi = (id: string, gruplar: string[], ek: Record<string, unknown> = {}): Kisi => ({ id, ad: `ORN ${id}`, ayar: false, gruplar, vardiya: 'V', ...ek });
const gun = ['pzt', 'sal', 'car', 'per', 'cum', 'cmt', 'paz'];
function calisma(personel: Kisi[], ek: Partial<PlanlamaCalismasi> = {}, D: Record<string, unknown> = {}, oran: [number, number, number] = [1, 1, 1]): PlanlamaCalismasi {
  const c = ornekCalisma();
  const tezgah = (id: string, grup: string, opOran: number) => ({ id, ad: `ORN ${id}`, grup, opOran, verim: 1, ucret: null, ucretIst: null, vardiyalar: ['V', 'N'] });
  return {
    ...c, kapali: [], olaylar: [], ekMesai: [], ...ek,
    D: { ...c.D, personel, tatiller: [], devamsizlik: [], vardiyalar: [{ id: 'V', ad: 'Gündüz', bas: '08:00', bit: '16:00' }, { id: 'N', ad: 'Akşam', bas: '16:00', bit: '00:00' }],
      calismaGunleri: Object.fromEntries(gun.map((g) => [g, ['V', 'N']])),
      tezgahlar: [tezgah('T1', 'D', oran[0]), tezgah('T2', 'E', oran[1]), tezgah('T3', 'F', oran[2]), { ...tezgah('kisi-1', 'K', 1), vardiyalar: ['V'] }], ...D },
  } as unknown as PlanlamaCalismasi;
}
const is = (id: string, m: string, S: number, C: number, ek: Partial<PlanIslemi> = {}): [string, PlanIslemi] =>
  [id, { id, job: id, m, S, C, su: 0, run: C - S, fas: false, pin: false, Su: null, lot1: null, why: null, sl: null, famHit: false, act: false, ...ek }];
const plan = (...l: [string, PlanIslemi][]): OkunanPlan => ({ ops: Object.fromEntries(l) }) as unknown as OkunanPlan;
const bul = (c: PlanlamaCalismasi, p: OkunanPlan | null, an = Date.UTC(2026, 9, 18)) => kisiCakismalari(c, p, derle(girdiKur(c, undefined, an)));
const ikisi = plan(is('a', 'T1', 9, 11), is('b', 'T2', 10, 13));
const A = kisi('1', ['D', 'E']), yalnizF = kisi('2', ['F']);

describe('aynı kişi iki işte (5291)', () => {
  it('K1: iki istasyonu tek bilen kişinin üst üste gelen saati, işleri ve adı', () => {
    expect(bul(calisma([A, yalnizF]), ikisi)).toEqual([{ isler: ['a', 'b'], kisiler: ['ORN 1'], eksik: 0, araliklar: [{ S: 10, C: 11 }] }]);
    expect(bul(calisma([A, yalnizF]), plan(is('a', 'T1', 9, 11), is('b', 'T2', 11, 13)))).toEqual([]);
  });
  it('K2: işlere ayrı kişi düşüyorsa uyarı yok; kişilerin sırası sonucu değiştirmez', () => {
    const B = kisi('2', ['E']);
    expect(bul(calisma([A, B]), ikisi)).toEqual([]);
    expect(bul(calisma([B, A]), ikisi)).toEqual([]);
    // Üç iş: ilk eldeki dağıtım değil, dağıtımın mümkün olması aranır.
    const uc = plan(is('a', 'T1', 9, 11), is('b', 'T2', 9, 11), is('c', 'T3', 9, 11));
    const l = [kisi('1', ['D', 'E']), kisi('2', ['E', 'F']), kisi('3', ['D'])] as const;
    for (const [x, y, z] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] as const) expect(bul(calisma([l[x], l[y], l[z]]), uc)).toEqual([]);
    expect(bul(calisma([kisi('1', ['D', 'E', 'F']), kisi('2', ['D', 'E'])]), uc)).toMatchObject([{ isler: ['a', 'b', 'c'], kisiler: ['ORN 1', 'ORN 2'] }]);
  });
  it('K3: listesindeki makinede ya da el işindeki kişi, yalnız onun bildiği öteki makineye de sayılmaz', () => {
    const listeli = kisi('1', ['D', 'E'], { makineler: ['T2'] });
    expect(bul(calisma([listeli, yalnizF]), ikisi)).toHaveLength(1);
    expect(bul(calisma([listeli, kisi('2', ['D'])]), ikisi)).toEqual([]);
    // T2 kişiye bağlı: istasyonu bilmek yetmez.
    expect(bul(calisma([listeli, kisi('2', ['E'])]), ikisi)).toHaveLength(1);
    expect(bul(calisma([kisi('1', ['D'], { makineler: ['kisi-1'] }), yalnizF]), plan(is('a', 'T1', 9, 11), is('e', 'kisi-1', 10, 12)))).toMatchObject([{ isler: ['a', 'e'], araliklar: [{ S: 10, C: 11 }] }]);
    // El işi yalnız o kişinindir; el işinin istasyonunu bilen başkası bakamaz.
    expect(bul(calisma([kisi('1', ['D']), kisi('3', ['K'])]), plan(is('a', 'T1', 9, 11), is('e', 'kisi-1', 10, 12)))).toMatchObject([{ kisiler: ['ORN 1'] }]);
  });
  it('K4: yarım oranlı iki makineye tek kişi bakar, üçüncüsü fazladır', () => {
    const c = calisma([kisi('1', ['D', 'E', 'F'])], {}, {}, [0.5, 0.5, 0.5]);
    expect(bul(c, ikisi)).toEqual([]);
    expect(bul(c, plan(is('a', 'T1', 9, 12), is('b', 'T2', 9, 12), is('c', 'T3', 10, 11)))).toMatchObject([{ isler: ['a', 'b', 'c'], araliklar: [{ S: 10, C: 11 }] }]);
  });
  it('K5: izinli, başka vardiyadaki ve eksik bildirilen kişi sayılmaz; ek mesaiye kalan sayılır', () => {
    const B = kisi('2', ['E']), gececi = kisi('2', ['E'], { vardiya: 'N' });
    expect(bul(calisma([A, B], {}, { devamsizlik: [{ personel: '2', gun: 0 }] }), ikisi)).toHaveLength(1);
    expect(bul(calisma([A, gececi]), ikisi)).toHaveLength(1);
    expect(bul(calisma([A, B], { olaylar: [{ tip: 'eksik', gun: 0, vardiya: 'V', grup: 'E', n: 1 }] as unknown as PlanlamaCalismasi['olaylar'] }), ikisi)).toMatchObject([{ isler: ['a', 'b'], eksik: 1 }]);
    const mesai = (personel?: string) => ({ ekMesai: [{ id: 'm1', m: 'T2', gun: 0, vardiya: 'V', ...(personel === undefined ? {} : { personel }) }] as unknown as PlanlamaCalismasi['ekMesai'] });
    expect(bul(calisma([A, gececi], mesai('2')), ikisi)).toEqual([]);
    expect(bul(calisma([A], mesai()), ikisi)).toEqual([]);
    expect(bul(calisma([A, gececi], mesai('2'), { devamsizlik: [{ personel: '2', gun: 0 }] }), ikisi)).toHaveLength(1);
    // Kendi vardiyasında ek mesai ikinci kişi doğurmaz.
    expect(bul(calisma([A], mesai('1')), ikisi)).toHaveLength(1);
  });
  it('K6: süren iş de sayılır; başka istasyonun işi listeye karışmaz', () => {
    expect(bul(calisma([A, yalnizF]), plan(is('a', 'T1', 6, 11, { act: true }), is('b', 'T2', 9, 12, { act: true }), is('c', 'T3', 9, 12)))).toMatchObject([{ isler: ['a', 'b'], kisiler: ['ORN 1'], araliklar: [{ S: 9, C: 11 }] }]);
  });
  it('K7, K14: yalnız operatör ya da yalnız yetkinlik kapalıyken bu uyarı yok, 4302 uyarısı var; plan yokken yok', () => {
    for (const k of ['personel', 'yetkin']) {
      const c = calisma([A], { kapali: [k] });
      expect([bul(c, ikisi), personelUyarisi(c)?.kapali]).toEqual([[], [k]]);
    }
    expect(bul(calisma([A]), null)).toEqual([]);
    expect(bul(calisma([]), ikisi)).toEqual([]);
  });
  it('hazırlık, fason, biten iş, kapalı saat ve kişi istemeyen makine sayılmaz', () => {
    const c = calisma([A]);
    expect(bul(c, plan(is('a', 'T1', 9, 11), is('b', 'T2', 9, 13, { Su: 11 })))).toEqual([]);
    expect(bul(c, plan(is('a', 'T1', 9, 11), is('b', '@F1', 9, 13, { fas: true })))).toEqual([]);
    expect(bul(c, plan(is('a', 'T1', 9, 11), is('b', 'T2', 9, 13, { bitti: true })))).toEqual([]);
    expect(bul(c, plan(is('a', 'T1', 1, 7), is('b', 'T2', 1, 7)))).toEqual([]);
    expect(bul(calisma([A], {}, {}, [1, 0, 1]), ikisi)).toEqual([]);
  });
  it('K11: bakacak kimse yoksa ya da tek makine iki kişi istiyorsa kimse iki işte değildir', () => {
    const izinli = { devamsizlik: [{ personel: '1', gun: 0 }] }, yalnizE = kisi('1', ['E']);
    const tek = plan(is('b', 'T2', 9, 12)), yaninda = plan(is('b', 'T2', 9, 12), is('c', 'T3', 9, 12));
    for (const p of [tek, yaninda]) {
      expect(bul(calisma([yalnizE, yalnizF], {}, izinli), p)).toEqual([]);
      expect(bul(calisma([{ ...yalnizE, vardiya: 'N' }, yalnizF]), p)).toEqual([]);
      expect(bul(calisma([yalnizE, yalnizF], { olaylar: [{ tip: 'eksik', gun: 0, vardiya: 'V', grup: 'E', n: 1 }] as unknown as PlanlamaCalismasi['olaylar'] }), p)).toEqual([]);
      expect(bul(calisma([yalnizE, yalnizF], {}, {}, [1, 2, 1]), p)).toEqual([]);
    }
    const eksik = { olaylar: [{ tip: 'eksik', gun: 0, vardiya: 'V', grup: 'E', n: 1 }] as unknown as PlanlamaCalismasi['olaylar'] };
    expect(bul(calisma([A], eksik), ikisi)).toEqual([]);
  });
  it('K12: araya üçüncü iş, mola ya da kişi değişimi girince aynı çift tek satırda kalır', () => {
    expect(bul(calisma([A, yalnizF]), plan(is('a', 'T1', 9, 13), is('b', 'T2', 9, 13), is('c', 'T3', 10, 11)))).toMatchObject([{ isler: ['a', 'b'], araliklar: [{ S: 9, C: 13 }] }]);
    const uc = bul(calisma([kisi('1', ['D', 'E', 'F'])]), plan(is('a', 'T1', 9, 13), is('b', 'T2', 9, 13), is('c', 'T3', 10, 11)));
    expect(uc.map((x) => [x.isler, x.araliklar])).toEqual([[['a', 'b'], [{ S: 9, C: 13 }]], [['a', 'b', 'c'], [{ S: 10, C: 11 }]]]);
    const molali = { vardiyalar: [{ id: 'V', bas: '08:00', bit: '16:00', molalar: [{ bas: '12:00', bit: '12:30' }] }, { id: 'N', bas: '16:00', bit: '00:00' }] };
    expect(bul(calisma([A], {}, molali), plan(is('a', 'T1', 9, 14), is('b', 'T2', 9, 14)))).toMatchObject([{ isler: ['a', 'b'], araliklar: [{ S: 9, C: 12 }, { S: 12.5, C: 14 }] }]);
  });
  it('K13: süren işte aralık şimdiden başlar, geçmişte kalan çakışma yazılmaz', () => {
    const an = Date.UTC(2026, 9, 19, 7); // Türkiye saatiyle 10:00
    expect(bul(calisma([A]), plan(is('a', 'T1', 8, 13, { act: true }), is('b', 'T2', 8, 13, { act: true })), an)).toMatchObject([{ araliklar: [{ S: 10, C: 13 }] }]);
    expect(bul(calisma([A]), plan(is('a', 'T1', 8, 9.5), is('b', 'T2', 8, 13)), an)).toEqual([]);
  });
  it('aynı işlerin ayrı günlerdeki saatleri tek satırdır; gece arası aralığı böler', () => {
    const [x, ...kalan] = bul(calisma([A, kisi('3', ['D', 'E'], { vardiya: 'N' })]), plan(is('a', 'T1', 14, 34), is('b', 'T2', 14, 34)));
    expect(kalan).toEqual([]);
    expect(x?.araliklar).toEqual([{ S: 14, C: 24 }, { S: 32, C: 34 }]);
  });
  it('K5: eksik bildirilen, o istasyonu bilen herhangi biridir: sonuç makinelerin sırasına ve kimin listesinde olduğuna bağlı değildir', () => {
    const tz = (id: string, grup: string) => ({ id, ad: `ORN ${id}`, grup, opOran: 1, verim: 1, ucret: null, ucretIst: null, vardiyalar: ['V'] });
    const eksik = (grup: string) => ({ olaylar: [{ tip: 'eksik', gun: 0, vardiya: 'V', grup, n: 1 }] as unknown as PlanlamaCalismasi['olaylar'] });
    // İki iş iki kişiye düşer; E'yi bilen ikisinden biri eksikse yetmez. T2 yalnız ilk kişinin listesinde, T4 listesiz.
    const l = [kisi('1', ['D', 'E'], { makineler: ['T1', 'T2'] }), kisi('2', ['E'])], p = plan(is('a', 'T1', 9, 11), is('b', 'T4', 9, 11));
    for (const tezgahlar of [[tz('T2', 'E'), tz('T4', 'E'), tz('T1', 'D')], [tz('T4', 'E'), tz('T2', 'E'), tz('T1', 'D')]]) {
      expect(bul(calisma(l, eksik('E'), { tezgahlar }), p)).toMatchObject([{ isler: ['a', 'b'], kisiler: ['ORN 1', 'ORN 2'], eksik: 1 }]);
    }
    // İstasyonu yalnız makine listesinden bilen de eksik olan olabilir: geriye bakacak kimse kalmaz.
    expect(bul(calisma([kisi('1', ['D'], { makineler: ['T2'] })], eksik('E')), ikisi)).toEqual([]);
    expect(bul(calisma([kisi('1', ['D'], { makineler: ['T2'] })]), ikisi)).toHaveLength(1);
    // El işi istasyonunda eksik olan, işlere bakmayan öteki kişi olabilir: kimse iki işte değildir.
    const el = [kisi('1', ['D', 'E', 'K']), kisi('2', ['K']), kisi('4', ['D', 'E'])];
    for (const eller of [['kisi-1', 'kisi-2'], ['kisi-2', 'kisi-1']]) {
      expect(bul(calisma(el, eksik('K'), { tezgahlar: [...eller.map((id) => tz(id, 'K')), tz('T1', 'D'), tz('T2', 'E')] }), ikisi)).toEqual([]);
    }
  });
  it('K5: taslaktaki ek mesai, listeli makinenin ek mesaisi ve gece vardiyasıyla çakışan ek mesai', () => {
    const gececi = kisi('2', ['E'], { vardiya: 'N' }), mesai = (m: string, gunu = 0) => [{ id: 'm1', tip: 'mesai', m, gun: gunu, vardiya: 'V', personel: '2' }] as unknown as PlanlamaCalismasi['ekMesai'];
    expect(bul(calisma([A, gececi], { olaylar: mesai('T2') as unknown as PlanlamaCalismasi['olaylar'] }), ikisi)).toEqual([]);
    const listeli = kisi('1', ['D', 'E'], { makineler: ['T2'] });
    expect(bul(calisma([listeli, gececi], { ekMesai: mesai('T2') }), ikisi)).toEqual([]);
    // Listesiz makineye kalan, aynı istasyonun listeli makinesine bakmaz.
    const tezgahlar = [['T1', 'D'], ['T2', 'E'], ['T3', 'E']].map(([id, grup]) => ({ id, ad: `ORN ${String(id)}`, grup, opOran: 1, verim: 1, ucret: null, ucretIst: null, vardiyalar: ['V', 'N'] }));
    expect(bul(calisma([listeli, gececi], { ekMesai: mesai('T3') }, { tezgahlar }), ikisi)).toHaveLength(1);
    // Önceki günün gecesi 06.00'da biter, ek mesai 05.00'te başlar: motor gibi sayılmaz.
    const vardiyalar = [{ id: 'V', bas: '05:00', bit: '13:00' }, { id: 'N', bas: '22:00', bit: '06:00' }];
    expect(bul(calisma([A, gececi], { ekMesai: mesai('T2', 1) }, { vardiyalar }), plan(is('a', 'T1', 33, 35), is('b', 'T2', 33, 35)))).toHaveLength(1);
  });
  it('gece yarısını aşan vardiyada kişi önceki günün vardiyasındadır', () => {
    const vardiyalar = [{ id: 'V', bas: '08:00', bit: '16:00' }, { id: 'N', bas: '22:00', bit: '06:00' }], gece = plan(is('a', 'T1', 25, 27), is('b', 'T2', 25, 27));
    expect(bul(calisma([{ ...A, vardiya: 'N' }], {}, { vardiyalar }), gece)).toMatchObject([{ isler: ['a', 'b'], araliklar: [{ S: 25, C: 27 }] }]);
    expect(bul(calisma([{ ...A, vardiya: 'N' }, kisi('2', ['E'], { vardiya: 'N' })], {}, { vardiyalar }), gece)).toEqual([]);
  });
  it('K12: üçüncü iş yeni gelen kişiyle birlikte girerse ilk çift o anda biter', () => {
    const vardiyalar = [{ id: 'V', bas: '08:00', bit: '16:00' }, { id: 'N', bas: '10:00', bit: '16:00' }];
    const l = bul(calisma([A, kisi('2', ['D', 'E', 'F'], { vardiya: 'N' })], {}, { vardiyalar }), plan(is('a', 'T1', 9, 12), is('b', 'T2', 9, 12), is('c', 'T3', 10, 12)));
    expect(l.map((x) => [x.isler, x.kisiler, x.araliklar])).toEqual([[['a', 'b'], ['ORN 1'], [{ S: 9, C: 10 }]], [['a', 'b', 'c'], ['ORN 1', 'ORN 2'], [{ S: 10, C: 12 }]]]);
  });
  it('yazılar: saat, işler ve neden', () => {
    const { D } = calisma([A]), zaman = (t: number) => saatYaz(D, t), ad = (id: string) => `Örnek ${id}`;
    const [x] = bul(calisma([A]), ikisi);
    expect(x && cakismaYazisi(x, zaman, ad)).toEqual({ saat: '19.10 Pzt 10:00–11:00', isler: 'Örnek a ve Örnek b', neden: 'İkisine de o saatte yalnız ORN 1 bakabiliyor' });
    expect(cakismaYazisi({ isler: ['a', 'b', 'c'], kisiler: ['ORN 1', 'ORN 2'], eksik: 1, araliklar: [{ S: 23, C: 25 }, { S: 33, C: 34 }] }, zaman, ad))
      .toEqual({ saat: '19.10 Pzt 23:00–20.10 Sal 01:00 ve 1 aralık daha', isler: 'Örnek a, Örnek b ve Örnek c', neden: '3 iş, 2 kişi (1 eksik bildirildi): ORN 1, ORN 2' });
  });
});
