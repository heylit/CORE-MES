import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  artanDevirleri, ayirmaDevirleri, isinPayiniDevret, kapanisDevirleri, kapanisGeriDevirleri, payDevirleri,
  type EskiPayDevri, type Pay, type PayAilesi, type PayDevri, type PayHareketi,
} from './pay-kurallar.ts';
import { aile, kodu, oku, topla, yer, type Is } from './pay-kurallari-ortak.test.ts';

// Tetiğin yaptığı: hareket kendi işi adına düşer ve ekler.
function isle(paylar: readonly Pay[], h: PayHareketi): Pay[] {
  return [...paylar, ...(h.kaynak === null ? [] : [{ ...h.kaynak, emirId: h.sahip, miktar: -h.miktar }]), ...(h.hedef === null ? [] : [{ ...h.hedef, emirId: h.sahip, miktar: h.miktar }])];
}
const hareket = (metin: string, ek: Partial<PayHareketi> = {}): PayHareketi => {
  const [e, m, yol] = metin.split(' '), [k, h] = yol!.split('>');
  return { sahip: e === '-' ? null : Number(e), miktar: BigInt(Math.round(Number(m) * 1000)), kaynak: k === '' ? null : yer(k!), hedef: h === '' ? null : yer(h!), onayliEksi: false, ...ek };
};
const sonra = (paylar: readonly Pay[], h: PayHareketi, a: PayAilesi, eskiler: readonly EskiPayDevri[] = []): [string, PayDevri[]] => {
  const islenmis = isle(paylar, h), d = payDevirleri(h, islenmis, a, eskiler);
  return [topla(islenmis, d), d];
};

