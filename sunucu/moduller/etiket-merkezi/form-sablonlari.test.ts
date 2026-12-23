import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { FORM_SABLONLARI } from './form-sablonlari.ts';
import { noktaya, kodModulu, acilisSatiriDegerleri, hataliParcaDegerleri, malzemeDegerleri, malzemeEtiketiDegerleri, sevkKoliDegerleri, teslimDegerleri, yerlesim, type AlanDegerleri, type MalzemeEtiketiGirdisi } from './kurallar.ts';
import { PPLB_YAZI, pplbYaziSecimi, zpl } from './yazici-dili.ts';

// 4871: form etiketleri gerçek değer fonksiyonlarıyla, kısa ve uzun kayıtla sınanır. Bir hücreye sığmayan bilgi etikette sessizce
// kesilir; sahada fark edilmez. Bu yüzden ölçülen şey, kayıttaki her alanın kâğıtta tam yazdığıdır.
const an = new Date('2026-12-23T08:05:00Z');
const UZUN_KOD = 'ORN-FL-0001-2345-REV-C';
const UZUN_AD = 'Örnek hidrolik silindir gövdesi ön flanş braketi sol taraf';
const UZUN_KISI = 'Örnek Uzunisimli Operatörünsoyadı';

const lot = (uzun: boolean, ek: Partial<MalzemeEtiketiGirdisi> = {}): MalzemeEtiketiGirdisi => ({
  lotNo: 'LT-000123', malzemeId: 1001, malzemeKod: uzun ? 'ORN-HM-42CRMO4-050' : 'ORN-HM-01', malzemeAd: uzun ? 'Örnek ıslah çeliği yuvarlak dolu çubuk Ø50 torna çekilmiş' : 'Örnek çubuk Ø50',
  malzemeTuru: 'hammadde', birim: 'kg', tedarikciPartiNo: 'P-01', dokumNo: 'D-01', sertifikaNo: 'S-01', giris: '2026-12-21T07:00:00Z', girisMiktar: '12500', belgeNo: 'MK-000045',
  konumKod: 'ORN-A01-02', miktar: uzun ? '12500' : '120', kaliteDurumu: 'karar_bekliyor', malKabulSatirId: 5, konumTur: 'raf_gozu',
  ozellik: { olcu: 'Ø50×3000 mm', kalite: '42CrMo4', durum: 'Islah (+QT)', islem: null }, tedarikci: uzun ? 'Örnek Çelik Sanayi ve Ticaret Anonim Şirketi' : 'Örnek Çelik A.Ş.',
  gkkyeGirdi: true, gkk: null, siparisNo: 'ORN-SA-000123', ...ek,
});
const hatali = (uzun: boolean, karar: HataliKaydiOzeti['karar']) => hataliParcaDegerleri({
  id: 7, uretimEmri: { id: 4512, emirNo: 'UE-004512', parcaNo: uzun ? UZUN_KOD : 'ORN-FL-01', parcaAd: uzun ? UZUN_AD : 'Örnek flanş' }, hedefEmir: karar === 'rework' ? { id: 4513, emirNo: 'UE-004513' } : { id: 4512, emirNo: 'UE-004512' },
  isEmri: { opNo: uzun ? 120 : 20, ad: uzun ? 'Örnek 5 eksen hassas frezeleme' : 'Örnek frezeleme' }, lot: { karantina: 'UL-2600001-H', dogan: null }, adet: uzun ? 1250 : 2,
  hurdaNedeni: { ad: uzun ? 'Örnek ölçü dışı, yüzey pürüzlülüğü yüksek' : 'Örnek ölçü dışı' }, kisi: { ad: uzun ? UZUN_KISI : 'Örnek Operatör' }, zaman: '2026-12-23T07:42:00Z',
  karar, kararKisi: karar === null ? null : { ad: 'Örnek Kaliteci' }, kararZamani: karar === null ? null : '2026-12-23T08:00:00Z', ncrKimlik: karar === null ? null : 9, kararNotu: null,
} as unknown as HataliKaydiOzeti, an, true);
const teslim = (uzun: boolean, ek: Partial<Parameters<typeof teslimDegerleri>[0]> = {}) => teslimDegerleri({
  id: 124, no: 'TS-000124', malzemeKod: uzun ? UZUN_KOD : 'ORN-FL-01', malzemeAd: uzun ? UZUN_AD : 'Örnek flanş', miktar: uzun ? '12500' : '40', birim: uzun ? 'kg' : 'adet', statuAd: uzun ? 'OP 110 sonrası' : 'OP 20 sonrası',
  kaynak: { ad: uzun ? 'Örnek 5 Eksen İşleme Merkezi 2' : 'Örnek Freze 1', opNo: uzun ? 110 : 20 }, hedef: { ad: uzun ? 'Örnek Koordinat Ölçüm Odası 1' : 'Örnek Kontrol', opNo: uzun ? 120 : 30 },
  uretimEmriId: 4512, emirNo: 'UE-004512', lotNo: 'UL-2600001', uretimLotu: true, gonderenAd: uzun ? UZUN_KISI : 'Örnek Operatör', gonderim: '2026-12-23T08:05:00Z', ...ek,
}, an);
const koli = (uzun: boolean) => sevkKoliDegerleri(
  { firmaAdi: uzun ? 'Örnek Müşteri Makina Sanayi ve Dış Ticaret Limited Şirketi' : 'Örnek Müşteri', tarih: '2026-12-24', belgeNo: uzun ? 'ORN-IRS-2026-000145' : 'ORN-1', adet: '200', aciklama: null, uretimEmriId: 4512 },
  'UE-004512', { kod: uzun ? UZUN_KOD : 'ORN-FL-01', ad: uzun ? UZUN_AD : 'Örnek flanş' }, uzun ? 12 : 1, uzun ? 48 : 4, uzun ? 1250 : 50, an);
