import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IsEmriSartnamesi } from '#paylasilan/sozlesme/rota.ts';
import { AZAMI_ATIF, AZAMI_BELGE, AZAMI_PARAMETRE } from '#paylasilan/sozlesme/rota.ts';
import { kalemSartnamesi } from './kalem-sartnamesi-kurallar.ts';

type Parametre = IsEmriSartnamesi['surum']['parametreler'][number];
const alan = (anahtar: string, tur: Parametre['tur'], birim: string | null = null, ek: Partial<Parametre> = {}): Parametre =>
  ({ sira: 1, anahtar, ad: `ORN ${anahtar}`, tur, birim, secenekler: null, varsayilan: null, ipucu: null, zorunlu: false, adimdaDegisir: true, ...ek });
const atif = (numara: string, rol: 'yontem' | 'olcum', not: string | null = null) => ({ sira: 1, standart: { id: 1, numara, kisaAciklama: 'ORN açıklama' }, rol, not });
const sartname = (surum: Partial<IsEmriSartnamesi['surum']>, degerler: IsEmriSartnamesi['degerler'] = {}): IsEmriSartnamesi => ({
  sira: 1, sartname: { id: 1, kod: 'KPL-ORN', ad: 'ORN kaplama' }, degerler, sabitleyen: { id: 9, ad: 'ORN sabitleyen' }, sabitlenme: '2026-12-01T08:00:00.000Z',
  surum: { id: 1, surumNo: 2, durum: 'yururlukte', istenenBelgeler: [], terminalNotu: null, degisiklikNotu: null, acan: null, acilma: '2026-12-01T08:00:00.000Z',
    yayinlayan: null, yayin: null, parametreler: [], atiflar: [], ...surum },
});

describe('fason kaleminin şartname metni (5314)', () => {
  test('ad, sabitlenen değerler türüne göre, standartlar rolü ve koşuluyla, istenen belgeler; değeri olmayan alan yazılmaz', () => {
    const s = sartname({
      parametreler: [alan('tip', 'secim'), alan('kalinlik', 'aralik', 'µm'), alan('sicaklik', 'aralik', '°C'), alan('sure', 'sayi', 'saat'), alan('renkler', 'coklu'),
        alan('test', 'evet'), alan('bos', 'sayi', 'mm', { varsayilan: 7 }), alan('bosluk', 'metin')],
      atiflar: [atif('ORN-STD-1', 'yontem', 'Parça bağlantı elemanıysa'), atif('ORN-STD-2', 'olcum')], istenenBelgeler: ['Uygunluk belgesi', 'Ölçüm raporu'],
    }, { tip: 'Tip II', kalinlik: [10, 15.5], sicaklik: [-5, 20], sure: 0, renkler: ['Siyah', 'Gri'], test: false, bos: null, bosluk: ' \n ' });
    assert.deepEqual(kalemSartnamesi(s), {
      ad: 'KPL-ORN ORN kaplama, sürüm 2',
      ayrinti: [
        'ORN tip: Tip II · ORN kalinlik: 10–15,5 µm · ORN sicaklik: -5 – 20 °C · ORN sure: 0 saat · ORN renkler: Siyah, Gri · ORN test: Hayır',
        'Standart: ORN-STD-1 (yöntem: Parça bağlantı elemanıysa), ORN-STD-2 (ölçüm)',
        'İstenen belge: Uygunluk belgesi, Ölçüm raporu',
      ],
    });
  });

  test('iç bilgi basılmaz: terminal notu, değişiklik notu, sabitleyen; ayrıntısız şartnamede yalnız ad', () => {
    const s = sartname({ terminalNotu: 'ORN-GIZLI terminal', degisiklikNotu: 'ORN-GIZLI değişiklik', atiflar: [atif('ORN-STD-1', 'yontem', ' ')], yayinlayan: { id: 8, ad: 'ORN-GIZLI kişi' } });
    assert.deepEqual(kalemSartnamesi(s).ayrinti, ['Standart: ORN-STD-1 (yöntem)']);
    assert.doesNotMatch(JSON.stringify(kalemSartnamesi(s)), /GIZLI|sabitleyen/);
    assert.deepEqual(kalemSartnamesi(sartname({})), { ad: 'KPL-ORN ORN kaplama, sürüm 2', ayrinti: [] });
  });

  test('en uzun şartname parçalara bölünür, hiçbir alan, standart ya da belge düşmez', () => {
    const no = (on: string, n: number, uzunluk: number) => Array.from({ length: n }, (_, i) => `ORN${on}${String(i).padStart(2, '0')}`.padEnd(uzunluk, 'x'));
    const [alanlar, standartlar, belgeler] = [no('A', AZAMI_PARAMETRE, 200), no('S', AZAMI_ATIF, 60), no('B', AZAMI_BELGE, 120)];
    const { ayrinti } = kalemSartnamesi(sartname({
      parametreler: alanlar.map((_, i) => alan(`a${String(i)}`, 'metin')), atiflar: standartlar.map((x) => atif(x, 'yontem', 'n'.repeat(120))), istenenBelgeler: belgeler,
    }, Object.fromEntries(alanlar.map((x, i) => [`a${String(i)}`, x]))));
    assert.ok(ayrinti.every((x) => x.length <= 900), String(Math.max(...ayrinti.map((x) => x.length))));
    const metin = ayrinti.join('\n');
    for (const x of [...alanlar, ...standartlar, ...belgeler]) assert.equal(metin.split(x).length, 2, x);
    assert.deepEqual([metin.split('Standart: ').length, metin.split('İstenen belge: ').length], [2, 2]);
  });
});
