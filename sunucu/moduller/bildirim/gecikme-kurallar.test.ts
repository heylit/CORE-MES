import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { gecikmeNedenHatasi, gecikmeOnerisi, gecikmeyiGorebilir, hedefGecti } from './gecikme-kurallar.ts';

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

  it('"Diğer" açıklama ister; öteki nedenler ve nedensiz yazma açıklamasız geçer', () => {
    assert.equal(gecikmeNedenHatasi('diger', '  ')?.alan, 'aciklama');
    assert.equal(gecikmeNedenHatasi('diger', 'Elle yazılan'), null);
    assert.equal(gecikmeNedenHatasi('malzeme', ''), null);
    assert.equal(gecikmeNedenHatasi(null, ''), null);
  });

  it('hedef geçti: yalnız açık aksiyonda ve hedef bugünden önceyse', () => {
    assert.equal(hedefGecti('2030-01-09', null, '2030-01-10'), true);
    assert.equal(hedefGecti('2030-01-10', null, '2030-01-10'), false);
    assert.equal(hedefGecti('2030-01-09', '2030-01-09T10:00:00.000Z', '2030-01-10'), false);
    assert.equal(hedefGecti(null, null, '2030-01-10'), false);
  });
});
