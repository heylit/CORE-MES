import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, test } from 'node:test';
import { rastgele } from './rastgele-atolye-ortak.test.ts';
import { tasimaItmesi, type BagTuru, type TasimaGirdisi, type TasimaIsi, type TasimaSonucu } from './tasima-kurallar.ts';

// 5535: öncülünden çok erkene taşınan işte öncüller geri çekilir. Her ardıl denemesi bütün öncülleri baştan denediği için hesap operasyon
// sayısıyla katlanıyordu ve sunucunun tek iş parçacığını tutuyordu: 5 operasyonda 8 saniye, 6 operasyonda dakikalar. Veriler uydurmadır.
// Süre değil, sorulan yer sayısı ölçülür; sınır aşılınca deneme beklemeden düşer.
const SORU_SINIRI = 60_000;
const say = (g: TasimaGirdisi, sinir = SORU_SINIRI) => {
  let soru = 0;
  return { g: { ...g, yer: (id: string, m: string, t: number) => { if (++soru > sinir) throw new Error(`hesap ${String(sinir)} yer sorusunu aştı`); return g.yer(id, m, t); } }, soru: () => soru };
};

interface Adim { m: string; S: number; d: number; lot?: number; sabit?: boolean; fas?: boolean }
function emir(adimlar: Adim[], bag: BagTuru = 'b', ek: Partial<TasimaGirdisi> = {}): TasimaGirdisi {
  const id = (i: number) => `E1.${String((i + 1) * 10)}`;
  const isler = new Map<string, TasimaIsi>(adimlar.map((a, i) => [id(i), { id: id(i), job: 'E1', opNo: String((i + 1) * 10), m: a.m, S: a.S, C: a.S + a.d, lot1: a.S + (a.lot ?? a.d), sabit: a.sabit ?? false, fas: a.fas ?? false }]));
  return {
    isler, onculler: new Map(adimlar.slice(1).map((_, i) => [id(i + 1), [[id(i), bag]]])), simdi: 10, donuk: 10, ufuk: 1000, tasimaSaat: 0,
    yer: (k, _m, t) => { const i = isler.get(k)!; return { S: t, C: t + (i.C - i.S), lot1: t + (i.lot1 - i.S) }; },
    saatMetni: String, tezgahAdi: (m) => `Tezgah ${m}`, ...ek,
  };
}
// İlk adım uzun, sonrakiler sekizer saat; son adım ilk adım bitmeden bir yere bırakılır, öncüller sığmaz.
const zincir = (n: number, ek: { ilk?: Partial<Adim>; tezgah?: (i: number) => string; lot?: number } = {}): Adim[] =>
  Array.from({ length: n }, (_, i) => ({ m: ek.tezgah?.(i) ?? `M${String(i)}`, S: i === 0 ? 12 : 72 + (i - 1) * 8, d: i === 0 ? 60 : 8, ...(ek.lot === undefined ? {} : { lot: ek.lot }), ...(i === 0 ? ek.ilk : {}) }));

