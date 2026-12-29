import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { KosuKaydi } from './kayit.ts';
import { lotSatiriYaz } from './lot-akisi.ts';
import { klasordenKapsama, klasordenRapor, sonKosular } from './rapor.ts';
import type { Sonuc } from './sozlesme.ts';

const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-robot-rapor-'));
after(() => { rmSync(gecici, { recursive: true, force: true }); });

function kosu(ad: string, sonuclar: Sonuc[], kopya = { biten: 1, beklenen: 1 }, bitir: 'bitti' | 'durdu' | null = 'bitti'): KosuKaydi {
  const k = new KosuKaydi({
    kok: join(gecici, ad), kosuId: ad, taban: 'abc1234', tohum: 7, gunSayisi: 1, roller: ['ornek.depo'], senaryolar: ['s'], model: { kip: 'kapali', ustSinir: 0 },
  });
  k.ilerlemeKur({ s: kopya.beklenen });
  for (const [i, sonuc] of sonuclar.entries()) {
    k.adim({ gun: 1 + (i % 2), rol: 'ornek.depo', senaryo: 's', adim: `adım ${sonuc}`, tur: 'api', sonuc, sureMs: 1, yontem: null, yol: null, beklenen: '5', gelen: '4|6', ileti: null, ek: [] });
  }
  for (let i = 0; i < kopya.biten; i += 1) k.senaryoBitti('s');
  if (bitir !== null) k.bitir(bitir);
  return k;
}
const karar = (k: KosuKaydi): string => klasordenRapor(k.klasor).karar;

