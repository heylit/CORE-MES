import type { Bulgu } from './kural.ts';
import type { OrnekCevaplar, OrnekSatir, OrnekVeri } from './ornek-veri.ts';

// yanan: tam liste. Bir yanlış hareket birden çok kurala dokunabilir (ör. başka emrin parçası istasyonda eksi de bırakır);
// o zaman hepsi yazılır. Boş liste, kurala uyan ama uymuyor sanılabilecek durumdur: yanlış alarm sınavı.
// cevap: sunucunun örnek cevabını değiştirir; yazılı olduğu durumda sunucuyu okuyan kurallar da koşar.
export interface SinavDurumu { ad: string; boz: (v: OrnekVeri) => void; cevap?: (c: OrnekCevaplar) => void; yanan: Record<string, Bulgu[]> }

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
const ncr = (no: string, durum: string, degisti: string): OrnekSatir => ({ koleksiyon: 'ncr', kimlik: no, govde: { no, durum, lot: 'L2' }, degisti });
// MK-2 önce 5 sayılmıştı; düzeltme eskisini ters kayıtla geri alır ve 6'yı MK-3'e yazar.
function duzelt(v: OrnekVeri, an: string): void {
  yaz(v, 'stok_mal_kabul_satiri', 2, { sayilan_miktar: 5, hareket_id: 101 });
  yaz(v, 'satin_alma_teslim', 2, { miktar: 5 });
  ekle(v, 'stok_mal_kabul', { id: 3, no: 'MK-3', tur: 'satin_alma', duzeltilen_id: 2, zaman: '2026-01-09T08:00:00Z' });
  ekle(v, 'stok_mal_kabul_satiri', { id: 3, mal_kabul_id: 3, sira: 1, malzeme_id: 3, sayilan_miktar: 6, hareket_id: 23, siparis_satir_id: 2 });
  ekle(v, 'satin_alma_teslim', { id: 3, siparis_satiri_id: 2, mal_kabul_satiri_id: 2, miktar: -5, zaman: '2026-01-05T08:00:00Z' }, { id: 4, siparis_satiri_id: 2, mal_kabul_satiri_id: 3, miktar: 6, zaman: an });
  ekle(v, 'stok_hareketi', { id: 101, tur: 'giris', giris_kaynagi: 'mal_kabul', malzeme_id: 3, hedef_konum_id: 7, hedef_kalite_durumu: S, miktar: 5, onayli_eksi: false },
    { id: 102, tur: 'geri_alma', malzeme_id: 3, kaynak_konum_id: 7, kaynak_kalite_durumu: S, miktar: 5, onayli_eksi: false, geri_alinan_id: 101 });
}
function cevapYaz(c: OrnekCevaplar, yol: string, alan: string, sira: number, yeni: Record<string, unknown>): void {
  const s = c[yol]?.[alan]?.[sira];
  if (s === undefined) throw new Error(`örnek cevapta ${yol} ${alan} ${String(sira)} yok`);
  Object.assign(s, yeni);
}
const b = (yer: string, beklenen: string, gelen: string): Bulgu => ({ yer, beklenen, gelen });

