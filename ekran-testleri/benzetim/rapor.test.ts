import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { KosuKaydi } from './kayit.ts';
import { klasordenRapor, sonKosu } from './rapor.ts';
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

  it('son koşu ada göre en yenidir; klasör yoksa null', () => {
    kosu('sirala', []);
    assert.equal(sonKosu(join(gecici, 'sirala')), 'sirala');
    assert.equal(sonKosu(join(gecici, 'yok')), null);
  });
});