describe('koşu raporu', () => {
  it('yalnız hepsi geçen ve biten koşu yeşildir', () => {
    assert.equal(karar(kosu('g', ['gecti', 'ara-sira', 'baglanmamis'])), 'gecti');
    assert.equal(karar(kosu('d', ['gecti', 'dustu', 'denenmedi'])), 'kaldi');
    assert.equal(karar(kosu('n', ['gecti', 'denenmedi'])), 'denenmedi');
  });

  it('lotla yürüyen iş sayısı raporun başında ayrı satırdır; hiçbiri yürümediyse koşu geçti sayılmaz', () => {
    const lotlu = (ad: string, sayi: readonly [number, number]): ReturnType<typeof klasordenRapor> => {
      const k = kosu(ad, ['gecti'], undefined, null);
      lotSatiriYaz(k, { gun: 1, rol: 'r', ne: 'iş', sayi });
      k.bitir('bitti');
      return klasordenRapor(k.klasor, { bosKuralSerbest: true });
    };
    const var_ = lotlu('lot-v', [8, 11]), yok = lotlu('lot-y', [0, 11]);
    assert.deepEqual([var_.karar, yok.karar], ['gecti', 'denenmedi']);
    assert.match(var_.metin, /^Üretim lotuyla yürüyen: 11 iş içinde 8\.$/m);
    assert.match(yok.metin, /^Üretim lotuyla yürüyen: 11 iş içinde 0\.$/m);
  });

  it('yarıda öldürülen koşu tamamlanmadı yazılır, bitmeyen senaryo adıyla görünür', () => {
    const r = klasordenRapor(kosu('y', ['gecti'], { biten: 1, beklenen: 3 }, null).klasor);
    assert.equal(r.karar, 'tamamlanmadi');
    assert.match(r.metin, /- s: 3 kopyadan 1 bitti, kalanı denenmedi/);
    assert.equal(karar(kosu('y2', ['gecti'], { biten: 1, beklenen: 3 })), 'tamamlanmadi');
    assert.equal(karar(kosu('y3', [], { biten: 0, beklenen: 1 }, null)), 'tamamlanmadi');
  });

  it('bütün senaryolar bitse de duran koşu tamamlanmadı yazılır', () => {
    assert.equal(karar(kosu('dur', ['gecti'], { biten: 1, beklenen: 1 }, 'durdu')), 'tamamlanmadi');
  });

  it('yalnız başarılı istek, uç başına bir kez kapsamaya yazılır', () => {
    const k = kosu('kapsama', ['gecti']);
    for (const [yol, durum] of [['/api/x/1', 200], ['/api/x/2', 201], ['/api/y', 403], ['/api/y', 500]] as const) k.istek('POST', yol, durum);
    assert.equal(readFileSync(join(k.klasor, 'istekler.txt'), 'utf8'), 'POST /api/x/1\n');
  });

  it('istek kaydı tutmayan tur bütün modülleri denenmemiş göstermez', async () => {
    assert.match(await klasordenKapsama(kosu('iz-yok', ['gecti']).klasor), /istek kaydı tutmadı; kapsama ölçülmedi/);
  });

  it('seçenekle yalnız kaydı olmayan denetçi kuralı kararı bozmaz; koşamayan kural ve denenmeyen adım bozar', () => {
    const denetcili = (ad: string, ileti: string, sonuclar: Sonuc[]): string => {
      const k = kosu(ad, sonuclar, undefined, null);
      k.adim({ gun: 1, rol: 'denetci', senaryo: 'denetci', adim: 'K16', tur: 'degismez', sonuc: 'denenmedi', sureMs: 1, yontem: null, yol: null, beklenen: '0 ihlal', gelen: '0 ihlal', ileti, ek: [] });
      k.bitir('bitti');
      return k.klasor;
    };
    const bos = denetcili('b-bos', '0 geri alma', ['gecti']);
    assert.equal(klasordenRapor(bos).karar, 'denenmedi');
    assert.equal(klasordenRapor(bos, { bosKuralSerbest: true }).karar, 'gecti');
    assert.match(klasordenRapor(bos, { bosKuralSerbest: true }).metin, /denetci \/ K16/);
    assert.equal(klasordenRapor(denetcili('b-kosmadi', 'denetçi koşmadı: tablo yok', ['gecti']), { bosKuralSerbest: true }).karar, 'denenmedi');
    assert.equal(klasordenRapor(denetcili('b-adim', '0 geri alma', ['gecti', 'denenmedi']), { bosKuralSerbest: true }).karar, 'denenmedi');
  });

  it('komut yalnız yeşil koşuda 0 ile çıkar; okunamayan koşu tamamlanmadı yazar', () => {
    const kos = (ad: string): [number | null, string] => {
      const c = spawnSync(process.execPath, [fileURLToPath(new URL('./rapor.ts', import.meta.url)), join(gecici, ad)], { encoding: 'utf8' });
      return [c.status, c.stdout.split('\n')[0] ?? ''];
    };
    kosu('c-yesil', ['gecti']);
    kosu('c-kirmizi', ['dustu']);
    mkdirSync(join(gecici, 'c-ozetsiz', 'kosu'), { recursive: true });
    assert.deepEqual(['c-yesil', 'c-kirmizi', 'c-ozetsiz', 'c-yok'].map(kos), [
      [0, '## Test robotu: GEÇTİ'], [1, '## Test robotu: KALDI'], [1, '## Test robotu: TAMAMLANMADI (koşu yarıda kesildi)'], [1, '## Test robotu: TAMAMLANMADI (koşu yarıda kesildi)'],
    ]);
  });

  it('aynı adım tek satırdır, sayısı ve günü yazar; tablo ayracı bozulmaz; tohum görünür', () => {
    const { metin } = klasordenRapor(kosu('t', ['dustu', 'dustu', 'dustu']).klasor);
    assert.match(metin, /\| s \/ adım dustu \| 3 \(2 gün\) \| 5 \| 4\\\|6 \|/);
    assert.match(metin, /tohum 7/);
  });

  it('her türün zamanca son koşusu okunur; klasör yoksa boş', () => {
    const kok = join(gecici, 'turler');
    const robot = '2026-12-23T20-00-00-000Z-t7';
    const adlar = ['2026-12-22T20-00-00-000Z-t99', robot, 'tiklama-2026-12-23T19-00-00-000Z-t7', 'tiklama-2026-12-21T19-00-00-000Z-t8', '2026-12-23T21-00-00-000Z-zorlama-dizi'];
    for (const ad of adlar) mkdirSync(join(kok, ad), { recursive: true });
    assert.deepEqual(sonKosular(kok), [robot, '2026-12-23T21-00-00-000Z-zorlama-dizi', 'tiklama-2026-12-23T19-00-00-000Z-t7']);
    assert.deepEqual(sonKosular(join(gecici, 'yok')), []);
  });

  it('aynı köke yazan yeşil tur kırmızı robotu örtmez; koşu klasörü verilirse yalnız o okunur', () => {
    const kok = join(gecici, 'ortak');
    const yaz = (ad: string, sonuc: Sonuc): string => {
      const eski = kosu(`ortak-${sonuc}`, [sonuc]).klasor;
      mkdirSync(kok, { recursive: true });
      renameSync(eski, join(kok, ad));
      return join(kok, ad);
    };
    yaz('2026-12-23T20-00-00-000Z-t7', 'dustu');
    const tur = yaz('tiklama-2026-12-23T21-00-00-000Z-t7', 'gecti');
    const kos = (yol: string): [number | null, string[]] => {
      const c = spawnSync(process.execPath, [fileURLToPath(new URL('./rapor.ts', import.meta.url)), yol], { encoding: 'utf8' });
      return [c.status, c.stdout.split('\n').filter((x) => x.startsWith('## '))];
    };
    assert.deepEqual(kos(kok), [1, ['## Test robotu: KALDI', '## Test robotu: GEÇTİ']]);
    assert.deepEqual(kos(tur), [0, ['## Test robotu: GEÇTİ']]);
  });
});
