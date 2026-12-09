import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gecikmeOnerisi, gecikmeyiGorebilir } from './gecikme-kurallar.ts';

describe('gecikme kuralları (4319)', () => {
  it('emir bekleme kaynağı bekleme nedeninden öneri verir; teslim ve başka kaynak vermez', () => {
    assert.equal(gecikmeOnerisi('uretim-emirleri.bekleme-takim'), 'makine');
    assert.equal(gecikmeOnerisi('uretim-emirleri.bekleme-malzeme'), 'malzeme');
    assert.equal(gecikmeOnerisi('uretim-emirleri.bekleme-teslim'), null);
    assert.equal(gecikmeOnerisi('uretim-emirleri.bekleme-suruyor'), null);
    assert.equal(gecikmeOnerisi('satin-alma.teslim'), null);
  });

  it('görünürlük: kaynağı okumayan hiç görmez; yönetici görür; kişi K3 yapanı ya da K4 üstüyse görür', () => {
    const takip = { kademe: 3, yapanlar: [5], ustler: [9] };
    const g = { yonetici: false, kaynagiOkur: true, kisiId: 5, takip };
    assert.equal(gecikmeyiGorebilir(g), true);
    assert.equal(gecikmeyiGorebilir({ ...g, kaynagiOkur: false }), false);
    assert.equal(gecikmeyiGorebilir({ ...g, takip: { ...takip, kademe: 2 } }), false);
    assert.equal(gecikmeyiGorebilir({ ...g, kisiId: 9 }), false);
    assert.equal(gecikmeyiGorebilir({ ...g, kisiId: 9, takip: { ...takip, kademe: 4 } }), true);
    assert.equal(gecikmeyiGorebilir({ ...g, kisiId: 7 }), false);
    assert.equal(gecikmeyiGorebilir({ ...g, kisiId: 7, yonetici: true, takip: null }), true);
    assert.equal(gecikmeyiGorebilir({ ...g, takip: null }), false);
  });
});