describe('parçanın sahibi: hareket kendi payından fazlasını alınca', () => {
  const SATIRLAR: [string, string, PayHareketi, string, Record<number, Is>?][] = [
    ['kendi payı yeter', 'A 1:5 2:3 -:4', hareket('1 5 A>A"'), 'A -:4 2:3, A" 1:5'],
    ['katılmış kolun parçası serbest', 'A 1:2 11:3', hareket('1 4 A>A"'), 'A 11:1, A" 1:4', { 11: { k: 1, b: 1 } }],
    ['hatalı parçanın kolu, parçanın ayrıldığı işten alır', 'A 12:3', hareket('13 1 A>'), 'A 12:2', { 13: { hatali: 12 } }],
    ['üstün parçası onaysız ve takassız alınmaz', 'A 1:5', hareket('11 2 A>A"'), 'A 1:5 11:-2, A" 11:2'],
    ['üstün parçası onaylı eksiyle serbest', 'A 1:5', hareket('11 2 A>A"', { onayliEksi: true }), 'A 1:3, A" 11:2'],
    ['üstün parçası takasla alınır', 'A 1:5, B 11:2', hareket('11 2 A>A"'), 'A 1:3, A" 11:2, B 1:2'],
    ['ailenin kapanmış üyesinden serbest', 'A 12:5', hareket('11 2 A>A"'), 'A 12:3, A" 11:2', { 12: { k: 1 } }],
    ['onaylı eksi sahipsizden önce durur', 'A -:5', hareket('1 2 A>A"', { onayliEksi: true }), 'A -:5 1:-2, A" 1:2'],
    ['sahipsiz, kapanmış başka işten önce', 'A -:1 2:5', hareket('1 3 A>A"'), 'A 2:3, A" 1:3', { 2: { k: 1 } }],
    ['açık kardeşin parçası takassız alınmaz', 'A 12:5', hareket('11 2 A>A"'), 'A 11:-2 12:5, A" 11:2'],
    ['açık kardeşin parçası takasla alınır', 'A 12:5, B 11:1', hareket('11 2 A>A"'), 'A 11:-1 12:4, A" 11:2, B 12:1'],
    ['takasta az önce hedefe konan sayılmaz', 'A 12:5', hareket('11 2 A>B'), 'A 12:3, B 12:2'],
    ['takas, az önce hedefe konanla değil başka yerde duranla yapılır', 'A 11:2, B 12:5', hareket('11 2 B>C'), 'A 12:2, B 12:3, C 11:2'],
    ['başka açık işin parçası alınmaz', 'A 2:5', hareket('1 2 A>A"'), 'A 1:-2 2:5, A" 1:2'],
    ['kalan binde bir yuvarlamadır', 'A 1:2 11:0.001', hareket('1 2.001 A>'), ''],
    ['lot bağlanınca pay kimdeyse ondan geçer', 'A 2:4', hareket('1 4 A>Al', { bagla: true }), 'Al 1:4'],
    ['red duran kolun parçası taşınınca kolun kalır', 'Ar 11:2', hareket('1 2 Ar>Br'), 'Br 11:2'],
    ['red duran kolun parçası yerine konunca kolun kalır, üstün parçasıyla takas olmaz', 'A 1:5, Ar 11:2', hareket('1 2 Ar>A'), 'A 1:5 11:2'],
    ['red duran parçanın yarısı taşınınca önce hareketin işininki gider', 'Ar 1:1 11:2', hareket('1 2 Ar>Br'), 'Ar 11:1, Br 1:1 11:1'],
    ['red duran başka açık işin parçası taşımayla da alınmaz', 'Ar 2:2', hareket('1 2 Ar>Br'), 'Ar 1:-2 2:2, Br 1:2'],
    ['yalnız yer değiştiren sahipsiz parça sahipsiz kalır', 'A -:5', hareket('1 2 A>B'), 'A -:3, B -:2'],
    ['yalnız yer değiştiren sahipsiz parça, işin başka yerdeki parçasıyla takas edilmez', 'A -:5, C 1:2', hareket('1 2 A>B'), 'A -:3, B -:2, C 1:2'],
    ['yalnız yer değiştiren artan kapanmış işin kalır', 'A 2:5', hareket('1 2 A>B'), 'A 2:3, B 2:2', { 2: { k: 1 } }],
    ['iş yazılmadan: önce kapanmış işin artanı', 'A 1:3 2:2', hareket('- 3 A>'), 'A 1:2', { 2: { k: 1 } }],
    ['iş yazılmadan: tek açık işinki', 'A 1:3', hareket('- 2 A>B'), 'A 1:1, B 1:2'],
    ['iş yazılmadan: iki açık iş varsa kimin olduğu bilinmez', 'A 1:3 2:3', hareket('- 2 A>'), 'A -:-2 1:3 2:3'],
    ['parça başka işin adıyla yazılmış, kolundur', 'Ar 11:2', hareket('1 2 Ar>A', { kendi: 11 }), 'A 11:2'],
    ['gelen parça üstten kolun eksisini kapatır', 'A 11:-2', hareket('1 5 >A'), 'A 1:3'],
    ['gelen sahipsiz parça eksiyi kapatır', 'A 1:-2', hareket('- 5 >A'), 'A -:3'],
    ['gelen başka işin parçası eksiyi kapatmaz', 'A 1:-2', hareket('2 5 >A'), 'A 1:-2 2:5'],
    ['sahipsiz parça tüketilince, işin başka yerdeki parçası onun yerine sahipsiz kalır', 'A -:5, B 1:2', hareket('1 2 A>A"'), 'A -:3, A" 1:2, B -:2'],
    ['iki üstten yakın olanınki önce alınır', 'A 1:3 11:3, B 111:4', hareket('111 4 A>'), 'A 1:2, B 1:1 11:3'],
    ['iş yazılmadan: kapanmış iş açıktan önce', 'A 1:2 2:3', hareket('- 3 A>'), 'A 2:2', { 1: { k: 1 } }],
    ['iş yazılmadan: kapanmışlardan son kapananınki önce', 'A 2:2 3:2', hareket('- 1 A>'), 'A 2:1 3:2', { 2: { k: 5 }, 3: { k: 1 } }],
    ['red duran lot bağlanınca da pay yeni işe geçer', 'Ar 2:4', hareket('1 4 Ar>Alr', { bagla: true }), 'Alr 1:4'],
    ['kardeşin lotu bağlanınca takas aranmaz', 'A 12:4', hareket('11 4 A>Al', { bagla: true }), 'Al 11:4'],
    ['geç takas reddedilen satırda yapılmaz', 'Ar 11:-2 12:5', hareket('11 3 >B'), 'Ar 11:-2 12:5, B 11:3'],
    ['geç takas: eksiği olan işe başka yerde parça gelir', 'A 11:-2 12:5', hareket('11 3 >B'), 'A 12:3, B 11:1 12:2'],
    ['geç takas: ailenin parçası eksiğin durduğu satıra gelir', 'A 1:-2, B 1:3', hareket('11 4 >A'), 'A 11:2, B 1:1 11:2'],
    ['geç takas: bir takas sıradakini açar', 'A 11:-2 12:3, C 12:-2 13:4', hareket('11 2 >B'), 'A 13:1, B 12:1 13:1, C 13:2'],
  ];
  for (const [ad, once, h, beklenen, degisen] of SATIRLAR) test(ad, () => { assert.equal(sonra(oku(once), h, aile(degisen))[0], beklenen); });

  test('üst iş 6, kol 4 götürür, üstün gidişi 5 olur: kardeşin payı azalmaz', () => {
    const a = aile();
    // İstasyonda 9 parça: üstün 5, kolun 4; üst onayla 6, kol 4 gönderir.
    const bir = sonra(oku('A 1:5 11:4'), hareket('1 6 A>B', { onayliEksi: true }), a)[0];
    const iki = sonra(oku(bir), hareket('11 4 A>B'), a)[0];
    assert.equal(iki, 'A 11:-1, B 1:5 11:5');
    assert.equal(sonra(oku(iki), hareket('1 1 B>A'), a)[0], 'B 1:5 11:4');
  });
  const eski = (d: readonly PayDevri[], hareketId = 5): EskiPayDevri[] => d.map((x, i) => ({ id: i + 1, hareketId, neden: x.neden, yer: x.yer, eski: x.eski, yeni: x.yeni, kalan: x.miktar }));
  test('geri alınan hareket parçayı alındığı işe, takası yerine döndürür; iki yarım geri alma toplamı aşmaz', () => {
    const a = aile(), once = 'A 12:5, B 11:2', h = hareket('11 2 A>A"');
    const [son, d] = sonra(oku(once), h, a);
    assert.equal(son, 'A 12:3, A" 11:2, B 12:2');
    assert.equal(sonra(oku(son), hareket('11 2 A">A'), a, eski(d))[0], once);
    const [yari, d2] = sonra(oku(son), hareket('11 1 A">A'), a, eski(d));
    assert.equal(yari, 'A 12:4, A" 11:1, B 11:1 12:1');
    const kalan = eski(d).map((e) => ({ ...e, kalan: e.kalan - d2.filter((x) => x.geriAlinanId === e.id).reduce((t, x) => t + x.miktar, 0n) }));
    assert.equal(sonra(oku(yari), hareket('11 1 A">A'), a, kalan)[0], once);
  });
  test('yarım geri almada en son alınan önce döner', () => {
    const a = aile({ 2: { k: 1 } }), [son, d] = sonra(oku('A -:1 2:5'), hareket('1 3 A>A"'), a);
    assert.equal(sonra(oku(son), hareket('1 1 A">A'), a, eski(d))[0], 'A 2:4, A" 1:2');
  });
  test('kendi eksisi duran işe dönen parça önce o eksiyi kapatır, alındığı işe geçmez', () => {
    const a = aile({ 2: { k: 1 } }), [son, d] = sonra(oku('A 2:2'), hareket('1 4 A>A"'), a);
    assert.equal(son, 'A 1:-2, A" 1:4');
    assert.equal(sonra(oku(son), hareket('1 1 A">A'), a, eski(d))[0], 'A 1:-1, A" 1:3');
  });
  test('dönen sahipsiz parça satırda sonradan açılan eksiyi kapatır', () => {
    const a = aile(), [son, d] = sonra(oku('A -:2'), hareket('1 2 A>A"'), a), eksili = sonra(oku(son), hareket('3 1 A>'), a)[0];
    assert.equal(eksili, 'A 3:-1, A" 1:2');
    assert.equal(sonra(oku(eksili), hareket('1 1 A">A'), a, eski(d))[0], 'A" 1:1');
  });
  test('takasta verilen parça yerinden gitmişse yalnız alınan döner; başka hareketin ve başka işin takasına dokunulmaz', () => {
    const a = aile(), [bir, d1] = sonra(oku('A 12:5, B 11:1, C 11:1'), hareket('11 1 A>A"'), a), [iki, d2] = sonra(oku(bir), hareket('11 1 A>A"'), a);
    assert.equal(iki, 'A 12:3, A" 11:2, B 12:1, C 12:1');
    const eskiler = [...eski(d1), ...eski(d2, 6).map((e) => ({ ...e, id: e.id + 10 }))], gitti = sonra(oku(iki), hareket('12 1 B>'), a)[0];
    assert.equal(sonra(oku(gitti), hareket('11 1 A">A'), a, eskiler)[0], 'A 12:4, A" 11:1, C 12:1');
    const [son, d] = sonra(oku('A 12:1 13:1, B 11:1, C 11:1'), hareket('11 2 A>A"'), a);
    assert.equal(son, 'A" 11:2, B 12:1, C 13:1');
    assert.equal(sonra(oku('A" 11:2, B 12:1'), hareket('11 1 A">A'), a, eski(d))[0], 'A 12:1, A" 11:1, B 11:1');
  });
  test('iş yazılmadan yer değiştiren parça dönerken sahipsiz parçaya dokunulmaz', () => {
    const a = aile(), [son, d] = sonra(oku('A 1:3'), hareket('- 2 A>B'), a);
    assert.equal(son, 'A 1:1, B 1:2');
    assert.equal(sonra(oku('A -:3 1:1, B 1:2'), hareket('- 2 B>A'), a, eski(d))[0], 'A -:3 1:3');
  });
  test('iş yazılmadan çıkan parça geri alınınca işine döner', () => {
    const a = aile(), [son, d] = sonra(oku('A 1:3'), hareket('- 2 A>'), a);
    assert.equal(sonra(oku(son), hareket('- 2 >A'), a, eski(d))[0], 'A 1:3');
  });
  test('kapanan işin artanı aile eksisini kapatır; bitiş geri alınınca kalan kadarı döner', () => {
    const a = aile({ 12: { k: 1 } }), once = oku('A 11:-2 12:5 2:-1'), d = kapanisDevirleri(12, once, a);
    assert.equal(topla(once, d), 'A 2:-1 12:3');
    assert.deepEqual(kapanisDevirleri(12, once, aile()), [], 'açık işin parçası kardeşin eksisini kapatmaz');
    const simdi = oku('A 2:-1 12:3');
    assert.equal(topla(simdi, kapanisGeriDevirleri(simdi, eski(d))), 'A 2:-1 11:-2 12:5');
  });
  test('devirde hatalı kol önce reddedilen parçayı, öteki ilk istasyonundakini alır; olandan fazlası geçmez', () => {
    const p = oku('A 1:2, Ar 1:2, B 1:2'), g = { kaynak: 1, hedef: 11, miktar: 3000n, onceKonum: 1 } as const;
    assert.equal(topla(p, isinPayiniDevret(p, { ...g, neden: 'hatali', kapaliKaliteOnce: true })), 'A 1:1 11:1, Ar 11:2, B 1:2');
    assert.equal(topla(p, isinPayiniDevret(p, { ...g, neden: 'bol', kapaliKaliteOnce: false })), 'A 11:2, Ar 1:2, B 1:1 11:1');
    assert.equal(topla(p, isinPayiniDevret(p, { ...g, miktar: 9000n, hedef: null, neden: 'kaldir', kapaliKaliteOnce: false })), 'A -:2, Ar -:2, B -:2');
  });
  test('elle ayırma önce sahipsizi, sonra kapanmış işin artanını alır; açık işe dokunmaz', () => {
    const p = oku('A -:1 2:3 3:5, B -:1');
    assert.equal(topla(p, ayirmaDevirleri(p, aile({ 2: { k: 1 } }), [yer('B'), yer('A')], 1, 4000n)), 'A 1:3 2:1 3:5, B 1:1');
    assert.equal(topla(p, ayirmaDevirleri(p, aile({ 2: { k: 1 } }), [yer('B'), yer('A')], 1, 9000n)), 'A 1:4 3:5, B 1:1');
  });
  test('rastgele hareketler: satır toplamı değişmez, takas kalmaz, hareketin işi istediğinden fazla almaz', () => {
    let tohum = 20261227;
    const r = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor((tohum / 2147483648) * n); };
    const isler = [null, 1, 11, 12, 13, 111, 2, 3, 21], yerler = ['A', 'B', 'Al', 'As', 'Cr', 'A"', 'B"'];
    for (let tur = 0; tur < 400; tur += 1) {
      const a = aile({ 12: r(2) === 0 ? { k: 1 } : {}, 2: r(2) === 0 ? { k: 2 } : {}, 13: r(3) === 0 ? { k: 3, b: 1 } : {}, 111: r(3) === 0 ? { hatali: 12 } : {} });
      let paylar: Pay[] = [];
      for (let adim = 0; adim < 12; adim += 1) {
        const k = r(4) === 0 ? null : yer(yerler[r(7)]!), hd = k !== null && r(4) === 0 ? null : yer(yerler[r(7)]!);
        const h: PayHareketi = { sahip: isler[r(9)]!, miktar: BigInt(1000 * (1 + r(5))), kaynak: k, hedef: hd, onayliEksi: r(3) === 0 };
        if (k !== null && hd !== null && kodu(k) === kodu(hd)) continue;
        const once = isle(paylar, h), d = payDevirleri(h, once, a), son = oku(topla(once, d));
        const toplam = (l: readonly Pay[]): string => { const t = new Map<string, bigint>(); for (const p of l) t.set(kodu(p), (t.get(kodu(p)) ?? 0n) + p.miktar); return [...t].filter(([, m]) => m !== 0n).sort().map(([x, m]) => `${x}=${String(m)}`).join(); };
        assert.equal(toplam(son), toplam(once), `tur ${String(tur)}, adım ${String(adim)}`);
        assert.ok(d.every((x) => x.miktar > 0n && x.eski !== x.yeni));
        if (k !== null && h.sahip !== null) {
          const alinan = d.filter((x) => x.neden === 'alma').reduce((t, x) => t + x.miktar, 0n), eksik = -(once.filter((p) => p.emirId === h.sahip && kodu(p) === kodu(k)).reduce((t, p) => t + p.miktar, 0n));
          assert.ok(alinan <= (eksik > 0n ? eksik : 0n));
        }
        for (const e of son) if (e.emirId !== null && e.miktar < 0n && e.kaliteDurumu !== 'red' && (k?.statuId === e.statuId || hd?.statuId === e.statuId)) {
          const yaninda = son.some((p) => p.emirId !== null && p.miktar > 0n && kodu(p) === kodu(e) && a.kok(p.emirId) === a.kok(e.emirId!)), baska = son.some((p) => p.emirId === e.emirId && p.miktar > 0n && p.statuId === e.statuId && p.kaliteDurumu !== 'red');
          assert.ok(!(yaninda && baska), `takas kaldı: ${topla(son, [])}`);
        }
        paylar = son;
      }
    }
  });
});

