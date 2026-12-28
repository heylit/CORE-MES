import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { acilisPaylari, payKiyasla, type AcilisGirdisi } from './pay-acilis-kurallar.ts';
import { aile, oku, topla, type Is } from './pay-kurallari-ortak.test.ts';

// 5247 K3, K5: eski stokun parçası hangi işin; ekranın bugün gösterdiği yazılır, bulunamayan sahipsiz kalır.
type Parca = AcilisGirdisi['bolme'];
const parca = (metin: string): Parca => oku(metin).map((p) => ({ ...p, emirId: p.emirId! }));
// satirlar: "A -:10" lotu kimsenin olmayan 10; "Al 1:10" 1 numaralı işin lotu.
const ac = (satirlar: string, g: { bolme?: string; sartli?: string; ustLotunda?: string; artan?: string; gizlenen?: string; eksi?: string; net?: string; kapali?: string; ayrilan?: string } = {}): string => {
  const a = aile(), artan = parca(g.artan ?? '');
  const paylar = acilisPaylari({
    satirlar: oku(satirlar).map(({ emirId, ...s }) => ({ ...s, lotEmriId: emirId })), bolme: parca(g.bolme ?? ''), sartli: parca(g.sartli ?? ''), ustLotunda: parca(g.ustLotunda ?? ''),
    artanlar: (y) => artan.filter((x) => x.konumId === y.konumId && x.partiId === y.partiId && x.statuId === y.statuId && x.kaliteDurumu === y.kaliteDurumu), gizlenenler: parca(g.gizlenen ?? ''),
    eksiler: parca(g.eksi ?? ''), eksililerinNetleri: parca(g.net ?? ''), kapaliKaliteNetleri: parca(g.kapali ?? ''), ayrilanlar: parca(g.ayrilan ?? ''),
    ustleri: (e) => [1, 11, 2].filter((u) => a.ustluk(e, u) !== null).sort((x, y) => a.ustluk(e, x)! - a.ustluk(e, y)!),
  });
  return topla(paylar, []);
};
const esit = (sonuc: string, beklenen: string): void => { assert.equal(sonuc, topla(oku(beklenen), [])); };