export const DURUMLAR: readonly SinavDurumu[] = [
  { ad: 'sağlam veri: bütün kurallar yeşil', boz: () => undefined, cevap: () => undefined, yanan: {} },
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
    ad: 'K9: faturaya KDV dahil tutar yazıldı, KDV iki kez bindi (T17)',
    boz(v) { yaz(v, 'finans_belge', 1, { tutar: 1152.36, toplam: 1382.83 }); },
    yanan: { K9: [b('belge FTR-1', 'sevk x fiyat 960.30', 'KDV hariç 1152.36')] },
  },
  {
    ad: 'K9: toplam KDV\'siz yazıldı (T17)',
    boz(v) { yaz(v, 'finans_belge', 1, { toplam: 960.3 }); },
    yanan: { K9: [b('belge FTR-1', 'toplam 1152.36', '960.30')] },
  },
  {
    ad: 'K9: tahsilat faturayı aştı; fatura yine açık duruyor (T17)',
    boz(v) {
      yaz(v, 'finans_odeme', 1, { tutar: 1200 });
      yaz(v, 'finans_odeme_dagilimi', 1, { belge_tutari: 1200, odeme_tutari: 1200 });
    },
    yanan: { K9: [b('belge FTR-1', 'en çok 1152.36', 'kapanan 1200.00'), b('belge FTR-1', 'kapandi', 'acik, kapanan 1200.00 / 1152.36')] },
  },
  {
    ad: 'K9: 500 liralık ödeme 600 lira dağıtıldı',
    boz(v) { yaz(v, 'finans_odeme_dagilimi', 1, { belge_tutari: 600, odeme_tutari: 600 }); },
    yanan: { K9: [b('ödeme #1', 'en çok 500.00', 'dağıtılan 600.00')] },
  },
  {
    ad: 'K9: dövizli fatura kendi parasıyla; tevkifat 5/10, KDV\'nin yarısı düşer; iptal edilen tahsilat sayılmaz (T17)',
    boz(v) {
      ekle(v, 'siparisler_siparis', { id: 2, no: 'SIP-2', para_birimi: 'EUR' });
      ekle(v, 'siparisler_siparis_satiri', { id: 3, siparis_id: 2, sira: 1, malzeme_no: 3, miktar: 3, birim_fiyat: 33.335 });
      ekle(v, 'sevkiyat_bekleyen', { id: 3, kaynak: 'siparis', yon: 'gidis', malzeme_no: 3, adet: 3, depo_zamani: '2026-01-06T08:00:00Z', satis_siparis_satiri_id: 3 });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'giris', giris_kaynagi: 'uretim', malzeme_id: 3, hedef_konum_id: 7, hedef_kalite_durumu: S, miktar: 3, onayli_eksi: false },
        { id: 102, tur: 'cikis', cikis_nedeni: 'sevk', malzeme_id: 3, kaynak_konum_id: 7, kaynak_kalite_durumu: S, miktar: 3, onayli_eksi: false });
      ekle(v, 'finans_belge', { id: 4, belge_no: 'FTR-2', yon: 'gelir', tur: 'fatura', durum: 'acik', siparis_id: 2, sevk_kalemi_id: 3, para_birimi: 'EUR', kur: 50, tutar: 100.01, kdv_orani: 20, tevkifat_pay: 5, tevkifat_payda: 10, toplam: 110.01 });
      ekle(v, 'finans_odeme_dagilimi', { id: 3, odeme_id: 1, belge_id: 4, belge_tutari: 110.01, odeme_tutari: 5500, iptal_zamani: '2026-01-07T08:00:00Z' });
    },
    yanan: {},
  },
  {
    ad: 'K10: karar bekleyen parça sevk edildi (T18)',
    boz(v) {
      yaz(v, 'stok_hareketi', 13, { hedef_kalite_durumu: 'karar_bekliyor' });
      yaz(v, 'stok_hareketi', 12, { hedef_kalite_durumu: 'karar_bekliyor' });
      yaz(v, 'stok_hareketi', 13, { kaynak_kalite_durumu: 'karar_bekliyor' });
      yaz(v, 'stok_hareketi', 14, { kaynak_kalite_durumu: 'karar_bekliyor' });
    },
    yanan: { K10: [b('hareket 14, BNZ-URUN, lot L2, 9', 'sevke uygun', 'karar bekleyen parça çıktı')] },
  },
  {
    ad: 'K10: red parça sevk edildi, kayıtta not yok (T18)',
    boz(v) {
      yaz(v, 'stok_hareketi', 23, { hedef_kalite_durumu: 'red' });
      yaz(v, 'stok_hareketi', 24, { kaynak_kalite_durumu: 'red', aciklama: 'Ürün sevki · iş 1 · teslim edildi' });
    },
    yanan: { K10: [b('hareket 24, BNZ-STOK, 6', 'sevke uygun', 'red parça notsuz çıktı')] },
  },
  {
    ad: 'K10: red parça notuyla sevk edildi; sevkten sonra açılan ve kapanmış uygunsuzluk ihlal değildir (T18)',
    boz(v) {
      yaz(v, 'stok_hareketi', 23, { hedef_kalite_durumu: 'red' });
      yaz(v, 'stok_hareketi', 24, { kaynak_kalite_durumu: 'red', aciklama: 'Ürün sevki · iş 1 · teslim edildi · red parça' });
      yaz(v, 'stok_hareketi', 14, { zaman: '2026-01-06T08:00:00Z' });
      v['kalite_merkezi_belge'] = [ncr('NCR-1', 'Açık', '2026-01-07T08:00:00Z'), ncr('NCR-2', 'Kapalı', '2026-01-05T08:00:00Z')];
    },
    yanan: {},
  },
  {
    ad: 'K10: açık uygunsuzluğu olan lot sevk edildi (T18)',
    boz(v) {
      yaz(v, 'stok_hareketi', 14, { zaman: '2026-01-06T08:00:00Z' });
      v['kalite_merkezi_belge'] = [ncr('NCR-1', 'Açık', '2026-01-05T08:00:00Z')];
    },
    yanan: { K10: [b('hareket 14, BNZ-URUN, lot L2, 9', 'sevke uygun', 'açık uygunsuzluk NCR-1')] },
  },
  {
    ad: 'K11: ürün lotsuz sevk edildi',
    boz(v) { for (const id of [12, 13, 14]) yaz(v, 'stok_hareketi', id, { parti_id: null }); },
    yanan: { K11: [b('emir BNZ-1', 'ürünün lotu yazılı', '9 adet lotsuz')] },
  },
  {
    ad: 'K11: hammadde lotsuz harcandı',
    boz(v) {
      yaz(v, 'stok_hareketi', 4, { parti_id: null });
      yaz(v, 'stok_hareketi', 5, { parti_id: null, hedef_parti_id: 1 });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, kaynak_kalite_durumu: S, miktar: 25, onayli_eksi: false },
        { id: 102, tur: 'giris', giris_kaynagi: 'mal_kabul', malzeme_id: 1, hedef_konum_id: 2, hedef_kalite_durumu: S, miktar: 25, onayli_eksi: false });
    },
    yanan: { K11: [b('emir BNZ-1', 'hammaddenin lotu yazılı', 'BNZ-HAM lotsuz harcandı')] },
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
  {
    ad: 'K18: mal kabul 5 yerine 6 olarak düzeltildi, gün aynı kaldı (T21)',
    boz(v) { duzelt(v, '2026-01-05T08:00:00Z'); },
    yanan: {},
  },
  {
    ad: 'K18: düzeltme teslimi bugüne yazdı, plan bugünden kuruldu (4853, T21)',
    boz(v) {
      duzelt(v, '2026-01-09T08:00:00Z');
      yaz(v, 'finans_siparis_odemesi', 1, { vade: '2026-02-08' });
    },
    yanan: { K18: [b('mal kabul MK-3, sipariş satırı 2', 'teslim günü 2026-01-05', '2026-01-09'), b('sipariş SAS-1', 'vade 2026-02-04, 2026-02-08', '2026-02-08')] },
  },
  {
    ad: 'K18: miktar düzeldi, planın tutarı eski kaldı (T21)',
    boz(v) { yaz(v, 'finans_siparis_odemesi', 1, { tutar: 1470 }); },
    yanan: { K18: [b('sipariş SAS-1', 'tutar 1476.00', '1470.00')] },
  },
  {
    ad: 'K18: mal iki günde geldi, iki vade; geliş günü değişirse vade de değişir (4859 a, T21)',
    boz(v) {
      yaz(v, 'satin_alma_teslim', 2, { zaman: '2026-01-09T08:00:00Z' });
      yaz(v, 'finans_siparis_odemesi', 1, { tutar: 1440 });
      ekle(v, 'finans_siparis_odemesi', { id: 2, satin_alma_talep_id: '00000000-0000-4000-8000-000000000001', satin_alma_teklif_id: '00000000-0000-4000-8000-000000000002', siparis_no: 'SAS-1', sira: 2, tur: 'vade', vade: '2026-02-08', tutar: 36, kaynak: 'otomatik' });
    },
    yanan: {},
  },
  {
    ad: 'K19: canlı planda bir makinede iki açık iş üst üste (T22)',
    boz(v) { ekle(v, 'plan_yerlesimi', { id: 3, is_emri_id: 42, makine_id: 1, baslangic: '2026-01-06T11:00:00Z', bitis: '2026-01-06T13:00:00Z' }); },
    yanan: { K19: [b('makine BNZ-MAK-1', 'canlı planda aynı anda tek iş', 'BNZ-2 OP 20 ve BNZ-2 OP 30')] },
  },
  {
    ad: 'K19: bir makinede iki iş aynı anda çalıştı (T22)',
    boz(v) { yaz(v, 'uretim_emirleri_makine_kullanimi', 3, { makine_id: 1 }); },
    yanan: { K19: [b('makine BNZ-MAK-1', 'aynı anda tek kullanım', 'BNZ-2 ve BNZ-1')] },
  },
  {
    ad: 'K12: sunucu 32,5 kg yerine 35 kg söylüyor (T19)',
    boz: () => undefined,
    cevap(c) { cevapYaz(c, '/api/stok/malzemeler', 'satirlar', 0, { toplam: '35.000' }); },
    yanan: { K12: [b('stok BNZ-HAM', 'kayıtta 32.5', 'sunucuda 35.000')] },
  },
  {
    ad: 'K12: fatura kalanı KDV\'siz tutardan düşüldü; iade faturası listede yok',
    boz: () => undefined,
    cevap(c) {
      cevapYaz(c, '/api/finans/belgeler', 'satirlar', 0, { kalan: '460.30' });
      c['/api/finans/belgeler']?.['satirlar']?.splice(2, 1);
    },
    yanan: { K12: [b('belge FTR-1 kalan', 'kayıtta 652.36', 'sunucuda 460.30'), b('belge IAD-1 kapanan', 'kayıtta 0.00', 'sunucuda yok'), b('belge IAD-1 kalan', 'kayıtta 12.06', 'sunucuda yok')] },
  },
  {
    ad: 'K12: sevk edilen adet yerine paket sayısı yazıldı (4726)',
    boz: () => undefined,
    cevap(c) { cevapYaz(c, '/api/akis/siparis-asamalari', 'asamalar', 0, { kalemler: [{ satirId: 1, sevkEdilen: 3 }, { satirId: 2, sevkEdilen: null }] }); },
    yanan: { K12: [b('sipariş SIP-1 satır 1 sevk edilen', 'kayıtta 9', 'sunucuda 3')] },
  },
  {
    ad: 'K17: kararın yazdığı sayım makineye ve istasyona ikinci kez yazıldı (4830, 4831)',
    boz: () => undefined,
    cevap(c) {
      cevapYaz(c, '/api/oee', 'makineler', 1, { hurda: 2 });
      cevapYaz(c, '/api/oee/rapor', 'istasyonlar', 1, { saglam: 13 });
    },
    yanan: { K17: [b('OEE BNZ-MAK-2', 'hurda 1', '2'), b('rapor IST-FREZE', 'sağlam 11', '13')] },
  },
  {
    ad: 'K17: ayrılan parça kalitece reddedildi; OEE reddi ayrı, rapor hurdanın içinde söyler (T19)',
    boz(v) {
      yaz(v, 'uretim_emirleri_hatali_kaydi', 1, { karar: 'red' });
      sil(v, 'stok_hareketi', 8);
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, statu_id: 1, kalite_durumu: S, miktar: 2.5 });
    },
    cevap(c) {
      cevapYaz(c, '/api/oee', 'makineler', 1, { hurda: 0, red: 1 });
      cevapYaz(c, '/api/stok/malzemeler', 'satirlar', 0, { toplam: '35.000' });
    },
    yanan: {},
  },
  {
    ad: 'K17: vardiya dışındaki 5 parça hiçbir yerde yok; makine listeden düştü',
    boz: () => undefined,
    cevap(c) {
      cevapYaz(c, '/api/oee', 'makineler', 0, { vardiyaDisi: { saglam: 0, hurda: 0, red: 0 } });
      c['/api/oee']?.['makineler']?.splice(1, 1);
    },
    yanan: { K17: [b('OEE BNZ-MAK-1', 'sağlam 20', '15'), b('OEE BNZ-MAK-2', 'listede', 'yok')] },
  },
];
