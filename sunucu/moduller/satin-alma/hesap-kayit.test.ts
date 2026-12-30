import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  aylikFaiz, degisiklikReddi, dortGozSonucu, fazlaTeslim, finanstanEklenenKurlar, gecikmeGunu, gecisVarMi, gkkKalitesi, gorunenDurum, hizliBaslik,
  ondalikTopla, siparisReddi, talepEdenDurumu, talepEdenGovdeDurumu, teklifKuru, teslimDurumu, varsayilanOdemePlani,
} from './kurallar.ts';

// Bugünkü davranışı sabitler (kayıt: hesaplar.md H5-H6); beklenen değerler kural metninden değil, bugünkü çıktıdan alınmıştır.

const ONAYSIZ = 'Sipariş için kararın onaylanmış olması gerekir.';

test('SA-HESAP H5: talep durum geçişleri', () => {
  assert.equal(gecisVarMi('taslak', 'siparis_verildi'), false);
  assert.equal(gecisVarMi('onayda', 'siparis_verildi'), true);
  assert.equal(gecisVarMi('teslim_alindi', 'iptal'), false);
  // 2413 a: iptalden dönüş genel kayıtla değil, İptali geri al komutuyladır.
  assert.equal(gecisVarMi('iptal', 'taslak'), false);
});

test('SA-HESAP H5: sipariş yalnız son kaydı onay olan kararla verilir', () => {
  assert.equal(siparisReddi('onayda', 'siparis_verildi', true, []), ONAYSIZ);
  assert.equal(siparisReddi('onayda', 'siparis_verildi', true, [{ sonuc: 'onay' }]), null);
  assert.equal(siparisReddi('onayda', 'siparis_verildi', true, [{ sonuc: 'onay' }, { sonuc: 'ret' }]), ONAYSIZ);
});

test('SA-HESAP H5: dört göz sonucu [kendi kararı, başkası, ayar kapalı, karar veren yok]', () => {
  assert.deepEqual(
    [dortGozSonucu(5, 5, true, [], 'onay'), dortGozSonucu(5, 6, true, [], 'onay'), dortGozSonucu(5, 5, false, [], 'onay'), dortGozSonucu(5, null, true, [], 'onay')],
    ['red', 'normal', 'dortGozsuz', 'normal'],
  );
});

test('SA-HESAP H5: görünen durum, bütün siparişler tamamsa teslim_alindi türetilir', () => {
  const tamam = { teslimDurumu: 'tamam', kapanis: null } as const;
  assert.equal(gorunenDurum('siparis_verildi', [tamam, tamam]), 'teslim_alindi');
  assert.equal(gorunenDurum('siparis_verildi', [tamam, { teslimDurumu: 'kismi', kapanis: null }]), 'siparis_verildi');
  assert.equal(gorunenDurum('siparis_verildi', []), 'siparis_verildi');
});

test('SA-HESAP H5: talep edenin düzenleyebildiği durumlar', () => {
  // DEĞİŞECEK: talep durumu sunucu ile istemcide farklı gösteriliyor (RAPOR "Talep durumu iki yerde farklı").
  assert.deepEqual((['taslak', 'teklif_isteniyor', 'degerlendirme'] as const).map((d) => talepEdenDurumu(d)), [true, true, false]);
});

test('SAT-82 (2883): talep eden gövdeyi yalnız taslaktan değiştirir; teklif istendikten sonra değiştiremez', () => {
  assert.deepEqual([
    talepEdenGovdeDurumu('taslak', 'taslak'), talepEdenGovdeDurumu('taslak', 'teklif_isteniyor'),
    talepEdenGovdeDurumu('teklif_isteniyor', 'teklif_isteniyor'), talepEdenGovdeDurumu('teklif_isteniyor', 'taslak'),
    talepEdenGovdeDurumu('taslak', 'degerlendirme'), talepEdenGovdeDurumu('degerlendirme', 'degerlendirme'),
  ], [true, true, false, false, false, false]);
});

test('SA-HESAP H5: değişiklik yetkisi [onay işlemsiz, kendi taslağı, başkasının taslağı]', () => {
  assert.deepEqual([
    degisiklikReddi({ onay: true, govde: false, satinAlma: false }, ['satin-alma.yaz'], false),
    degisiklikReddi({ onay: false, govde: true, satinAlma: false }, ['satin-alma.talep-ac'], true),
    degisiklikReddi({ onay: false, govde: true, satinAlma: false }, ['satin-alma.talep-ac'], false),
  ], ['Bu değişiklik için yetkiniz yok.', null, 'Bu değişiklik için yetkiniz yok.']);
});

test('SA-HESAP H6: teslim durumu', () => {
  assert.equal(teslimDurumu([]), 'bekleniyor');
  assert.equal(teslimDurumu([{ miktar: '10', teslimAlinan: null }]), 'bekleniyor');
  assert.equal(teslimDurumu([{ miktar: '10', teslimAlinan: '4' }]), 'kismi');
  assert.equal(teslimDurumu([{ miktar: '10', teslimAlinan: '10' }, { miktar: '5', teslimAlinan: '6' }]), 'tamam');
});