const gkk = (karar: 'kabul' | 'red') => ({ gkkNo: 'GKK-000031', gkkZaman: '2026-12-22T09:00:00Z', kabulMiktar: karar === 'red' ? '0' : '12500', hataliMiktar: karar === 'red' ? '12500' : '0', karar, ncrNo: karar === 'red' ? 'NCR-000009' : null, not: null });

const DURUMLAR: [string, string, AlanDegerleri][] = [false, true].flatMap((u): [string, string, AlanDegerleri][] => [
  ['malzeme-etiketi-100x100', 'mal kabul', malzemeEtiketiDegerleri(lot(u), an)],
  ['malzeme-etiketi-100x100', 'kabul edildi', malzemeEtiketiDegerleri(lot(u, { kaliteDurumu: 'serbest', gkk: gkk('kabul') }), an)],
  ['malzeme-durum-100x100', 'red', malzemeEtiketiDegerleri(lot(u, { kaliteDurumu: 'red', gkk: gkk('red') }), an)],
  ['malzeme-etiketi-100x100', 'açılış sayımı', acilisSatiriDegerleri({ ...lot(u), paletNo: 128, bekliyor: false }, an)],
  ['malzeme-etiketi-100x100', 'açılış sayımı, kart onayı', acilisSatiriDegerleri({ ...lot(u), paletNo: 128, bekliyor: true }, an)],
  ['hatali-parca-100x100', 'karar bekliyor', hatali(u, null)], ['hatali-parca-100x100', 'rework', hatali(u, 'rework')], ['hatali-parca-100x100', 'şartlı kabul', hatali(u, 'sartli_kabul')],
  ['sevk-koli-100x100', 'koli', koli(u)], ['malzeme-100x100', 'kart', malzemeDegerleri({ id: 1001, kod: u ? 'ORN-HM-42CRMO4-050' : 'ORN-0001', ad: u ? UZUN_AD : 'Örnek mil' }, an)],
  ['teslim-100x100', 'malzeme kartı', teslim(u)], ['teslim-100x100', 'fason', teslim(u, { hedef: { ad: 'Örnek Kaplama Fason', opNo: 30, fason: true } })],
  ['teslim-100x100', 'depodan', teslim(u, { lotNo: null, uretimLotu: false, kaynak: { ad: 'Örnek depo', opNo: null, depo: true }, statuAd: null })],
]);
const sablon = (anahtar: string) => FORM_SABLONLARI.find((s) => s.anahtar === anahtar)!;
const yazilar = (anahtar: string, v: AlanDegerleri) => yerlesim(sablon(anahtar), v, false).flatMap((o) => (o.tur === 'metin' ? [o.satirlar.join('').replace(/\s/g, '')] : []));

