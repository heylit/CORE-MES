import type { Bulgu } from './kural.ts';
import type { OrnekSatir, OrnekVeri } from './ornek-veri.ts';

// yanan: tam liste. Bir yanlış hareket birden çok kurala dokunabilir (ör. başka emrin parçası istasyonda eksi de bırakır);
// o zaman hepsi yazılır. Boş liste, kurala uyan ama uymuyor sanılabilecek durumdur: yanlış alarm sınavı.
export interface SinavDurumu { ad: string; boz: (v: OrnekVeri) => void; yanan: Record<string, Bulgu[]> }

const satirlari = (v: OrnekVeri, tablo: string): OrnekSatir[] => {
  const t = v[tablo];
  if (t === undefined) throw new Error(`örnek veride ${tablo} yok`);
  return t;
};
function yaz(v: OrnekVeri, tablo: string, id: number, yeni: OrnekSatir): void {
  const s = satirlari(v, tablo).find((x) => x['id'] === id);
  if (s === undefined) throw new Error(`${tablo} ${String(id)} yok`);
  Object.assign(s, yeni);
}
const ekle = (v: OrnekVeri, tablo: string, ...yeni: OrnekSatir[]): void => { satirlari(v, tablo).push(...yeni); };
function sil(v: OrnekVeri, tablo: string, id: number): void {
  const t = satirlari(v, tablo);
  const i = t.findIndex((x) => x['id'] === id);
  if (i < 0) throw new Error(`${tablo} ${String(id)} yok`);
  t.splice(i, 1);
}
const S = 'serbest';
const b = (yer: string, beklenen: string, gelen: string): Bulgu => ({ yer, beklenen, gelen });

