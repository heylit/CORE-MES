import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DENETCI_SENARYOSU } from './denetci/robot-adimi.ts';
import { KosuKaydi } from './kayit.ts';
import { paketOzeti } from './paket-ozeti.ts';
import { DOSYA } from './sozlesme.ts';
import type { Sonuc } from './sozlesme.ts';

const gecici = mkdtempSync(join(tmpdir(), 'tmiv2-paket-ozeti-'));
after(() => { rmSync(gecici, { recursive: true, force: true }); });

let sira = 0;
function kosu(kok: string, tur: string, sonuclar: readonly (Sonuc | 'bos-kural')[], { yarim = false, bitir = true } = {}): void {
  sira += 1;
  const kosuId = `k${String(sira)}`;
  const k = new KosuKaydi({
    kok: join(kok, `kosu-${tur}`, kosuId), kosuId, taban: 'abc1234', tohum: 7, gunSayisi: 1, roller: ['ornek.depo'], senaryolar: ['s'], model: { kip: 'kapali', ustSinir: 0 },
  });
  k.ilerlemeKur({ s: yarim ? 2 : 1 });
  for (const sonuc of sonuclar) {
    const bos = sonuc === 'bos-kural';
    k.adim({
      gun: 1, rol: 'ornek.depo', senaryo: bos ? DENETCI_SENARYOSU : 's', adim: `adım ${sonuc}`, tur: 'api', sonuc: bos ? 'denenmedi' : sonuc, sureMs: 1, yontem: null, yol: null,
      beklenen: null, gelen: null, ileti: 'gizli ileti', ek: [],
    });
  }
  k.senaryoBitti('s');
  if (bitir) k.bitir('bitti');
}
const klasor = (ad: string): string => { const k = join(gecici, ad); mkdirSync(k); return k; };
const kararlar = (kok: string) => Object.fromEntries(paketOzeti(kok).kosular.map((k) => [k.ad, k.karar]));

describe('robot koşularının paket özeti', () => {
  it('her turun kararı ve sayısı çıkar; düşen adım bir kez, iletisi hiç yazılmaz', () => {
    const kok = klasor('a');
    kosu(kok, 'robot', ['gecti', 'dustu', 'dustu', 'ara-sira']);
    kosu(kok, 'tiklama', ['gecti']);
    const o = paketOzeti(kok);
    const robot = o.kosular.find((k) => k.ad === 'robot');
    assert.deepEqual([robot?.karar, robot?.commit, robot?.gecti, robot?.dustu, robot?.araSira, robot?.dusenler, robot?.dusenAdim], ['kaldi', 'abc1234', 1, 2, 1, ['s / adım dustu'], 1]);
    assert.equal(o.kosular.find((k) => k.ad === 'tiklama')?.karar, 'gecti');
    assert.ok(!JSON.stringify(o).includes('gizli ileti'));
  });

  it('T16: yarım, bitmemiş ya da hiç adım denememiş koşu geçti yazmaz', () => {
    const kok = klasor('b');
    kosu(kok, 'yarim', ['gecti'], { yarim: true });
    kosu(kok, 'surer', ['gecti'], { bitir: false });
    kosu(kok, 'bos', []);
    assert.deepEqual(kararlar(kok), { yarim: 'tamamlanmadi', surer: 'tamamlanmadi', bos: 'denenmedi' });
  });

  it('veri bulamayan denetçi kuralı yalnız tam turda eksik sayılır', () => {
    const kok = klasor('c');
    kosu(kok, 'robot', ['gecti', 'bos-kural']);
    kosu(kok, 'telefon', ['gecti', 'bos-kural']);
    assert.deepEqual(kararlar(kok), { robot: 'denenmedi', telefon: 'gecti' });
  });

  it('aynı turun son başlayan koşusu sayılır, klasör sırası önemsizdir', () => {
    for (const [ad, yeniOnce] of [['e', true], ['f', false]] as const) {
      const kok = klasor(ad);
      for (const [i, sonuc] of (['dustu', 'gecti'] as const).entries()) {
        kosu(kok, 'robot', [sonuc]);
        const kosuId = `k${String(sira)}`;
        const yol = join(kok, 'kosu-robot', kosuId, kosuId, DOSYA.ozet);
        const yeni = (i === 0) === yeniOnce;
        writeFileSync(yol, JSON.stringify({ ...JSON.parse(readFileSync(yol, 'utf8')) as object, baslangic: `2026-12-2${yeni ? '5' : '4'}T03:00:00.000Z` }));
      }
      assert.deepEqual(kararlar(kok), { robot: yeniOnce ? 'kaldi' : 'gecti' });
    }
  });

  it('klasör boşsa ya da turun özeti yoksa durur; komut satırı özeti yazar', () => {
    const kok = klasor('d');
    assert.throws(() => paketOzeti(kok), /klasörü yok/);
    mkdirSync(join(kok, 'kosu-robot'));
    assert.throws(() => paketOzeti(kok), /koşu özeti yok/);
    kosu(kok, 'robot', ['gecti']);
    const c = spawnSync(process.execPath, [fileURLToPath(new URL('./paket-ozeti.ts', import.meta.url)), kok], { encoding: 'utf8' });
    assert.equal((JSON.parse(c.stdout) as { kosular: { ad: string }[] }).kosular[0]?.ad, 'robot', c.stderr);
  });
});
