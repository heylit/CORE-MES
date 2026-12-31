// Hatalı parçanın payı lotun hangi satırından alınır (saf kural). Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { type LotSatiri, payAyrimi, payKalemleri } from './hatali-pay-kurallar.ts';

const satir = (kaliteDurumu: KaliteDurumu, miktar: number, konumId = 1): LotSatiri => ({ malzemeId: 1, partiId: 1, konumId, statuId: 20, kaliteDurumu, miktar: BigInt(miktar) });
const sec = (adet: number, satirlar: LotSatiri[], donen: LotSatiri[] = []): string => {
  const r = payKalemleri([{ malzemeId: 1, statuId: 20, miktar: BigInt(adet) }], satirlar, new Set([1]), donen.map(({ kaliteDurumu, ...d }) => ({ ...d, kalite: kaliteDurumu })));
  return 'eksik' in r ? 'eksik' : r.kalemler.map((k) => `${k.kalite}@${String(k.konumId)}=${String(k.miktar)}`).join(' ');
};

describe('hatalı parçanın payı', () => {
  test('geri gelen satır, ondan çok duran satırdan öncedir', () => {
    assert.equal(sec(2, [satir('red', 5), satir('serbest', 2)], [satir('serbest', 2)]), 'serbest@1=2');
    assert.equal(sec(2, [satir('serbest', 5), satir('karar_bekliyor', 2)], [satir('karar_bekliyor', 2)]), 'karar_bekliyor@1=2');
    assert.equal(sec(2, [satir('serbest', 5), satir('serbest', 2, 7)], [satir('serbest', 2, 7)]), 'serbest@7=2');
  });
  test('geri gelen bilinmiyorsa serbest, sonra şartlı, sonra bekleyen; reddedilen en son; aynı kalitede çok olan', () => {
    assert.equal(sec(2, [satir('red', 9), satir('karar_bekliyor', 8), satir('sartli', 3), satir('serbest', 2)]), 'serbest@1=2');
    assert.equal(sec(2, [satir('red', 9), satir('karar_bekliyor', 8), satir('sartli', 3), satir('serbest', 1)]), 'sartli@1=2');
    assert.equal(sec(2, [satir('red', 9), satir('karar_bekliyor', 2)]), 'karar_bekliyor@1=2');
    assert.equal(sec(2, [satir('serbest', 3), satir('serbest', 6, 7)]), 'serbest@7=2');
  });
  test('tek satıra sığmayan pay önce geri gelen satırlardan, kalanı aynı yerdeki ötekilerden toplanır; başka yerden ve bekleyenden alınmaz', () => {
    assert.equal(sec(4, [satir('red', 2), satir('serbest', 3), satir('karar_bekliyor', 2)], [satir('serbest', 3), satir('karar_bekliyor', 1)]), 'serbest@1=3 karar_bekliyor@1=1');
    assert.equal(sec(4, [satir('serbest', 3), satir('karar_bekliyor', 2)], [satir('serbest', 3)]), 'eksik');
    assert.equal(sec(4, [satir('serbest', 3), satir('serbest', 3, 7)]), 'eksik');
    assert.equal(sec(8, [satir('red', 1), satir('serbest', 7)]), 'serbest@1=7 red@1=1');
    assert.equal(sec(4, [satir('red', 3), satir('sartli', 2)]), 'sartli@1=2 red@1=2');
    assert.equal(sec(9, [satir('red', 1), satir('serbest', 7)]), 'eksik');
  });
  test('5733: şartlı ile serbest birlikte alınır; her kalitenin payı kendi miktarıdır', () => {
    assert.equal(sec(3, [satir('sartli', 1), satir('serbest', 2)]), 'serbest@1=2 sartli@1=1');
    assert.equal(sec(8, [satir('red', 3), satir('sartli', 2), satir('serbest', 4)], [satir('sartli', 2)]), 'sartli@1=2 serbest@1=4 red@1=2');
  });
  test('5770: kırmızı olduğu bilinen parça, satırı payından en çok üç binde eksikse yine kırmızıdan ayrılır', () => {
    const sec5770 = (miktar: bigint, kirmizi: boolean, satirlar: LotSatiri[], yedek: LotSatiri[] = []): string => {
      const s = payKalemleri([{ malzemeId: 1, statuId: 20, miktar }], satirlar, new Set([1]), [], kirmizi, yedek);
      return 'eksik' in s ? 'eksik' : s.kalemler.map((x) => `${x.kalite}=${String(x.miktar)}`).join(' ');
    };
    const [kirmizi, saglam] = [(n: bigint): LotSatiri => ({ ...satir('red', 1), miktar: n }), (n: bigint): LotSatiri => ({ ...satir('serbest', 1), miktar: n })];
    assert.equal(sec5770(1334n, true, [kirmizi(1331n), saglam(3999n)]), 'red=1331');
    assert.equal(sec5770(1334n, true, [kirmizi(1330n), saglam(3999n)]), 'serbest=1334', 'eksik gerçektir');
    assert.equal(sec5770(1334n, true, [saglam(3999n)], [kirmizi(1332n)]), 'red=1332', 'öteki lotundan');
    assert.equal(sec5770(1334n, true, [kirmizi(2000n), saglam(3999n)]), 'red=1334');
    assert.equal(sec5770(1334n, false, [kirmizi(2000n), saglam(1332n)]), 'serbest=1332');
    assert.equal(sec5770(6n, true, [kirmizi(3n), saglam(12n)]), 'serbest=6', 'küçük parçada yuvarlama parçadan ayırt edilmez');
  });
  test('takılan: lotun malzemesi olmayan, ya da işlenmiş parça lottayken lotta hiç olmayan hâl', () => {
    const k = (malzemeId: number, statuId: number | null) => ({ malzemeId, statuId, miktar: 2n });
    const ayrim = (pay: ReturnType<typeof k>[], satirlar: LotSatiri[]) => {
      const { kendi, takilan } = payAyrimi(pay, satirlar, new Set([1]));
      return [kendi, takilan].map((l) => l.map((x) => `${String(x.malzemeId)}/${String(x.statuId)}`));
    };
    assert.deepEqual(ayrim([k(1, 20), k(2, null)], [satir('serbest', 5)]), [['1/20'], ['2/null']]);
    assert.deepEqual(ayrim([k(1, 20), k(1, 30)], [satir('serbest', 5)]), [['1/20'], ['1/30']]);
    assert.deepEqual(ayrim([k(1, 20), k(1, null)], [satir('serbest', 1)]), [['1/20'], ['1/null']], 'yetmeyen parça da kendisidir');
    assert.deepEqual(ayrim([k(1, 20), k(1, null)], [{ ...satir('serbest', 5), statuId: null }]), [['1/20', '1/null'], []], 'işlenmiş parça lotta yoksa eksiktir');
  });
});