export const DURUMLAR: readonly SinavDurumu[] = [
  { ad: 'sağlam veri: bütün kurallar yeşil', boz: () => undefined, yanan: {} },
  {
    ad: 'K1: frezede bir lotta +10, ötekinde -10; malzeme toplamı sıfır (T9)',
    boz(v) {
      ekle(v, 'stok_parti', { id: 3, malzeme_id: 1, lot_no: 'L3' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'sayim_fazla', malzeme_id: 1, parti_id: 3, hedef_konum_id: 4, miktar: 10, onayli_eksi: false },
        { id: 102, tur: 'sayim_eksik', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 4, miktar: 10, onayli_eksi: false });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 3, kalite_durumu: S, miktar: 10 }, { id: 12, malzeme_id: 1, konum_id: 4, parti_id: 1, kalite_durumu: S, miktar: -10 });
    },
    yanan: { K1: [b('BNZ-HAM, FREZE, lot L1, serbest', '0 ya da fazlası', '-10.000')] },
  },
  {
    ad: 'K1: kişinin onayladığı emirsiz eksi çıkış ihlal değildir',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 4, miktar: 10, onayli_eksi: true });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, kalite_durumu: S, miktar: -10 });
    },
    yanan: {},
  },
  {
    ad: 'K2: bakiye hareketlerden 2 kg fazla',
    boz(v) { yaz(v, 'stok_bakiye', 1, { miktar: 12 }); },
    yanan: { K2: [b('BNZ-HAM, RAF, lot L1, serbest', 'hareketlerin toplamı 10.000', 'bakiye 12.000')] },
  },
  {
    ad: 'K3: OP 30 kendine gelen 9 parçadan 10 sağlam sayıyor',
    boz(v) { yaz(v, 'uretim_sayimi', 7, { adet: 10 }); },
    yanan: { K3: [b('emir BNZ-1, OP 30', 'en çok giren 9', '10 (sağlam 10 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)')] },
  },
  {
    ad: 'K3, K5: hurda stoktan düşmedi, parça biten işin istasyonunda duruyor',
    boz(v) {
      sil(v, 'stok_hareketi', 8);
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, statu_id: 1, kalite_durumu: S, miktar: 2.5 });
    },
    yanan: {
      K3: [b('emir BNZ-1, OP 20', 'kalan 0 (giren 10, işlenen sağlam 9 + hurda 1 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K5: [b('emir BNZ-1, BNZ-HAM, FREZE, lot L1, statü 1', '0', '2.5')],
    },
  },
  {
    ad: 'K4: rework ikinci kez hammadde harcıyor, 2 x 2,5 kg (T14)',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, kaynak_kalite_durumu: S, miktar: 5, onayli_eksi: false, uretim_emri_id: 3, is_emri_id: 33 });
      yaz(v, 'stok_bakiye', 1, { miktar: 5 });
    },
    yanan: { K4: [b('emir BNZ-1, OP 10, BNZ-HAM', '25 (10 adet x 2.5)', '30')] },
  },
  {
    ad: 'K4: emre elle verilen fazla malzeme ihlal değildir (K-1 a)',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, kaynak_kalite_durumu: S, miktar: 5, onayli_eksi: false, uretim_emri_id: 1 });
      yaz(v, 'stok_bakiye', 1, { miktar: 5 });
    },
    yanan: {},
  },
  {
    ad: 'K4: bir boydan 4 parça, 4 adet x 0,625 = 2,5 kg; çevrimdeki parça sayısı miktarı ikinci kez bölmez (T14)',
    boz(v) {
      ekle(v, 'recete_rota_statu', { id: 5, operasyon_id: 301 });
      ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 4, durum: 'basladi' });
      ekle(v, 'uretim_emirleri_is_emri', { id: 51, uretim_emri_id: 5, sira: 1, op_no: 10, operasyon_id: 301, tur: 'rota', durum: 'tamam', fason_firmasiz: false, kontrol_disi: false, cevrimde_parca: 4 },
        { id: 52, uretim_emri_id: 5, sira: 2, op_no: 20, operasyon_id: 302, tur: 'rota', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false, cevrimde_parca: 1 });
      ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 3, is_emri_id: 51, malzeme_no: 1, miktar: 0.625 });
      ekle(v, 'uretim_sayimi', { id: 21, emir_id: 5, is_emri_id: 51, tur: 'saglam', adet: 4, duzeltme: false, kaynak: 'terminal' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 3, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 5 },
        { id: 102, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 3, hedef_konum_id: 3, hedef_statu_id: 5, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 5 });
      yaz(v, 'stok_bakiye', 1, { miktar: 7.5 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 3, parti_id: 1, statu_id: 5, kalite_durumu: S, miktar: 2.5 });
    },
    yanan: {},
  },
  {
    ad: 'K4: hammadde alan operasyonda 1 parça reworkte bekliyor; 4 adet x 2,5 = 10 kg harcandı (T14)',
    boz(v) {
      ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 5, durum: 'basladi' }, { id: 6, emir_no: 'BNZ-3/1', malzeme_no: 2, adet: 1, durum: 'basladi', ust_emir_id: 5 });
      ekle(v, 'uretim_emirleri_is_emri', { id: 51, uretim_emri_id: 5, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'tamam', fason_firmasiz: false, kontrol_disi: false },
        { id: 52, uretim_emri_id: 5, sira: 2, op_no: 20, operasyon_id: 202, tur: 'rota', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false },
        { id: 61, uretim_emri_id: 6, sira: 1, op_no: 6, tur: 'rework', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false },
        { id: 62, uretim_emri_id: 6, sira: 2, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false });
      ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 3, is_emri_id: 51, malzeme_no: 1, miktar: 2.5 });
      ekle(v, 'uretim_sayimi', { id: 21, emir_id: 5, is_emri_id: 51, tur: 'saglam', adet: 4, duzeltme: false, kaynak: 'terminal' });
      ekle(v, 'uretim_emirleri_hatali_kaydi', { id: 3, uretim_emri_id: 5, is_emri_id: 51, hedef_emir_id: 6, rework_is_emri_id: 61, adet: 1, karar: 'rework' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 3, miktar: 10, onayli_eksi: false, uretim_emri_id: 5 },
        { id: 102, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 3, hedef_konum_id: 3, hedef_statu_id: 3, miktar: 10, onayli_eksi: false, uretim_emri_id: 5 });
      sil(v, 'stok_bakiye', 1);
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 3, parti_id: 1, statu_id: 3, kalite_durumu: S, miktar: 10 });
    },
    yanan: {},
  },
  {
    ad: 'K4: hurda yerine bir parça daha işlendi, 11 x 2,5 = 27,5 kg harcanır (T14)',
    boz(v) {
      ekle(v, 'uretim_sayimi', { id: 21, emir_id: 4, is_emri_id: 41, tur: 'saglam', adet: 1, duzeltme: false, kaynak: 'terminal' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 3, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 4 },
        { id: 102, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 3, hedef_konum_id: 3, hedef_statu_id: 3, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 4 });
      yaz(v, 'stok_bakiye', 1, { miktar: 7.5 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 3, parti_id: 1, statu_id: 3, kalite_durumu: S, miktar: 2.5 });
    },
    yanan: {},
  },
  {
    ad: 'K3, K4: hurda yerine işlenen parçanın hammaddesi stoktan düşmedi (T14)',
    boz(v) { ekle(v, 'uretim_sayimi', { id: 21, emir_id: 4, is_emri_id: 41, tur: 'saglam', adet: 1, duzeltme: false, kaynak: 'terminal' }); },
    yanan: {
      K3: [b('emir BNZ-2, OP 20', 'kalan 2 (giren 11, işlenen sağlam 8 + hurda 1 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K4: [b('emir BNZ-2, OP 10, BNZ-HAM', '27.5 (11 adet x 2.5)', '25')],
    },
  },
  {
    ad: 'K3, K4: eski sistemden girilen geçmiş sayım stoğa yazılmaz, emir kapsam dışıdır (T14)',
    boz(v) {
      ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 5, durum: 'basladi' });
      ekle(v, 'uretim_emirleri_is_emri', { id: 51, uretim_emri_id: 5, sira: 1, op_no: 10, operasyon_id: 101, tur: 'rota', durum: 'tamam', fason_firmasiz: false, kontrol_disi: false },
        { id: 52, uretim_emri_id: 5, sira: 2, op_no: 20, operasyon_id: 102, tur: 'rota', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false });
      ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 3, is_emri_id: 51, malzeme_no: 1, miktar: 2.5 });
      ekle(v, 'uretim_sayimi', { id: 21, emir_id: 5, is_emri_id: 51, tur: 'saglam', adet: 5, duzeltme: false, kaynak: 'gecmis' });
    },
    yanan: {},
  },
  {
    ad: 'K5: biten emrin 8 parçası istasyonda serbest duruyor',
    boz(v) {
      yaz(v, 'uretim_emri', 4, { durum: 'bitti' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 5, kaynak_statu_id: 4, hedef_statu_id: 4, miktar: 20, onayli_eksi: false, uretim_emri_id: 4 });
      yaz(v, 'stok_bakiye', 2, { konum_id: 5 });
    },
    yanan: { K5: [b('emir BNZ-2, BNZ-HAM, TASLAMA, lot L1, statü 4', '0', '20')] },
  },
  {
    ad: 'K1, K5, K6: teslim alınmadan sayıldı, frezede +2,5, taşlamada -2,5 kg (4756)',
    boz(v) {
      yaz(v, 'stok_hareketi', 10, { miktar: 20 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, statu_id: 2, kalite_durumu: S, miktar: 2.5 }, { id: 12, malzeme_id: 1, konum_id: 5, parti_id: 1, statu_id: 2, kalite_durumu: S, miktar: -2.5 });
    },
    yanan: {
      K1: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, serbest', '0 ya da fazlası', '-2.500')],
      K5: [b('emir BNZ-1, BNZ-HAM, FREZE, lot L1, statü 2', '0', '2.5'), b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '-2.5')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-1', 'en çok 20.000 (kendi parçası) + 0 (emirsiz)', '22.500')],
    },
  },
  {
    ad: 'K5, K6, K7: fasona başka emrin parçası gönderildi (4758)',
    boz(v) { yaz(v, 'stok_hareketi', 17, { uretim_emri_id: 1 }); },
    yanan: {
      K5: [b('emir BNZ-1, BNZ-HAM, TORNA, lot L1, statü 3', '0', '-25')],
      K6: [b('BNZ-HAM, FIRMA, lot L1, statü 3, emir BNZ-2', 'en çok 0 (kendi parçası) + 0 (emirsiz)', '22.500'), b('BNZ-HAM, TORNA, lot L1, statü 3, emir BNZ-1', 'en çok 0 (kendi parçası) + 0 (emirsiz)', '25.000')],
      K7: [b('emir BNZ-2, OP 20', 'firmada 1 adet (gönderilen 10, dönen 8, hurda 1)', '-9 adet')],
    },
  },
  {
    ad: 'K7: firmada hurda olan parça kayda yazılmadı, 10 = 8 + 0 + 2 ama firmada 1 var (T15)',
    boz(v) { yaz(v, 'uretim_emirleri_fason_hareketi', 2, { hurda_adet: 0 }); },
    yanan: { K7: [b('emir BNZ-2, OP 20', 'firmada 2 adet (gönderilen 10, dönen 8, hurda 0)', '1 adet')] },
  },
  {
    ad: 'K8: 5 adetlik siparişe onaysız 6 adet sevk (T16)',
    boz(v) { sil(v, 'sevkiyat_fazla_onayi', 1); },
    yanan: { K8: [b('sipariş SIP-1 satır 2', 'en çok 5', '6, fazla onayı yok')] },
  },
  {
    ad: 'K8: sevk kaleminde 9, depodan çıkan 8',
    boz(v) {
      yaz(v, 'stok_hareketi', 14, { miktar: 8 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 2, konum_id: 7, parti_id: 2, kalite_durumu: S, miktar: 1 });
    },
    yanan: { K8: [b('emir BNZ-1, BNZ-URUN', 'sevk kaleminde 9', 'depodan çıkan 8')] },
  },
  {
    ad: 'K8: iptal edilen işin kalemi sevk sayılmaz (T16)',
    boz(v) {
      ekle(v, 'sevkiyat_isi', { id: 2, durum: 'planlandi', iptal_edildi: '2026-01-05T08:00:00Z' });
      ekle(v, 'sevkiyat_bekleyen', { id: 3, kaynak: 'urun', yon: 'gidis', uretim_emri_id: 1, malzeme_no: 2, adet: 9, is_id: 2, depo_zamani: '2026-01-05T08:00:00Z' });
    },
    yanan: {},
  },
  {
    ad: 'K8: 8 adetlik siparişin 6 adedi sevk edildi, müşteriden 2 iade geldi; eksik sevk ve iade ihlal değildir (T16)',
    boz(v) {
      sil(v, 'sevkiyat_fazla_onayi', 1);
      yaz(v, 'siparisler_siparis_satiri', 2, { miktar: 8 });
      ekle(v, 'sevkiyat_bekleyen', { id: 3, kaynak: 'elle', yon: 'gelis', elle_turu: 'iade', malzeme_no: 3, adet: 2, is_id: 1, depo_zamani: '2026-01-06T08:00:00Z' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'giris', giris_kaynagi: 'mal_kabul', malzeme_id: 3, hedef_konum_id: 7, hedef_kalite_durumu: S, miktar: 2, onayli_eksi: false });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 3, konum_id: 7, kalite_durumu: S, miktar: 2 });
    },
    yanan: {},
  },
  {
    ad: 'K13: satış satırı 3 paket x 3 = 9 yerine 10 adet',
    boz(v) { yaz(v, 'siparisler_siparis_satiri', 1, { miktar: 10 }); },
    yanan: { K13: [b('sipariş SIP-1 satır 1', '9 (3 x 3)', '10')] },
  },
  {
    ad: 'K13: boyla alınan hammaddenin kg karşılığı yazılmadı (4828)',
    boz(v) { yaz(v, 'satin_alma_teslim', 1, { stok_miktar: null }); },
    yanan: { K13: [b('mal kabul MK-1 satır 1, BNZ-HAM', '60 kg (24 boy x 2.5)', '24 boy, stok karşılığı yazılmamış')] },
  },
  {
    ad: 'K14: bütün adımları tamam emir açık',
    boz(v) { yaz(v, 'uretim_emirleri_is_emri', 42, { durum: 'tamam' }); yaz(v, 'uretim_emirleri_is_emri', 43, { durum: 'tamam' }); },
    yanan: { K14: [b('emir BNZ-2', 'bitti (bütün adımları tamam)', 'basladi')] },
  },
  {
    ad: 'K14: kararı verilmiş hatalı parça, biten emrin isteği ve yolda kalan teslimi açık',
    boz(v) {
      yaz(v, 'uretim_emirleri_is_emri', 21, { durum: 'bekliyor' });
      yaz(v, 'stok_malzeme_istegi', 1, { durum: 'acik' });
      yaz(v, 'stok_teslim', 2, { durum: 'yolda' });
    },
    yanan: {
      K14: [b('emir BNZ-1, hatalı kaydı 1', 'kalite adımı kapalı (karar hurda)', 'bekliyor'), b('malzeme isteği MI-1, emir BNZ-1', 'kapalı (emir bitti)', 'acik'),
        b('teslim TS-2, emir BNZ-1', 'kapalı (emir bitti)', 'yolda')],
    },
  },
  {
    ad: 'K14: firmada kalan parça hurda, 10 = 8 + 2; dönüş satırı yine de bekliyor (4731, T15)',
    boz(v) {
      yaz(v, 'uretim_emirleri_fason_hareketi', 2, { hurda_adet: 2 });
      yaz(v, 'uretim_sayimi', 10, { adet: 2 });
      yaz(v, 'stok_hareketi', 20, { miktar: 5 });
      sil(v, 'stok_bakiye', 3);
      ekle(v, 'sevkiyat_bekleyen', { id: 3, kaynak: 'fason-donus', yon: 'gelis', is_emri_id: 42, uretim_emri_id: 4, adet: 1 });
    },
    yanan: { K14: [b('fason dönüşü bekleyen, emir BNZ-2 OP 20', 'kapalı (gönderilen 10 = dönen 8 + hurda 2)', 'bekliyor')] },
  },
  {
    ad: 'K14: iptal edilen emrin sevk satırı bekliyor',
    boz(v) {
      ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 5, durum: 'iptal' });
      ekle(v, 'sevkiyat_bekleyen', { id: 3, kaynak: 'urun', yon: 'gidis', uretim_emri_id: 5, malzeme_no: 2, adet: 5 });
    },
    yanan: { K14: [b('sevk bekleyen, emir BNZ-3, 5 adet', 'kapalı (emir iptal)', 'bekliyor')] },
  },
  {
    ad: 'K15: karar bekleyen lot rafa taşınırken kararsız serbest oldu',
    boz(v) { yaz(v, 'stok_hareketi', 2, { hedef_kalite_durumu: S }); sil(v, 'stok_hareketi', 3); ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 1, hedef_konum_id: 2, kaynak_statu_id: 4, hedef_statu_id: 4, kaynak_kalite_durumu: 'red', hedef_kalite_durumu: 'red', miktar: 1, onayli_eksi: false }, { id: 102, tur: 'geri_alma', geri_alinan_id: 101, malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 1, kaynak_statu_id: 4, hedef_statu_id: 4, kaynak_kalite_durumu: 'red', hedef_kalite_durumu: 'red', miktar: 1, onayli_eksi: false }); },
    yanan: { K15: [b('BNZ-HAM, KABUL, lot L1 -> RAF, 60', 'karar_bekliyor', 'serbest')] },
  },
  {
    ad: 'K16: 5 kg taşındı, geri alma 4 kg yazdı (T20)',
    boz(v) {
      yaz(v, 'stok_hareketi', 22, { miktar: 4 });
      yaz(v, 'stok_bakiye', 1, { miktar: 9 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 3, parti_id: 1, kalite_durumu: S, miktar: 1 });
    },
    yanan: { K16: [b('hareket 22 (geri alınan 21)', 'hareketin tersi', 'miktar 5 yerine 4')] },
  },
  {
    ad: 'K16: geri alınan parça başka lota ve karar bekleyene döndü; hareket ikinci kez geri alındı (T20)',
    boz(v) {
      yaz(v, 'stok_hareketi', 22, { hedef_kalite_durumu: 'karar_bekliyor' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'geri_alma', geri_alinan_id: 21, malzeme_id: 1, parti_id: 1, hedef_parti_id: 2, kaynak_konum_id: 3, hedef_konum_id: 2, miktar: 5, onayli_eksi: false });
      yaz(v, 'stok_bakiye', 1, { miktar: 5 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 2, parti_id: 1, kalite_durumu: 'karar_bekliyor', miktar: 5 }, { id: 12, malzeme_id: 1, konum_id: 2, parti_id: 2, kalite_durumu: S, miktar: 5 },
        { id: 13, malzeme_id: 1, konum_id: 3, parti_id: 1, kalite_durumu: S, miktar: -5 });
    },
    yanan: {
      K1: [b('BNZ-HAM, TORNA, lot L1, serbest', '0 ya da fazlası', '-5.000')],
      K16: [b('hareket 22 (geri alınan 21)', 'hareketin tersi', 'kalite ters değil'), b('hareket 101 (geri alınan 21)', 'hareketin tersi', 'lot ters değil, ikinci kez geri alınmış')],
    },
  },
];