function rastgeleAtolye(tohum: number) {
  const r = rastgele(tohum), tam = (n: number) => Math.floor(r() * n), makine = 1 + tam(3), vardiya = tam(2) === 1, payda = [1, 2, 7, 60][tam(4)]!;
  const isler = new Map<string, TasimaIsi>(), onculler = new Map<string, [string, BagTuru][]>(), sure = new Map<string, number>(), ilkParti = new Map<string, number>();
  // Tek vardiya 08.00-16.30; vardiyasız atölye kesintisiz çalışır.
  const yer = (id: string, _m: string, t: number) => {
    let S = t, kalan = sure.get(id)!;
    if (vardiya) { const g = Math.floor(t / 24) * 24, h = t - g; S = h < 8 ? g + 8 : h >= 16.5 ? g + 32 : t; }
    let C = S;
    while (vardiya && kalan > Math.floor(C / 24) * 24 + 16.5 - C) { const g = Math.floor(C / 24) * 24; kalan -= g + 16.5 - C; C = g + 32; }
    C += kalan;
    return { S, C, lot1: Math.min(C, S + ilkParti.get(id)!) };
  };
  for (let j = 0, emirSayisi = 2 + tam(3); j < emirSayisi; j++) {
    let t = 5 + tam(40 * payda) / payda;
    for (let i = 0, n = 1 + tam(5); i < n; i++) {
      const id = `E${String(j)}.${String(i)}`, m = `M${String(tam(makine))}`;
      sure.set(id, (1 + tam(10 * payda)) / payda); ilkParti.set(id, sure.get(id)! * (0.2 + r() * 0.8));
      const y = yer(id, m, t), p = r();
      isler.set(id, { id, job: `E${String(j)}`, opNo: String(i), m, ...y, sabit: p < 0.04, fas: p > 0.95 });
      if (i > 0) onculler.set(id, [[`E${String(j)}.${String(i - 1)}`, r() < 0.65 ? 'o' : 'b'], ...(i > 1 && r() < 0.5 ? [[`E${String(j)}.${String(i - 2)}`, r() < 0.5 ? 'o' : 'b'] as [string, BagTuru]] : [])]);
      t = y.C + tam(16 * payda) / payda;
    }
  }
  const simdi = tam(6), g: TasimaGirdisi = { isler, onculler, simdi, donuk: simdi, ufuk: 1500, tasimaSaat: r() < 0.3 ? 0.5 : 0, yer, saatMetni: String, tezgahAdi: String };
  const ardil = [...isler.values()].filter((i) => onculler.has(i.id));
  const tasimalar = ardil.length === 0 ? [] : Array.from({ length: 6 }, () => { const x = ardil[tam(ardil.length)]!; return { id: x.id, m: x.m, S: Math.max(simdi, x.S - tam(40 * payda) / payda) }; });
  return { g, tasimalar };
}
// Aynı kural, çekilemeyen öncül akılda tutulmadan (atölye başına altı taşıma); kural değişince (5543) akılda tutma kapatılıp yeniden üretilir.
const BELLEKSIZ: Record<string, string> = {
  8038: '608bcff0 f08e1138 584ee3a5 f741abc0 f08e1138 2e2a7be6',
  8039: 'cb94a264 bdb822c7 3262d1f3 cb94a264 92eb937e 488cceb1',
  8044: '34b986d8 a0b33a72 db973e11 34b986d8 fd5c1381 fd5c1381',
  8068: '970b7a41 dde4d49e 18d34a22 644d603b 877a788d ae5ad060',
  8103: 'b52afbd7 43f290c4 15991b46 10fdceb3 3b3c5ad5 bf98c95f',
  8107: '8aeaa112 8aeaa112 6b0ab25d ac06229f 565b2c3a 0f8bdbad',
  8119: '22ceb6e1 cf48bc32 8d0358fd 78441957 29a5be3b eced0d95',
  8124: 'e493cc50 e7099042 491a81c6 8afa9013 070408e0 77ea9329',
  8143: '932416ce 76d3ae30 b80a8210 8a8a445e dd56966f 4a4e2a00',
  8161: 'e63433f6 b2d97cb3 4bfc47a6 190da6b1 56991dd0 99458337',
  8202: '70e35b07 bce1228a 17bb08e5 bce1228a 5aa36032 bce1228a',
  8211: '2cd10a2d d297df3e 4c8e7033 a092203c 9d43c7a2 d2507aa6',
  8228: 'ee47df7d fa6692de b5333727 775a19ea 7879012a c7d0af16',
  8242: '259cb7e9 12b96193 64acebbd c94b9218 5d4a9f1c 21f2f652',
  8263: '525de334 525de334 63c7eb9c e997490a c9165747 250253d6',
  8284: 'c8817054 070778ff 9d31212a 059fb974 cb0a9304 de725d99',
  8303: '0f8853f7 2f0bbd73 eb00910c 1f4fb4e1 1f4fb4e1 8babb26f',
  8340: 'af7c51b0 afe62461 3d8e6a7b 664c44f1 934d56cb 664c44f1',
  8348: '6b46d929 3cbd9f6d aa50023e 125415a9 3cbd9f6d 8c1a0e70',
  8378: '2b6953f5 750274df baa50cbe f4c382b2 90bc9b61 b372069a',
  8380: 'ac6281d8 62f2daa7 581c131a 8b103158 0f58426c f8c05523',
  8383: 'fead1ceb a273d400 3033fcce c648c2f8 2a86cd72 a0451c1c',
  8391: '470f18a0 16b94f77 4cc2662a 470f18a0 06e76b21 1c9643e2',
  8396: '67463555 b4888fc1 aeafbf5f 97d81b76 dafc72cd f09799a5',
};
const ozet = (s: TasimaSonucu) => createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0, 8);

