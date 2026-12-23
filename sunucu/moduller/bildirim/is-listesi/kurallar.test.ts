import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bildirimTuruMu, turSinifi } from '#paylasilan/sozlesme/bildirim.ts';
import { isAcilMi, isAnahtari, isleriKur, type IsBildirimi, type IsTakibi } from './kurallar.ts';

// 4875 a: bekleyen iş listesinin kuralları. Veriler uydurmadır (ORN-).
let sira = 0;
function b(tur: string, kimlik: string | null, ek: Partial<IsBildirimi> = {}): IsBildirimi {
  assert.ok(bildirimTuruMu(tur), `tanımsız tür: ${tur}`);
  sira += 1;
  return {
    id: sira, tur, sinif: turSinifi(tur), onem: 'uyari', baslik: `${tur} ${String(sira)}`, metin: null, yol: null, kaynakModul: tur.slice(0, tur.indexOf('.')),
    olusturuldu: `2030-01-01T00:00:${String(sira % 60).padStart(2, '0')}.000Z`, okundu: null, yapildi: null, onayBekler: false,
    tekilAnahtar: kimlik === null ? null : `${tur}:${kimlik}`, ...ek,
  };
}
const t = (kaynak: IsTakibi['kaynak'], kayit: string, kademe: number, ek: Partial<IsTakibi> = {}): IsTakibi =>
  ({ kaynak, kayit, baslik: `takip ${kayit}`, yol: '/satin-alma/talepler', kademe, gecikmeGun: kademe >= 3 ? kademe - 2 : null, sonGun: '2030-01-05', ...ek });

