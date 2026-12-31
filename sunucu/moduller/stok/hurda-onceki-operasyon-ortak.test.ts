// 5764, 5790: ayrılmadan yazılan hurdanın malzemesi, önceki operasyon daha az sayılmışken onun çıkışındandır; ham madde ikinci kez düşmez. Dizi
// dili karar-dizisi-ortak dosyasındadır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type Rota, kararDizisiOrtami, rotaAyari } from './karar-dizisi-ortak.test.ts';

// 65 kg ham madde, 9 parça, parça başına 5 kg. Sonunda işin bütün parçası kullanılmış, 20 kg ham madde kalmıştır.
const TAMAM = [
  '10:9 20:3 30:2 h30:2 20:6 30:5',
  'E30 10:9 20:3 30:2 h30:2 20:6 30:5',
  'E45 10:9 20:3 30:2 h30:2 20:2 20:4 30:2 30:3',
  '10:9 Z10 M3 b20:1 b30:1 bh30:1 b20:2 b30:1 20:6 30:6',
  '10:9 Z10 M3 20:2 30:1 h30:2 20:4 30:3 b20:3 b30:3',
  '10:9 20:3 30:2 h30:3 h30:-2 20:6 30:6',
  '10:9 20:3 30:2 A2 h30:1 20:6 K 30:4',
  '10:9 20:3 30:2 A1 H h30:1 20:6 30:5',
  'E45 10:9 20:9 30:9 h30:1 30:-1',
  '10:9 20:3 30:1 h30:4 20:1 h30:-1 20:5 30:5',
  '10:9 20:3 30:2 h30:3 30:-2 20:6 30:6',
  '10:3 20:3 h20:2 10:6 20:4 30:7',
  '10:3 20:3 h20:1 20:-1 10:6 20:6 30:8',
  '10:3 20:3 30:1 h20:2 20:-1 10:6 20:5 30:6',
];
// Önceki operasyonun bitişi geri alınıp kalanı sayılır.
const YENIDEN_ACILAN = [
  'Q10 Z10 Q20 Q30 h30:3 Y10 10:9 20:9 30:6',
  '10:3 20:3 30:2 h30:3 Z10 Z20 Y20 Y10 10:6 20:6 30:4',
  '10:9 20:3 30:2 A3 H Z10 Z20 Y20 20:6 30:4',
  '10:9 20:3 30:2 h30:2 Z10 Z20 h30:1 Y20 20:6 30:4',
  '10:9 20:3 30:2 h30:2 Z10 Z20 Y20 Z20 Y20 20:6 30:5',
  'E45 Q10 Z10 Q20 Q30 h30:3 Y10 10:9 20:9 30:6',
  'E45 10:9 20:3 30:2 Z10 Z20 h30:2 Y20 20:6 30:5',
];
// Önceki operasyon eksik bitirilir: hurdanın karşılığı artık gelmez, ham maddeden düşer.
const EKSIK_BITEN: [string, string][] = [
  ['10:3 20:3 30:2 h30:3 Z10 Z20 Z30', 'ham 40'],
  ['10:4 Z10 20:3 30:2 h30:2 Z20 Z30', 'ham 40, OP10 5'],
  ['10:3 20:3 30:2 A3 H Z10 Z20 Z30', 'ham 40'],
  ['10:4 20:3 30:2 A1 h30:1 H Z10 Z20 Z30', 'ham 40, OP10 5'],
  ['10:9 Z10 20:3 30:2 h30:3 20:1 Z20 30:-1', 'ham 20, OP10 25'],
];
// OP 20 fasondadır: dönen parça depodan istasyona teslim alınınca eksiyi kapatır.
const FASONDAN_DONEN = ['10:4 G4 D3 30:2 h30:2 D1 10:5 G5 D5 30:5', '10:9 G9 D3 30:2 h30:2 D6 30:5'];
// Terminalde "Malzeme istasyonda yok" Durdurur iken hurda sayımı durmaz, ham maddeden düşer; bitişi geri alınan operasyonda yeri yine düzelir.
const DURDURUR: [string, string][] = [
  ['10:9 20:3 30:2 h30:2 20:6 30:5', 'ham 15, OP20 5'],
  ['Q10 Z10 Q20 Q30 h30:3 Y10 10:9 20:9 30:6', 'ham 20'],
];
// Ham madde kalmamışken operasyon eksik bitirilir: bitiş durmaz, hurdanın karşılıksız kalan payı eksidedir.
const HAMSIZ_BITEN: [string, string, number][] = [
  ['10:9 20:3 30:2 h30:2 Z10 Z20', 'OP10 30, OP20 -5', -5],
  ['10:9 20:3 30:2 h30:3 Z10 Z20', 'OP10 30, OP20 -10', -10],
  ['10:3 20:3 30:2 h30:3 Z10 X29 Z20', 'OP20 -9', -9],
  ['Q10 Z10 Q20 Q30 h30:3 X29 Y10 X14 Z10 Z20', 'OP20 -13', -13],
];
// Birleşmede hurdanın malzemesi OP 10'un çıkışıdır: OP 20'nin sayımı, bitişi ve geri alınması onun yerini değiştirmez.
const DALLI: [string, string][] = [
  ['10:3 Z10 20:3 30:2 h30:3 Z20 Z30', 'ham 40'],
  ['10:3 Z10 20:3 30:2 h30:3 20:6', 'ham 40'],
  ['10:3 20:9 30:2 h30:3 10:6 30:4', 'ham 20'],
  ['Q10 Z10 20:9 Q30 h30:2 Y10 10:9 30:7', 'ham 20'],
  ['10:3 20:3 30:2 h30:3 20:6 10:6 30:4', 'ham 20'],
  ['10:3 20:9 30:2 A3 H Z10 Z20 Z30', 'ham 40'],
  ['10:3 20:9 30:2 A3 H 10:6 30:4', 'ham 20'],
  ['10:3 20:9 30:2 h30:3 Z10 Z20 Z30', 'ham 40'],
  ['10:3 20:9 30:2 h30:3 Z10 Y10 10:6 30:4', 'ham 20'],
  ['10:9 20:3 30:2 h30:3 Z20 Y20 20:6 30:4', 'ham 20'],
  ['10:3 20:9 30:2 h30:3 10:1 30:-1', 'ham 45'],
  ['10:3 20:9 30:2 A1 H h30:1 10:6 30:5', 'ham 20'],
];
export function dalliHurdaDizileri(): void {
  for (const lotlu of [true, false]) describe(`dallı rota, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
    const t = kararDizisiOrtami(`hood${lotlu ? 'l' : 'k'}`, lotlu);
    for (const [dizi, beklenen] of DALLI) test(dizi, async () => {
      t.kanalSec('terminal');
      const x = await t.kurVeYurut(dizi, { stok: '65', ...rotaAyari('dallı') });
      assert.deepEqual([await t.duran(x), await t.eksiler(x)], [beklenen, 0]);
    });
  });
}
export function hurdaDizileri(rota: Exclude<Rota, 'dallı'>, kume: 'sayılan' | 'biten'): void {
  for (const lotlu of [true, false]) describe(`${rota} rota, lot akışı ${lotlu ? 'açık' : 'kapalı'}, ${kume}`, { timeout: 280_000 }, () => {
    const t = kararDizisiOrtami(`hoo${rota === 'düz' ? 'd' : 'o'}${kume === 'biten' ? 'b' : 's'}${lotlu ? 'l' : 'k'}`, lotlu);
    const dene = (dizi: string, beklenen: string, { kanal = 'terminal', fason = false, stok = '65', eksi = 0 }: { kanal?: 'terminal' | 'ret'; fason?: boolean; stok?: string; eksi?: number } = {}): void => { test(`${dizi}${kanal === 'ret' ? ', Durdurur' : ''}`, async () => {
      t.kanalSec(kanal);
      const x = fason ? await t.fasonluYurut(dizi, 20) : await t.kurVeYurut(dizi, { stok, ...rotaAyari(rota) });
      assert.deepEqual([await t.duran(x), await t.eksiler(x)], [beklenen, eksi]);
    }); };
    if (kume === 'sayılan') {
      for (const d of TAMAM) dene(d, 'ham 20');
      // Sağlam azaltılınca dönen parça hurdanın eksisini hemen kapatır.
      dene('10:9 20:3 30:2 h30:3 20:1 30:-1', 'ham 20, OP10 25');
      if (rota === 'düz') for (const d of FASONDAN_DONEN) dene(d, 'ham 20', { fason: true });
    } else {
      for (const d of [...YENIDEN_ACILAN, ...(rota === 'düz' ? ['Q10 Z10 A3 H Y10 10:9 20:9 30:6'] : [])]) dene(d, 'ham 20');
      for (const [d, beklenen] of EKSIK_BITEN) dene(d, beklenen);
      for (const [d, beklenen, eksi] of HAMSIZ_BITEN) for (const x of [d, d.replace(' Z10', ' R Z10')]) dene(x, beklenen, { stok: '45', eksi });
      for (const [d, beklenen] of DURDURUR) dene(d, beklenen, { kanal: 'ret' });
    }
  });
}
