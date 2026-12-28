import { describe, expect, it } from 'vitest';
import { adetGirdisi, adetMetni, girdiOlcusu, kutuAdi, parcaSayisi, stokMiktari } from './parca-adedi.ts';

// 4698 D4: hammaddesi kg olan işte bir parça 0,5 kg ise 1,5 kg üç parçadır; ekran 3 yazar, sunucuya kg gider.
describe('parça adedi ile stok miktarı', () => {
  it('birAdet yoksa miktar olduğu gibi yazılır ve gider', () => {
    expect([adetMetni('2000.000', {}), adetGirdisi('2000.000', {}), stokMiktari('2,5', '4.000', {})]).toEqual(['2.000', '2000', '2.5']);
  });
  it('parça olmayan malzeme birimiyle yazılır, kutunun adı birimi söyler; birAdet varsa adettir', () => {
    expect([adetMetni('30.000', { birim: 'kg' }), kutuAdi('Sayılan', { birim: 'kg' }), kutuAdi('Sayılan', {}), kutuAdi('Sayılan', { birAdet: 0.5, birim: 'kg' })])
      .toEqual(['30 kg', 'Sayılan miktar (kg)', 'Sayılan adet', 'Sayılan adet']);
  });
  it('satır adede çevrilir; tam olmayan artık gizlenmez', () => {
    expect([adetMetni('1.500', { birAdet: 0.5 }), adetMetni('1000.000', { birAdet: 0.5 }), adetGirdisi('1000.000', { birAdet: 0.5 }), adetMetni('1.200', { birAdet: 0.5 })]).toEqual(['3 adet', '2.000 adet', '2000', '2,4 adet']);
  });
  it('stoğun üç ondalığa yuvarlanması tam parçayı bozmaz', () => {
    expect([adetMetni('6.000', { birAdet: 1 / 3 }), adetMetni('0.334', { birAdet: 1 / 3 }), adetMetni('0.666', { birAdet: 1 / 3 }), adetMetni('0.013', { birAdet: 0.0123 })]).toEqual(['18 adet', '1 adet', '2 adet', '1 adet']);
  });
  it('5430: çubuğun payıyla yazılan parça yuvarlanmış miktardan tam sayılır; son parça 0,017 ya da 0,018 durabilir', () => {
    expect([1.75, 0.438, 0.437, 0.018, 0.017, 0.035].map((m) => parcaSayisi(m, 0.0175))).toEqual([100, 25, 25, 1, 1, 2]);
    expect([0.99, 0.004, 0.003].map((m) => parcaSayisi(String(m), 0.0033))).toEqual([300, 1, 1]);
  });
  it('5430: işin girdisi ara adım parçasıysa ve kart adetse parçayla, çubuğun kendisi ve kg olan malzeme kendi biriminde yazılır', () => {
    const m = { birim: 'Adet', birAdet: '0.0175', tasinan: true };
    expect([girdiOlcusu(m), girdiOlcusu({ ...m, tasinan: false }), girdiOlcusu({ ...m, birAdet: '1' }), girdiOlcusu({ ...m, birim: 'kg' }), girdiOlcusu({ ...m, birim: null })])
      .toEqual([{ birAdet: 0.0175 }, { birim: 'Adet' }, { birim: 'Adet' }, { birim: 'kg' }, { birim: undefined }]);
    expect(adetMetni('0.438', girdiOlcusu(m))).toBe('25 adet');
  });
  it('yazılan adet stok miktarına döner: tamamı aynen, azı yukarı yuvarlanır ama satırı aşmaz, fazlası fazla gider', () => {
    expect(stokMiktari('3', '1.500', { birAdet: 0.5 })).toBe('1.500');
    expect(stokMiktari('2', '0.666', { birAdet: 1 / 3 }), 'hesapla 0,667 çıkardı').toBe('0.666');
    expect(stokMiktari('2', '1.500', { birAdet: 0.5 })).toBe('1.000');
    expect(stokMiktari('1', '1.000', { birAdet: 1 / 3 })).toBe('0.334');
    expect(stokMiktari('3', '1.000', { birAdet: 1 / 3 }), 'üç parça satırın tamamıdır').toBe('1.000');
    expect(stokMiktari('2,999', '1.499', { birAdet: 0.5 })).toBe('1.499');
    expect(stokMiktari('4', '1.500', { birAdet: 0.5 })).toBe('2.000');
    expect(stokMiktari('3', '0.900', { birAdet: 0.3 }), 'kayan nokta bir binde eklemez').toBe('0.900');
    expect(stokMiktari('7', '3.000', { birAdet: 0.3 })).toBe('2.100');
    expect(stokMiktari('0', '1.500', { birAdet: 0.5 })).toBe('0');
    expect(stokMiktari('2', '7.600', { birAdet: 2.5 }), 'tam parça tutmayan satırın artığı gitmez').toBe('5.000');
    expect(stokMiktari('2', '0.037', { birAdet: 0.0175 }), 'tam parçadan 2 binde sapan satırda eski hesap kalır').toBe('0.035');
  });
  it('azar azar gönderilen satırda kalan hep tam parça okunur, son parçaya da miktar kalır', () => {
    for (const [birAdet, adet, grup] of [[0.0175, 5700, 300], [0.0175, 100, 1], [0.0033, 300, 1], [1 / 57, 57, 1], [0.4, 10, 3]] as const) {
      let duran = (Math.ceil(adet * birAdet * 1000 - 0.001) / 1000).toFixed(3);
      for (let kalan = adet; kalan > 0; kalan -= Math.min(grup, kalan)) {
        expect(adetGirdisi(duran, { birAdet }), `${String(birAdet)} payında kalan`).toBe(String(kalan));
        const giden = stokMiktari(String(Math.min(grup, kalan)), duran, { birAdet });
        expect(Number(giden)).toBeGreaterThan(0);
        duran = (Number(duran) - Number(giden)).toFixed(3);
      }
      expect(duran).toBe('0.000');
    }
  });
});