describe('parçanın sahibi: açılış', () => {
  const SATIRLAR: [string, string, Parameters<typeof ac>[1], string][] = [
    ['bölmede çıkan işin, çıkmayan sahipsiz', 'A -:10', { bolme: 'A 1:4 2:3' }, 'A -:3 1:4 2:3'],
    ['şartlı satır kesin paydan', 'As -:5', { sartli: 'As 2:2' }, 'As -:3 2:2'],
    ['işin lotu lotun işinin', 'Al 1:5', {}, 'Al 1:5'],
    ['kolun üst lotundan karşılanan kadarı kolun', 'Al 1:5, Bl 1:5', { ustLotunda: 'Al 11:7' }, 'Al 11:5, Bl 1:3 11:2'],
    ['başka işin lotuna kol yazılmaz', 'Al 2:5', { ustLotunda: 'Al 11:5' }, 'Al 2:5'],
    ['bitmiş işin artanı bölmenin bıraktığından', 'A -:5', { bolme: 'A 1:2', artan: 'A 2:9' }, 'A 1:2 2:3'],
    ['bölmenin zaten verdiği artan iki kez yazılmaz', 'A -:5', { bolme: 'A 2:2', artan: 'A 2:3' }, 'A -:2 2:3'],
    ['K3: başka işin onayla götürdüğü parçanın gizlediği artan; bakiye satırı yok', '', { artan: 'A 2:3', gizlenen: 'A 1:3' }, 'A 1:-3 2:3'],
    ['K3: bir kısmı gizli', 'A -:2', { bolme: 'A 2:2', artan: 'A 2:3', gizlenen: 'A 1:1' }, 'A 1:-1 2:3'],
    ['gizlenen artan yoksa eksi yazılmaz: açık eksiyi ekran bilir', 'A -:2', { gizlenen: 'A 1:3' }, 'A -:2'],
    ['açık eksi hem gizlediği parçayla hem kendisiyle yazılır, iki kez sayılmaz', '', { bolme: 'A 2:3', eksi: 'A 1:3', gizlenen: 'A 1:3', artan: 'A 2:3' }, 'A 1:-3 2:3'],
    ['işin eksisinin karşılığı başka yerde aynı işin', 'A -:-2, B -:5', { eksi: 'A 1:2', net: 'B 1:4' }, 'A 1:-2, B -:3 1:2'],
    ['karşılık boştakini aşmaz, işin başka hâldeki parçası karşılık değildir', 'A -:-3, B -:1, C" -:5', { eksi: 'A 1:3', net: 'B 1:4, C" 1:5' }, 'A 1:-3, B 1:1, C" -:5'],
    ['reddedilen satır hareketlerin işinden', 'Ar -:5', { kapali: 'Ar 1:3 2:2' }, 'Ar 1:3 2:2'],
    ['reddedilen satırdan iş yazılmadan çıkmışsa yalnız kesin olan yazılır', 'Ar -:6', { kapali: 'Ar 1:2 2:5' }, 'Ar -:1 1:1 2:4'],
    ['reddedilen lot: hareketi olmayan kadarı lotun işinin', 'Alr 1:5', { kapali: 'Alr 11:2' }, 'Alr 1:3 11:2'],
    ['hatalı parçanın kolu ayrılanı kadar, geldiği işin satırından', 'Ar -:5', { kapali: 'Ar 1:5', ayrilan: 'A 11:2' }, 'Ar 1:3 11:2'],
    ['kol parçasını başka satırda zaten taşıyorsa geçmez', 'A -:2, Ar -:5', { bolme: 'A 11:2', kapali: 'Ar 1:5', ayrilan: 'A 11:2' }, 'A 11:2, Ar 1:5'],
  ];
  for (const [ad, satirlar, g, beklenen] of SATIRLAR) test(ad, () => { esit(ac(satirlar, g), beklenen); });
  test('payların toplamı her yerde bakiyedir', () => {
    for (const [, satirlar, g] of SATIRLAR) {
      const bakiye = new Map<number, bigint>(), pay = new Map<number, bigint>();
      for (const s of oku(satirlar)) bakiye.set(s.konumId, (bakiye.get(s.konumId) ?? 0n) + s.miktar);
      for (const p of oku(ac(satirlar, g))) pay.set(p.konumId, (pay.get(p.konumId) ?? 0n) + p.miktar);
      for (const k of new Set([...bakiye.keys(), ...pay.keys()])) assert.equal(pay.get(k) ?? 0n, bakiye.get(k) ?? 0n);
    }
  });
});

describe('parçanın sahibi: ekranla karşılaştırma', () => {
  const kiyas = (ekran: string, kayit: string, degisen: Record<number, Is> = {}): [number, number, string[]] => {
    const k = payKiyasla(oku(ekran), oku(kayit), aile(degisen));
    return [k.satir, k.ayni, k.farklar.map((f) => `${f.sinif} ${String(f.satirlar.length)}`)];
  };
  const SATIRLAR: [string, string, string, [number, number, string[]], Record<number, Is>?][] = [
    ['aynı', 'A 1:5, B -:2', 'A 1:5, B -:2', [2, 2, []]],
    ['katılmış kolun payı katıldığı işindir', 'A 1:5', 'A 1:2 11:3', [1, 1, []], { 11: { k: 1, b: 1 } }],
    ['yalnız yer', 'A 1:5, B 2:5', 'A 2:5, B 1:5', [2, 0, ['yer 2']]],
    ['aynı ailede', 'A 11:5', 'A 12:5', [1, 0, ['aile 1']]],
    ['ekranda sahipsiz', 'A -:5', 'A 1:5', [1, 0, ['sahipsiz 1']]],
    ['kayıtta sahipsiz', 'A 1:5', 'A -:5', [1, 0, ['belirsiz 1']]],
    ['kimin parçasının gittiği belli değil', 'A 1:5', 'A 1:5 2:5 -:-5', [1, 0, ['belirsiz 1']]],
    ['başka işin eksisi yanında', 'A 1:2', 'A 1:3 2:-1', [1, 0, ['eksi 1']]],
    ['başka işin', 'A 1:5', 'A 2:5', [1, 0, ['farkli 1']]],
    ['bir hâldeki fark öteki hâli saymaz', 'A 1:5, A" 1:5', 'A 1:5, A" 2:5', [2, 1, ['farkli 1']]],
  ];
  for (const [ad, ekran, kayit, beklenen, degisen] of SATIRLAR) test(ad, () => { assert.deepEqual(kiyas(ekran, kayit, degisen), beklenen); });
});