test('SA-HESAP H6: fazla teslim metni; fazla yoksa null', () => {
  assert.equal(fazlaTeslim('10', '12.5'), '2.5');
  assert.equal(fazlaTeslim('10', '9'), null);
  assert.equal(fazlaTeslim('10', null), null);
});

test('SA-HESAP H6: GKK kalitesi [boş, hepsi uygun, hepsi ret, karışık]', () => {
  assert.deepEqual([gkkKalitesi([]), gkkKalitesi(['uygun', 'uygun']), gkkKalitesi(['ret']), gkkKalitesi(['uygun', 'ret'])], [null, 'sorunsuz', 'red_iade', 'kismi_sorun']);
});

test('SA-HESAP H6: varsayılan ödeme planı, avans 30 vade 60 teslimden sayılır', () => {
  assert.deepEqual(
    varsayilanOdemePlani({ toplam: '100', avans: '30', kalan: '70', vadeGun: 60, siparisTarihi: '2026-10-15', beklenenTeslim: '2026-11-01' }, '2026-10-15', null),
    [
      { tur: 'avans', vade: '2026-10-15', yontem: 'banka', tutar: '30' },
      { tur: 'vade', vade: '2026-12-31', yontem: 'banka', tutar: '70' },
    ],
  );
});

test('SA-HESAP H6: varsayılan ödeme planı, peşin tek satır bugün', () => {
  assert.deepEqual(
    varsayilanOdemePlani({ toplam: '100', avans: '0', kalan: '100', vadeGun: 0, siparisTarihi: null, beklenenTeslim: null }, '2026-10-15', null),
    [{ tur: 'vade', vade: '2026-10-15', yontem: 'banka', tutar: '100' }],
  );
});

test('2132-2, 2132-7: varsayılan plan KDV dahildir; avans ve toplam ayrı yuvarlanır, satırların toplamı KDV dahil toplamdır', () => {
  // 109 x 1,20 = 130,80; avans 32,70 x 1,20 = 39,24; kalan 91,56.
  assert.deepEqual(
    varsayilanOdemePlani({ toplam: '109', avans: '32.7', kalan: '76.3', vadeGun: 60, siparisTarihi: '2026-10-10', beklenenTeslim: '2026-10-20' }, '2026-10-15', '20').map((x) => x.tutar),
    ['39.24', '91.56'],
  );
  // Yuvarlama: 33,33 x 1,10 = 36,663 -> 36,66; toplam 100 x 1,10 = 110; kalan 73,34. Oran %1 ve %0.
  assert.deepEqual(varsayilanOdemePlani({ toplam: '100', avans: '33.33', kalan: '66.67', vadeGun: 0, siparisTarihi: null, beklenenTeslim: null }, '2026-10-15', '10').map((x) => x.tutar), ['36.66', '73.34']);
  assert.deepEqual(varsayilanOdemePlani({ toplam: '0.5', avans: '0', kalan: '0.5', vadeGun: 0, siparisTarihi: null, beklenenTeslim: null }, '2026-10-15', '1').map((x) => x.tutar), ['0.51']);
  assert.deepEqual(varsayilanOdemePlani({ toplam: '100', avans: '0', kalan: '100', vadeGun: 0, siparisTarihi: null, beklenenTeslim: null }, '2026-10-15', '0').map((x) => x.tutar), ['100']);
});

test('SA-HESAP H6: gecikme günü [termin yok, açık 5 gün geç, termin ileride, dönüş İstanbul gününe göre]', () => {
  assert.deepEqual([
    gecikmeGunu(null, null, '2026-10-15'),
    gecikmeGunu('2026-10-10', null, '2026-10-15'),
    gecikmeGunu('2026-10-20', null, '2026-10-15'),
    gecikmeGunu('2026-10-10', '2026-10-12T21:30:00Z', '2026-10-15'),
  ], [null, 5, 0, 3]);
});

test('SA-HESAP H1: teklif kuru [TRY, eski teklifin kuru, finanstan]', () => {
  assert.deepEqual([
    teklifKuru({ paraBirimi: 'TRY', teklifTarihi: '2026-10-15', kur: null }, undefined),
    teklifKuru({ paraBirimi: 'USD', teklifTarihi: '2026-10-15', kur: null }, { paraBirimi: 'USD', teklifTarihi: '2026-10-15', kur: '34.5' }),
    teklifKuru({ paraBirimi: 'USD', teklifTarihi: '2026-10-15', kur: null }, undefined),
  ], [
    { tur: 'hazir', kur: null },
    { tur: 'hazir', kur: '34.5' },
    { tur: 'finans', paraBirimi: 'USD', tarih: '2026-10-15' },
  ]);
});