describe('bekleyen iş kuralları (4875)', () => {
  test('ISL-1: aynı işin görevi, hatırlatması ve kademeleri tek satır; ayrı kayıtlar ve ayrı işler ayrı satır', () => {
    const ayni = (...l: IsBildirimi[]) => new Set(l.map(isAnahtari)).size;
    assert.equal(ayni(
      b('satin-alma.siparis-bekliyor', 'ORN-1:siparis-bekliyor'), b('satin-alma.hatirlatma-siparis-bekliyor', 'ORN-1:onay-7'),
      b('satin-alma.kademe-siparis-verilmedi-gecikti', 'ORN-1:onay-7:k3'), b('satin-alma.kademe-siparis-verilmedi-yoneticide', 'ORN-1:onay-7:k4'),
    ), 1, 'sipariş verilecek talep');
    assert.equal(ayni(
      b('satin-alma.talep-onay-bekliyor', 'ORN-1'), b('satin-alma.hatirlatma-onay-bekliyor', 'ORN-1:2030-01-01T00:00:00.000Z'),
      b('satin-alma.kademe-talep-onay-gecikti', 'ORN-1:2030-01-01T00:00:00.000Z:k3'),
    ), 1, 'karar onayı');
    assert.equal(ayni(b('satin-alma.talep-onay-bekliyor', 'ORN-1:talep-onayi'), b('satin-alma.hatirlatma-taslak-bekliyor', 'ORN-1:2030-01-01T00:00:00.000Z')), 1, 'talep onayı');
    assert.equal(ayni(
      b('satin-alma.talep-onay-bekliyor', 'ORN-1'), b('satin-alma.talep-onay-bekliyor', 'ORN-1:siparis'), b('satin-alma.talep-onay-bekliyor', 'ORN-1:siparis-degisikligi'),
      b('satin-alma.talep-onay-bekliyor', 'ORN-1:talep-onayi'),
    ), 4, 'aynı talebin dört ayrı onayı');
    assert.equal(ayni(
      b('satin-alma.hatirlatma-teslim-yaklasiyor', 'ORN-1:t1:2030-01-05'), b('satin-alma.hatirlatma-teslim-gecikti', 'ORN-1:t1:2030-01-05'),
      b('satin-alma.kademe-teslim-gecikti', 'ORN-1:t1:2030-01-05:k3'),
    ), 1, 'sipariş teslimi');
    assert.equal(ayni(b('siparisler.onay-bekliyor', '12'), b('siparisler.kademe-onay-gecikti', '12:2030-01-01:k3')), 1, 'satış onayı');
    assert.equal(ayni(b('siparisler.onay-bekliyor', '1'), b('siparisler.kademe-onay-gecikti', '12:2030-01-01:k3')), 2, '1 ile 12 karışmaz');
    assert.equal(ayni(b('toplantilar.aksiyon', '4'), b('toplantilar.aksiyon-yaklasti', '4'), b('toplantilar.aksiyon-gecikti', '4')), 1, 'toplantı aksiyonu');
    assert.equal(ayni(b('projeler.hazirlik-hatirlatma', '9:k2'), b('projeler.hazirlik-gecikti', '9:k3'), b('projeler.hazirlik-devret', '9:k5')), 1, 'hazırlık görevi');
    assert.equal(ayni(b('stok.gkk-bekliyor', '5'), b('stok.gkk-bekliyor', '6')), 2, 'iki lot');
    assert.equal(ayni(b('stok.gkk-bekliyor', '5'), b('kalite-merkezi.gkk-karar-bekliyor', '5')), 2, 'aynı numaralı ayrı iş');
    assert.equal(ayni(b('siparisler.kademe-termin-gecikti', '3:2030-01-01:k3'), b('siparisler.kademe-plan-riski-gecikti', '3:2030-01-01:k3')), 2, 'termin ve plan riski ayrı');
  });

  test('ISL-1: kural satırı olayın işine girer; kimliksiz, haber ve yapılmış satır hiçbir işle birleşmez', () => {
    assert.equal(isAnahtari(b('stok.gkk-bekliyor', '5#kural-31')), isAnahtari(b('stok.gkk-bekliyor', '5')));
    const kimliksiz = [b('stok.gkk-bekliyor', null), b('stok.gkk-bekliyor', null)];
    assert.equal(new Set(kimliksiz.map(isAnahtari)).size, 2);
    const yapilmis = b('stok.gkk-bekliyor', '5', { yapildi: '2030-01-01T00:00:00.000Z', onayBekler: true });
    assert.notEqual(isAnahtari(yapilmis), isAnahtari(b('stok.gkk-bekliyor', '5')));
  });

  test('ISL-2: satır en ağır kademeyi anlatır, okunma sırası değiştirmez; yol kaydı açandır; önem en ağırdır', () => {
    const k4 = b('satin-alma.kademe-siparis-verilmedi-yoneticide', 'ORN-1:o:k4', { yol: '/satin-alma/talepler', okundu: '2030-01-02T00:00:00.000Z' });
    const gorev = b('satin-alma.siparis-bekliyor', 'ORN-1:siparis-bekliyor', { onem: 'bilgi', yol: '/satin-alma/talepler?talep=ORN-1', okundu: '2030-01-02T00:00:00.000Z' });
    const k3 = b('satin-alma.kademe-siparis-verilmedi-gecikti', 'ORN-1:o:k3', { yol: '/satin-alma/talepler' });
    const [is, ...kalan] = isleriKur([k4, gorev, k3], []);
    assert.equal(kalan.length, 0);
    assert.deepEqual(
      [is?.baslik, is?.kademe, is?.bolum, is?.yol, is?.onem, is?.sinif, is?.okunmamis, is?.olaylar.map((x) => x.id)],
      [k4.baslik, 4, 'gecikti', '/satin-alma/talepler?talep=ORN-1', 'uyari', 'gorev', true, [k3.id, gorev.id, k4.id]],
    );
  });

  test('ISL-3: takip bugünkü kademeyi verir; bildirimi olmayan gecikme listededir, yaklaşan yalnız bildirimiyle gelir', () => {
    const eski = b('satin-alma.kademe-teslim-gecikti', 'ORN-1:t1:2030-01-05:k3');
    const [geri] = isleriKur([eski], [t('satin-alma.teslim', 'ORN-1:t1:2030-01-05', 2)]);
    assert.deepEqual([geri?.bolum, geri?.kademe], ['yaklasiyor', 2], 'termin ileri alınınca gecikti sayılmaz');
    const yalniz = isleriKur([], [t('satin-alma.teslim', 'ORN-2:t1:2030-01-05', 3), t('satin-alma.teslim', 'ORN-3:t1:2030-01-05', 2)]);
    assert.deepEqual(yalniz.map((g) => [g.baslik, g.bolum, g.son, g.kaynakModul, g.olaylar.length]), [['takip ORN-2:t1:2030-01-05', 'gecikti', null, 'satin-alma', 0]]);
    const birlesik = isleriKur([b('satin-alma.siparis-bekliyor', 'ORN-1:siparis-bekliyor')], [t('satin-alma.siparis-verilmedi', 'ORN-1:o', 3)]);
    assert.deepEqual(birlesik.map((g) => [g.bolum, g.takip?.kayit]), [['gecikti', 'ORN-1:o']], 'görev ile takip aynı satır');
  });

  test('ISL-4: bölüm ve sıra: en çok geciken, son günü en yakın, okunacak, kalanda acil ve yeni önce', () => {
    const haber = b('stok.mal-kabul-yapildi', 'x', { onayBekler: true });
    const acil = b('stok.gkk-bekliyor', '1', { onem: 'acil' });
    const yeni = b('stok.gkk-bekliyor', '2');
    const l = isleriKur(
      [yeni, acil, haber, b('toplantilar.aksiyon-yaklasti', '3'), b('kalibrasyon.kademe-vade-yaklasiyor', '7:2030-01-04:k2')],
      [t('kalibrasyon.vade', '7:2030-01-04', 2, { sonGun: '2030-01-04' }), t('satin-alma.teslim', 'a', 3, { gecikmeGun: 1 }), t('satin-alma.teslim', 'b', 5, { gecikmeGun: 6 })],
    );
    assert.deepEqual(l.map((g) => g.bolum), ['gecikti', 'gecikti', 'yaklasiyor', 'yaklasiyor', 'onay', 'diger', 'diger']);
    assert.deepEqual(l.slice(0, 2).map((g) => g.takip?.gecikmeGun), [6, 1]);
    assert.equal(l[2]?.takip?.sonGun, '2030-01-04');
    assert.deepEqual(l[4]?.onayBekleyen, [haber.id]);
    assert.deepEqual(l.slice(5).map((g) => g.olaylar[0]?.id), [acil.id, yeni.id]);
    assert.deepEqual(l.map(isAcilMi), [true, true, false, false, false, true, false]);
  });
});