describe('geri çekme hesabı (5535)', () => {
  // Son adım ilk adım bitmeden bir yere bırakılır; öncüller sığmaz, iş onların ardına kayar. Eski hesap ayrı tezgâhlı hâllerin hepsinde sınırı aşar.
  const haller: [string, string, Adim[], BagTuru?, Partial<TasimaGirdisi>?][] = [
    ['5 operasyon', 'OP 40 en erken 88 başlayabilir (şimdi); OP 50 96 saatine kaydı.', zincir(5)],
    ['6 operasyon', 'OP 50 en erken 96 başlayabilir (şimdi); OP 60 104 saatine kaydı.', zincir(6)],
    ['8 operasyon', 'OP 70 en erken 112 başlayabilir (şimdi); OP 80 120 saatine kaydı.', zincir(8)],
    ['12 operasyon', 'OP 110 en erken 144 başlayabilir (şimdi); OP 120 152 saatine kaydı.', zincir(12)],
    ['8 operasyon, ilki başlamış', 'OP 70 en erken 112 başlayabilir (şimdi); OP 80 120 saatine kaydı.', zincir(8, { ilk: { sabit: true } })],
    ['8 operasyon, ilki fasonda', 'OP 70 en erken 112 başlayabilir (şimdi); OP 80 120 saatine kaydı.', zincir(8, { ilk: { fas: true, m: 'F' } })],
    ['8 operasyon, taşıma süresi var', 'OP 70 en erken 112 başlayabilir (şimdi); OP 80 120.5 saatine kaydı.', zincir(8), 'b', { tasimaSaat: 0.5 }],
    ['8 operasyon, örtülü bağ', 'OP 70 en erken 111 başlayabilir (şimdi); OP 80 118 saatine kaydı.', zincir(8, { lot: 7 }), 'o'],
    ['8 operasyon, iki tezgâh dönüşümlü', 'OP 70 en erken 112 başlayabilir (şimdi); OP 80 120 saatine kaydı.', zincir(8, { tezgah: (i) => `M${String(i % 2)}` })],
    ['6 operasyon, örtülü bağ, iki tezgâh', 'OP 50 en erken 95 başlayabilir (şimdi); OP 60 102 saatine kaydı.', zincir(6, { lot: 7, tezgah: (i) => `M${String(i % 2)}` }), 'o'],
  ];
  for (const [ad, ileti, adimlar, bag, ek] of haller) {
    test(`öncülden çok erkene taşıma, ${ad}: hesap katlanmaz, iş aynı yere oturur`, () => {
      const s = say(emir(adimlar, bag, ek)), son = adimlar.length - 1;
      assert.equal(tasimaItmesi(s.g, `E1.${String((son + 1) * 10)}`, adimlar[son]!.m, 42).ileti, ileti);
      assert.ok(s.soru() < 3000, `sorulan yer ${String(s.soru())}`);
    });
  }

  test('akılda tutulan işe yaramasa da hesap durur: deneme sınırı aşılınca öncül yerinde kalır, iş ardına kayar', () => {
    // Her saat başka bir küsurata oturur; hiçbir deneme ötekinin tekrarı değildir.
    const g = emir(zincir(8)), s = say({ ...g, yer: (id, m, t) => { const y = g.yer(id, m, t)!, k = ((t * 6.18034) % 1) / 997 + 1e-5; return { S: y.S + k, C: y.C + k, lot1: y.lot1 + k }; } }, 250_000);
    const r = tasimaItmesi(s.g, 'E1.80', 'M7', 62);
    assert.ok(s.soru() > 200_000, `deneme sınıra varmadı: ${String(s.soru())}`);
    assert.equal(r.gecerli, true);
    assert.deepEqual(r.isler.map((i) => [i.isId, i.tur, Math.floor(i.S)]), [['E1.80', 'tasinan', 120]]);
  });

  const kur = (l: [string, string, number, number, boolean?][], onculler: [string, [string, BagTuru][]][], yer?: TasimaGirdisi['yer']): TasimaGirdisi => {
    const isler = new Map<string, TasimaIsi>(l.map(([id, m, S, d, sabit = false]) => [id, { id, job: id.split('.')[0]!, opNo: id.split('.')[1]!, m, S, C: S + d, lot1: S + d, sabit, fas: false }]));
    const duz: TasimaGirdisi['yer'] = (id, _m, t) => { const i = isler.get(id)!; return { S: t, C: t + (i.C - i.S), lot1: t + (i.C - i.S) }; };
    return { isler, onculler: new Map(onculler), simdi: 10, donuk: 10, ufuk: 1000, tasimaSaat: 0, yer: yer === undefined ? duz : (id, m, t) => yer(id, m, t) ?? duz(id, m, t), saatMetni: String, tezgahAdi: String };
  };
  const yerler = (r: TasimaSonucu) => Object.fromEntries(r.isler.map((i) => [i.isId, i.S]));

  test('önce yer bulamayan öncül, kardeşi yerini değiştirince yeniden denenir', () => {
    // Tezgâh 1'de iki boşluk var: 10-20 ve 30-40. OP 20 (9 sa) geç boşluğu tutunca OP 30'a yer kalmaz (OP 10 25'te biter, erken boşluk ona erken).
    // OP 40 çeyrek saat öne gelince OP 20 erken boşluğa geçer, geç boşluk OP 30'a kalır.
    const g = kur([['E1.10', 'M0', 15, 10, true], ['E1.20', 'M1', 60, 9], ['E1.30', 'M1', 70, 5], ['E1.40', 'M9', 80, 8], ['E1.50', 'M8', 90, 4], ['E2.10', 'M1', 20, 10], ['E3.10', 'M1', 40, 20]],
      [['E1.30', [['E1.10', 'b']]], ['E1.40', [['E1.20', 'b'], ['E1.30', 'b']]], ['E1.50', [['E1.40', 'b']]]]);
    assert.deepEqual(yerler(tasimaItmesi(g, 'E1.50', 'M8', 47)), { 'E1.50': 47, 'E1.40': 38.75, 'E1.20': 11, 'E1.30': 33.75 });
  });
  test('ardılın mesaisi başka dakikada başlıyorsa öncül o dakikaya göre yeniden denenir', () => {
    // OP 10'un tek boşluğu tam kendi süresi kadar: 30,1-35,1. OP 20'nin tezgâhı 33-35,1 arası kapalı, 35'e bırakılınca 35,1'de başlar.
    const g = kur([['E1.10', 'M1', 60, 5], ['E1.20', 'M9', 70, 8], ['E1.30', 'M8', 90, 4], ['E2.10', 'M1', 10, 20.1], ['E3.10', 'M1', 35.1, 24.9]],
      [['E1.20', [['E1.10', 'b']]], ['E1.30', [['E1.20', 'b']]]], (id, _m, t) => (id === 'E1.20' && t >= 33 && t < 35.1 ? { S: 35.1, C: 43.1, lot1: 43.1 } : null));
    assert.deepEqual(yerler(tasimaItmesi(g, 'E1.30', 'M8', 47)), { 'E1.30': 47, 'E1.20': 35.1, 'E1.10': 30.1 });
  });

  test('kişinin başka el tezgâhındaki işi de dolu sayılır: geri çekilen öncül onun önüne oturur', () => {
    const g = kur([['E1.10', 'kisi-1-1', 60, 5], ['E1.20', 'M9', 70, 4], ['E2.10', 'kisi-1-2', 40, 10], ['E3.10', 'kisi-2-1', 34, 8]], [['E1.20', [['E1.10', 'b']]]]);
    assert.deepEqual(yerler(tasimaItmesi(g, 'E1.20', 'M9', 47)), { 'E1.20': 47, 'E1.10': 35 });
  });

  test('rastgele atölyelerde sonuç, belleksiz hesabın sonucuyla aynıdır', () => {
    const cikan = Object.fromEntries(Object.keys(BELLEKSIZ).map((t) => {
      const { g, tasimalar } = rastgeleAtolye(Number(t));
      return [t, tasimalar.map((x) => ozet(tasimaItmesi(g, x.id, x.m, x.S))).join(' ')];
    }));
    assert.deepEqual(cikan, BELLEKSIZ);
  });
});