describe('parçanın sahibi: bitmiş işten artan başka işe verilince', () => {
  const ver = (metin: string, miktar: number, degisen: Record<number, Is> = {}): string => {
    const p = oku(metin);
    return topla(p, artanDevirleri(p, aile(degisen), { yer: yer('A'), eski: 1, yeni: 2, miktar: BigInt(miktar * 1000) }));
  };
  const SATIRLAR: [string, string, number, string, Record<number, Is>?][] = [
    ['yalnız o yerdeki parça geçer', 'A 1:5, B 1:5', 3, 'A 1:2 2:3, B 1:5'],
    ['kendi payı yetmezse ona katılanın, sonra kapanmış aile üyesinin', 'A 1:1 11:1 12:5', 4, 'A 12:3 2:4', { 11: { k: 1, b: 1 }, 12: { k: 1 } }],
    ['en son sahipsiz parça', 'A 1:1 -:5', 3, 'A -:3 2:3'],
    ['açık kardeşin ve başka işin parçasına dokunmaz, bulunmayanı yazmaz', 'A 1:1 11:4 3:4', 3, 'A 2:1 3:4 11:4'],
    ['alacak işin kendi parçası kendisinde kalır', 'A 1:2 2:3', 2, 'A 2:5'],
  ];
  for (const [ad, once, miktar, beklenen, degisen] of SATIRLAR) test(ad, () => { assert.equal(ver(once, miktar, degisen), topla(oku(beklenen), [])); });
});