describe('4871: form etiketleri', () => {
  test('kısa ve uzun kayıtta etiketteki her alan tam yazar, hiçbir bilgi kesilmez', () => {
    for (const [anahtar, durum, v] of DURUMLAR) {
      const basilan = yazilar(anahtar, v);
      for (const o of sablon(anahtar).ogeler) {
        if (o.tur !== 'metin' || o.alan.startsWith('=')) continue;
        const deger = v[o.alan];
        if (deger === null || deger === undefined || deger === '') continue;
        assert.ok(basilan.includes(deger.replace(/\s/g, '')), `${anahtar} (${durum}): ${o.alan} "${deger}" kesildi`);
      }
    }
  });

  test('siyah kutu tek soruyu cevaplar: sonraki yer, karar ya da koli sırası beyaz yazıyla ve etiketin en büyük yazısıyla', () => {
    for (const [anahtar, alan] of [['teslim-100x100', 'sonrakiOp'], ['malzeme-etiketi-100x100', 'sonrakiOp'], ['malzeme-durum-100x100', 'sonrakiOp'], ['sevk-koli-100x100', 'koliSira'], ['hatali-parca-100x100', 'durum']] as const) {
      const o = sablon(anahtar).ogeler.find((x) => x.tur === 'metin' && x.alan === alan);
      assert.ok(o?.tur === 'metin' && o.ters === true && o.yaziMm >= 8.6, `${anahtar} ${alan}`);
    }
  });

  test('açılış sayımında köşe SAYIM ve palet numarasıdır; kart onayı bekleyen satır depoya değil onaya gider', () => {
    const v = acilisSatiriDegerleri({ ...lot(false), paletNo: 128, bekliyor: true }, an);
    const y = yazilar('malzeme-etiketi-100x100', v);
    for (const m of ['SAYIM', 'Palet128', 'ONAY', 'Kartonayı', 'KARTONAYIBEKLİYOR']) assert.ok(y.includes(m), m);
    assert.ok(!y.includes('DEPO'));
    // Belge no ÇIKTIĞI'nda değil palet yazdığı için giriş satırında kalır.
    assert.ok(y.some((m) => m.includes('MK-000045')));
  });

  test('hatalı parçada başlık parçanın emridir, kol emri ayrı satırdır; karar verilince NCR ve karar veren yazar', () => {
    const v = hatali(false, 'rework');
    assert.deepEqual([v['parcaEmri'], v['kolEmri'], v['kararKisa'], v['durum']], ['UE-004512', 'Kol emri UE-004513', 'NCR 9 · Karar: Örnek Kaliteci', 'REWORK']);
    const bekleyen = hatali(false, null);
    assert.deepEqual([bekleyen['kolEmri'], bekleyen['kararKisa'], bekleyen['durum']], [null, null, 'KARAR BEKLİYOR']);
  });

  test('basım izi yalnız değeri varsa yazar; kod hücresinde numaranın altında kalır', () => {
    const s = sablon('teslim-100x100');
    assert.ok(!yerlesim(s, teslim(false), false).some((o) => o.tur === 'metin' && o.y > 45 && o.y < 48));
    const o = yerlesim(s, { ...teslim(false), basimIzi: '2. basım 23.12 14:20' }, false);
    const iz = o.find((x) => x.tur === 'metin' && x.satirlar.join('') === '2. basım 23.12 14:20');
    const no = o.find((x) => x.tur === 'metin' && x.satirlar.join('') === 'TS:124');
    assert.ok(iz?.tur === 'metin' && no?.tur === 'metin' && no.y + no.yaziMm <= iz.y + 1e-9);
  });

  // Yazıcının yerleşik harfi ölçülen genişlikten farklı adımla basar; kâğıtta taşan yazı ön izlemede görünmez.
  test('iki yazıcı çözünürlüğünde, sade harfle ve boş alanla da hiçbir yazı hücresinden, hiçbir çizgi etiketten taşmaz; kod modülü en az 0,5 mm', () => {
    const bosalt = (v: AlanDegerleri): AlanDegerleri => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'qr' || k === 'kimlik' ? x : null]));
    const durumlar = [...DURUMLAR, ...DURUMLAR.map(([a, d, v]): [string, string, AlanDegerleri] => [a, `${d}, boş`, bosalt(v)])];
    for (const [anahtar, durum, v] of durumlar) for (const sade of [false, true]) for (const dpi of [203, 300]) {
      const nerede = `${anahtar} (${durum}) ${String(dpi)} dpi`;
      const ogeler = yerlesim(sablon(anahtar), { ...v, basimIzi: '12. basım 23.12 14:20' }, sade);
      for (const o of ogeler) {
        if (o.tur === 'kod') assert.ok(kodModulu(o) >= 0.5 - 1e-9, `${nerede}: kod`);
        if (o.tur !== 'metin') continue;
        const secim = pplbYaziSecimi(noktaya(o.yaziMm, dpi), dpi);
        const adim = PPLB_YAZI[dpi]!.find((f) => f.no === secim.no)!.g * secim.carpan;
        // Ortalanan küçük yazının hücresinde iki yanda en az 1 mm pay vardır.
        for (const m of o.satirlar) assert.ok((m.length * adim * 25.4) / dpi <= o.genislik + 1, `${nerede}: "${m}" yazıcı harfiyle taşar`);
      }
      const kenar = noktaya(100, dpi);
      for (const k of zpl({ genislik: 100, yukseklik: 100, ogeler, dpi, adet: 1 }).matchAll(/\^FO(\d+),(\d+)\^GB(\d+),(\d+)/g)) {
        assert.ok(Number(k[1]) + Number(k[3]) <= kenar && Number(k[2]) + Number(k[4]) <= kenar, `${nerede}: ${k[0]} etiketin dışında`);
      }
    }
  });
});
