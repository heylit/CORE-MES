import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-iki-sevk.ts';
import { reddet, sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Sahte } from '../hata/sahte-sunucu.ts';

const sunucu = (ek: { ikinci?: number; neden?: string; depoda?: string; sevk?: string } = {}): Sahte => ({
  yanit: (c, n) => {
    if (c.yol.endsWith('/cikis')) return n === 1 ? tamam({}) : (ek.ikinci ?? 409) === 200 ? tamam({}) : reddet(ek.ikinci ?? 409, ek.neden ?? 'Bu kalemin son çıkışı yapılmış.');
    if (c.yol.startsWith('/api/akis/siparisler/')) return tamam({ kalemler: [{ sevkEdilen: ek.sevk ?? '10', yolda: '0' }] });
    return ek.depoda !== undefined && c.yol.startsWith('/api/stok/malzemeler/') && c.rol === 'ornek.depo' && n > 1 ? tamam({ bakiyeler: [], satir: { toplam: ek.depoda } }) : undefined;
  },
});

describe('Y4: iki kişi aynı malı sevk eder', () => {
  it('biri geçer öteki 409 alırsa geçer; çıkışlar iki ayrı kişinindir', async () => {
    const s = await sahteKos(senaryo, sunucu());
    assert.deepEqual(s.dusen, []);
    assert.equal(new Set(s.cagrilar.filter((c) => c.yol.endsWith('/cikis')).map((c) => c.rol)).size, 2);
  });
  it('ikisi de geçerse ya da biri 500 alırsa düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ ikinci: 200 }))).dusen.join(), /iki kişi aynı anda çıkarır: 200, 200/);
    assert.match((await sahteKos(senaryo, sunucu({ ikinci: 500 }))).dusen.join(), /200, 500/);
  });
  it('ikinciyi çift çıkış kuralı değil stok yokluğu durdurursa düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ neden: 'Bu ürün için stokta 0 adet var.' }))).dusen.join(), /200, 409 \(Bu ürün için stokta 0 adet var/);
  });
  it('stok ya da siparişin sevki iki kez yazılırsa düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ sevk: '20' }))).dusen.join(), /sevk 20/);
    assert.match((await sahteKos(senaryo, sunucu({ depoda: '-10' }))).dusen.join(), /depoda -10/);
  });
});