test('SA-HESAP H6: finansta kuru olan ve listede olmayan para birimleri eklenir', () => {
  assert.deepEqual(finanstanEklenenKurlar(['TRY'], new Set(['USD', 'EUR', 'CHF'])), [{ paraBirimi: 'USD' }, { paraBirimi: 'EUR' }]);
});

test('937 b: aylık faiz yalnız finanstan, finansta yoksa boş', () => {
  assert.deepEqual([aylikFaiz('1.2500'), aylikFaiz('0.0000'), aylikFaiz(undefined)], ['1.25', '0', null]);
});

test('SA-HESAP H6: hızlı talep başlığı', () => {
  assert.deepEqual([hizliBaslik(['Kalem 1']), hizliBaslik(['Kalem 1', 'Kalem 2', 'Kalem 3'])], ['Kalem 1', 'Kalem 1 ve 2 kalem daha']);
});

test('SA-HESAP H6: ondalık toplam kayan nokta kullanmaz', () => {
  assert.equal(ondalikTopla(['1.25', '2.5', '0.001']), '3.751');
});

test('2417: vade teslimattan sayılınca her mal kabul kendi payıyla ayrı vadeli satır; teslim edilmeyen pay beklenen teslimden', () => {
  const k = { toplam: '1000', avans: '100', kalan: '900', vadeGun: 30, siparisTarihi: '2026-10-01', beklenenTeslim: '2026-10-20', vadeBaslangici: 'teslim' as const };
  assert.deepEqual(varsayilanOdemePlani({ ...k, partiler: [{ gun: '2026-10-05', oran: '0.4' }] }, '2026-10-01', null), [
    { tur: 'avans', vade: '2026-10-01', yontem: 'banka', tutar: '100' },
    { tur: 'vade', vade: '2026-11-04', yontem: 'banka', tutar: '360' },
    { tur: 'vade', vade: '2026-11-19', yontem: 'banka', tutar: '540' },
  ]);
  // Tamamı iki partide geldi: beklenen teslim satırı kalmaz; kuruş farkı son satıra düşer.
  assert.deepEqual(varsayilanOdemePlani({ ...k, kalan: '100', avans: '0', partiler: [{ gun: '2026-10-05', oran: '0.333333' }, { gun: '2026-10-09', oran: '0.666667' }] }, '2026-10-01', null).map((x) => [x.vade, x.tutar]),
    [['2026-11-04', '33.33'], ['2026-11-08', '66.67']]);
  // Fazla teslim kalanı büyütmez; geri alınan teslim son partiden düşer ve beklenen teslime döner.
  assert.deepEqual(varsayilanOdemePlani({ ...k, partiler: [{ gun: '2026-10-05', oran: '1.2' }] }, '2026-10-01', null).filter((x) => x.tur === 'vade').map((x) => [x.vade, x.tutar]), [['2026-11-04', '900']]);
  assert.deepEqual(varsayilanOdemePlani({ ...k, partiler: [{ gun: '2026-10-05', oran: '0.5' }, { gun: '2026-10-06', oran: '-0.2' }] }, '2026-10-01', null).filter((x) => x.tur === 'vade').map((x) => [x.vade, x.tutar]),
    [['2026-11-04', '270'], ['2026-11-19', '630']]);
});

test('2417: vade siparişten sayılınca tek satır, sipariş tarihi + vade; mal kabul vadeyi kaydırmaz', () => {
  const plan = varsayilanOdemePlani({ toplam: '1000', avans: '0', kalan: '1000', vadeGun: 30, siparisTarihi: '2026-10-01', beklenenTeslim: '2026-10-20', vadeBaslangici: 'siparis', partiler: [{ gun: '2026-10-05', oran: '0.4' }] }, '2026-10-01', null);
  assert.deepEqual(plan, [{ tur: 'vade', vade: '2026-10-31', yontem: 'banka', tutar: '1000' }]);
});

test('2417 Maliyet D1: tam teslimde oran yuvarlaması beklenen teslime hayali satır yazmaz; kalan pay son partiye eklenir', () => {
  const k = { toplam: '1000000', avans: '0', kalan: '1000000', vadeGun: 30, siparisTarihi: '2026-10-01', beklenenTeslim: '2026-10-20', vadeBaslangici: 'teslim' as const,
    partiler: [{ gun: '2026-10-05', oran: '0.333333' }, { gun: '2026-10-06', oran: '0.333333' }, { gun: '2026-10-07', oran: '0.333333' }] };
  const plan = (tamTeslim: boolean) => varsayilanOdemePlani({ ...k, tamTeslim }, '2026-10-01', null).map((x) => [x.vade, x.tutar]);
  assert.deepEqual(plan(true), [['2026-11-04', '333333'], ['2026-11-05', '333333'], ['2026-11-06', '333334']]);
  // Teslimi sürüyorsa kalan beklenen teslime düşer (eski davranış).
  assert.deepEqual(plan(false).at(-1), ['2026-11-19', '1']);
  assert.equal(plan(true).reduce((t, [, x]) => t + Number(x), 0), 1000000);
});
