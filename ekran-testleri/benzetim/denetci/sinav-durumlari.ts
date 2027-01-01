import type { Bulgu } from './kural.ts';
import { KOPMA_YOK, kopmaMetni, type KopmaSayilari } from './lot-kopmalari.ts';
import type { OrnekCevaplar, OrnekSatir, OrnekVeri } from './ornek-veri.ts';

// yanan: tam liste. Bir yanlış hareket birden çok kurala dokunabilir (ör. başka emrin parçası istasyonda eksi de bırakır);
// o zaman hepsi yazılır. Boş liste, kurala uyan ama uymuyor sanılabilecek durumdur: yanlış alarm sınavı.
// not: kuralın ihlal saymadan söylemesi gereken satır.
// cevap: sunucunun örnek cevabını değiştirir; yazılı olduğu durumda sunucuyu okuyan kurallar da koşar.
// denenmeyen: bozulan veride bakacak kayıt bulmaması beklenen kurallar.
export interface SinavDurumu { ad: string; boz: (v: OrnekVeri) => void; cevap?: (c: OrnekCevaplar) => void; yanan: Record<string, Bulgu[]>; not?: Record<string, string>; denenmeyen?: readonly string[] }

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
// Hurda olan parça bunun yerine reddedildi: hareketi yazılmaz, parça frezede serbest durur.
function reddedilenKaldi(v: OrnekVeri): void {
  yaz(v, 'uretim_emirleri_hatali_kaydi', 1, { karar: 'red' });
  sil(v, 'stok_hareketi', 8);
  ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, statu_id: 1, kalite_durumu: S, miktar: 2.5 });
}
// 4 adetlik yeni emre önce elle 2,5 kg verilir, sonra OP 10'da sayılan parçalar için harcananKg yarı mamule döner.
function elleVerilmisEmir(v: OrnekVeri, sayilan: number, harcananKg: number): void {
  ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 4, durum: 'basladi' });
  ekle(v, 'uretim_emirleri_is_emri', { id: 51, uretim_emri_id: 5, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'calisiyor', fason_firmasiz: false, kontrol_disi: false },
    { id: 52, uretim_emri_id: 5, sira: 2, op_no: 20, operasyon_id: 202, tur: 'rota', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false });
  ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 3, is_emri_id: 51, malzeme_no: 1, miktar: 2.5 });
  ekle(v, 'uretim_sayimi', { id: 21, emir_id: 5, is_emri_id: 51, tur: 'saglam', adet: sayilan, duzeltme: false, kaynak: 'terminal' });
  ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, kaynak_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 5 },
    { id: 102, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 2, hedef_statu_id: 3, miktar: harcananKg, onayli_eksi: false, uretim_emri_id: 5 });
  yaz(v, 'stok_bakiye', 1, { miktar: 7.5 - harcananKg });
  if (harcananKg === 7.5) sil(v, 'stok_bakiye', 1);
  ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 2, parti_id: 1, statu_id: 3, kalite_durumu: S, miktar: harcananKg });
}
// BNZ-3'ün rotası: verilen operasyonlar aynı yarı mamul kartını çıkarır.
function kartliRota(v: OrnekVeri, revizyonId: number, ...operasyonlar: number[]): void {
  yaz(v, 'uretim_emri', 5, { kaynak_rota_revizyonu_id: revizyonId });
  for (const [i, operasyonId] of operasyonlar.entries()) {
    ekle(v, 'rota_adimi', { id: i + 1, revizyon_id: revizyonId, operasyon_id: operasyonId });
    ekle(v, 'rota_adim_ciktisi', { adim_id: i + 1, cikti_malzeme_id: 3 });
  }
}
// Biten emrin OP 10'u 9 adet sayıldı; OP 20'de ayrılan hurdanın hammaddesi tornadan, statüsüz çıktı.
function hamdanHurda(v: OrnekVeri): void {
  yaz(v, 'uretim_sayimi', 1, { adet: 9 });
  for (const id of [5, 6]) yaz(v, 'stok_hareketi', id, { miktar: 22.5 });
  yaz(v, 'stok_hareketi', 8, { kaynak_konum_id: 3, kaynak_statu_id: null });
}
// Aynı kol; taşlamadaki parça artıda değil eksidedir.
function kolunEksisi(v: OrnekVeri, eksik: number, durum: string): void { iptalKolunParcasi(v, -eksik, durum); }
// Süren kolun 1 parçası L4 lotuyla, üst işin eksisiyle aynı ya da başka yerde.
function surenKolunArtisi(v: OrnekVeri, konum: number): void {
  kolunEksisi(v, 1, 'planli');
  ekle(v, 'stok_parti', { id: 4, malzeme_id: 1, lot_no: 'L4' });
  ekle(v, 'stok_hareketi', { id: 106, tur: 'giris', giris_kaynagi: 'sayim', malzeme_id: 1, parti_id: 4, hedef_konum_id: konum, hedef_statu_id: 2, hedef_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 5, zaman: '2026-01-07T06:00:00Z' });
  ekle(v, 'stok_bakiye', { id: 13, malzeme_id: 1, konum_id: konum, parti_id: 4, statu_id: 2, kalite_durumu: S, miktar: 2.5 });
}
// Biten emrin 1 adetlik kolu birleşmeden iptal edildi ya da sürüyor; taşlamada duran parça sayısı verilir.
function iptalKolunParcasi(v: OrnekVeri, duran: number, durum = 'iptal'): void {
  ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-1/3', malzeme_no: 2, adet: 1, durum, ust_emir_id: 1 });
  yaz(v, 'stok_hareketi', 11, { miktar: 22.5 - duran * 2.5 });
  ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 5, parti_id: 1, statu_id: 2, kalite_durumu: S, miktar: duran * 2.5 });
}
// Biten emrin OP 10'u 11 sayıldı, OP 20'de 10 parça işlendi; frezede duran parça sayısı verilir (sayılandan fazlası sahipsizdir).
function fazlaSayildi(v: OrnekVeri, duran: number): void {
  yaz(v, 'uretim_sayimi', 1, { adet: 11 });
  for (const id of [4, 5]) yaz(v, 'stok_hareketi', id, { miktar: 27.5 });
  yaz(v, 'stok_hareketi', 6, { miktar: 27.5 });
  if (duran > 1) ekle(v, 'stok_hareketi', { id: 101, tur: 'giris', giris_kaynagi: 'sayim', malzeme_id: 1, parti_id: 1, hedef_konum_id: 4, hedef_statu_id: 1, hedef_kalite_durumu: S, miktar: (duran - 1) * 2.5, onayli_eksi: false, uretim_emri_id: 1 });
  yaz(v, 'stok_bakiye', 1, { miktar: 7.5 });
  ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, statu_id: 1, kalite_durumu: S, miktar: duran * 2.5 });
}
// Biten emrin adıyla taşlamadan firmaya onayla fazla gönderilen parça 2,5 kg'dır; taşlamadaki eksi verilir.
function onaylaFazlaGiden(v: OrnekVeri, giden: number): void {
  ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 5, hedef_konum_id: 6, kaynak_statu_id: 2, hedef_statu_id: 2, miktar: 2.5, onayli_eksi: true, uretim_emri_id: 1,
    aciklama: 'Fason gönderimi · emir BNZ-1 · gidis 9' });
  if (giden > 2.5) ekle(v, 'stok_hareketi', { id: 102, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 5, hedef_konum_id: 6, kaynak_statu_id: 2, hedef_statu_id: 2, miktar: giden - 2.5, onayli_eksi: true,
    uretim_emri_id: 1, aciklama: 'Üretim sayımı · emir BNZ-1 · OP 30' });
  ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 5, parti_id: 1, statu_id: 2, kalite_durumu: S, miktar: -giden }, { id: 12, malzeme_id: 1, konum_id: 6, parti_id: 1, statu_id: 2, kalite_durumu: S, miktar: giden });
}
// Biten emrin 1 parçası (2,5 kg) taşlamada arttı, onu emir 4 oradan aldı. kapanis: BNZ-1'in kapandığı an.
function artigiKullanildi(v: OrnekVeri, kapanis: string): void {
  yaz(v, 'uretim_emri', 1, { bitis: kapanis });
  yaz(v, 'stok_hareketi', 11, { miktar: 20 });
  ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 5, kaynak_statu_id: 2, kaynak_kalite_durumu: S, miktar: 2.5, onayli_eksi: false,
    uretim_emri_id: 4, zaman: '2026-01-07T08:00:00Z' });
}
// Emrin adıyla taşlamaya giren ya da oradan harcanan, OP 20'den çıkmış parça.
const taslamada = (id: number, emir: number, miktar: number, zaman: string): OrnekSatir => ({
  id, malzeme_id: 1, parti_id: 1, miktar: Math.abs(miktar), onayli_eksi: false, uretim_emri_id: emir, zaman,
  ...(miktar > 0 ? { tur: 'giris', giris_kaynagi: 'sayim', hedef_konum_id: 5, hedef_statu_id: 2, hedef_kalite_durumu: S }
    : { tur: 'cikis', cikis_nedeni: 'uretime_sarf', kaynak_konum_id: 5, kaynak_statu_id: 2, kaynak_kalite_durumu: S }),
});
// BNZ-3 için tornaya getirilen 2,5 kg hammadde freze için BNZ-2'ye gönderildi; not, kişinin uyarıyı onayladığını söyler. geri: gönderim geri alındı.
function baskaIseGiden(v: OrnekVeri, not: string | null, geri = false): void {
  ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 1, durum: 'basladi' });
  const hareket = (id: number, tur: string, kaynak: number, hedef: number, emir: number, saat: string): OrnekSatir => ({ id, tur, malzeme_id: 1, parti_id: 1, kaynak_konum_id: kaynak, hedef_konum_id: hedef,
    kaynak_kalite_durumu: S, hedef_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: emir, zaman: `2026-01-07T${saat}:00:00Z` });
  ekle(v, 'stok_hareketi', hareket(101, 'transfer', 2, 3, 5, '08'), hareket(102, 'transfer', 3, 4, 4, '09'), ...(geri ? [{ ...hareket(103, 'geri_alma', 4, 3, 4, '10'), geri_alinan_id: 102 }] : []));
  ekle(v, 'stok_teslim', { id: 9, no: 'TS-9', malzeme_id: 1, miktar: 2.5, alinan: 2.5, uretim_emri_id: 4, durum: 'teslim', kaynak_konum_id: 3, parti_id: 1, kalite_durumu: S, hareket_id: 102, aciklama: not });
  yaz(v, 'stok_bakiye', 1, { miktar: 7.5 });
  ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: geri ? 3 : 4, parti_id: 1, statu_id: null, kalite_durumu: S, miktar: 2.5 });
}
function ikinciGonderim(v: OrnekVeri, gonderim: string): void {
  yaz(v, 'stok_teslim', 4, { gonderim: '2026-01-07T08:00:00Z' });
  ekle(v, 'stok_teslim', { id: 5, no: 'TS-5', malzeme_id: 4, miktar: 2, istek_id: 4, kaynak_konum_id: 2, kalite_durumu: S, durum: 'yolda', gonderim });
}
// Tornadaki hammaddesi BNZ-2'ye giden BNZ-3'ün rotası: parça başına 2,5 kg.
function hammaddeIsteyen(v: OrnekVeri, adet = 1): void {
  yaz(v, 'uretim_emri', 5, { adet });
  ekle(v, 'uretim_emirleri_is_emri', { id: 51, uretim_emri_id: 5, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'calisiyor', fason_firmasiz: false, kontrol_disi: false });
  ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 3, is_emri_id: 51, malzeme_no: 1, miktar: 2.5 });
}
// Gönderilen 2,5 kg freze yerine tornada BNZ-2'ye harcandı.
function tornadaHarcanan(v: OrnekVeri): void {
  baskaIseGiden(v, 'İstek MI-9');
  yaz(v, 'stok_hareketi', 102, { tur: 'cikis', cikis_nedeni: 'uretime_sarf', hedef_konum_id: null, hedef_kalite_durumu: null });
  sil(v, 'stok_teslim', 9);
  sil(v, 'stok_bakiye', 11);
}
// Aynı istasyonda aynı hammaddenin ikinci lotu; emir null ise kimsenin değildir. konum: lot başka yerde duruyorsa.
function tornadaIkinciLot(v: OrnekVeri, miktar: number, emir: number | null, konum = 3): void {
  ekle(v, 'stok_parti', { id: 3, malzeme_id: 1, lot_no: 'L3' });
  ekle(v, 'stok_hareketi', { id: 105, tur: 'giris', giris_kaynagi: 'sayim', malzeme_id: 1, parti_id: 3, hedef_konum_id: konum, hedef_kalite_durumu: S, miktar, onayli_eksi: false, uretim_emri_id: emir, zaman: '2026-01-07T07:00:00Z' });
  ekle(v, 'stok_bakiye', { id: 12, malzeme_id: 1, konum_id: konum, parti_id: 3, statu_id: null, kalite_durumu: S, miktar });
}
// BNZ-3 bir parçasını kimsenin olmayan L4 lotundan işledi; parça tornada, OP 10'dan çıkmış duruyor.
function ortakLottanIslenen(v: OrnekVeri): void {
  const satir = { malzeme_id: 1, parti_id: 4, miktar: 2.5, onayli_eksi: false, hedef_konum_id: 3, hedef_kalite_durumu: S };
  ekle(v, 'stok_parti', { id: 4, malzeme_id: 1, lot_no: 'L4' });
  ekle(v, 'stok_hareketi', { ...satir, id: 106, tur: 'giris', giris_kaynagi: 'sayim', zaman: '2026-01-07T06:00:00Z' },
    { ...satir, id: 107, tur: 'transfer', kaynak_konum_id: 3, kaynak_kalite_durumu: S, hedef_statu_id: 3, uretim_emri_id: 5, zaman: '2026-01-07T06:30:00Z' });
  ekle(v, 'uretim_sayimi', { id: 101, emir_id: 5, is_emri_id: 51, tur: 'saglam', adet: 1, duzeltme: false, kaynak: 'terminal', istasyon_id: 3, zaman: '2026-01-07T06:30:00Z' });
  ekle(v, 'stok_bakiye', { id: 13, malzeme_id: 1, konum_id: 3, parti_id: 4, statu_id: 3, kalite_durumu: S, miktar: 2.5 });
}
// Lotsuz sarf malzemesinin 6 sı BNZ-2 için raftan yola çıkmıştı; yoldayken 2 si aynı raftan sayıldı.
function yoldaykenSayilan(v: OrnekVeri, emir: number, zaman: string, hareket: OrnekSatir = {}): void {
  yaz(v, 'stok_teslim', 4, { miktar: 6, uretim_emri_id: 4, istek_id: null, gonderim: '2026-01-07T08:00:00Z' });
  yaz(v, 'stok_malzeme_istegi', 4, { durum: 'acik' });
  yaz(v, 'stok_bakiye', 4, { miktar: 4 });
  ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 4, kaynak_konum_id: 2, kaynak_kalite_durumu: S, miktar: 2, onayli_eksi: false, uretim_emri_id: emir, zaman, ...hareket });
}
// 5490: lotsuz yarı mamulde BNZ-2'nin rafa gelmiş 6 parçasının `yolda` kadarı geri yoldadır; `sayan` iş o satırdan `sayilan` parçayı sayar, `onayli` kadarını "eksik" uyarısını geçerek.
function gelmedenSayilan(v: OrnekVeri, p: { sayan: number; sayilan: number; onayli: number; yolda: number; bakiye?: number }): void {
  // Rotası örnekte olmayan yarı mamul: operasyon dengesi (K3) bu parçalara bakmaz.
  ekle(v, 'recete_rota_statu', { id: 5, operasyon_id: 301 });
  ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 10, durum: 'basladi' });
  yaz(v, 'stok_teslim', 4, { malzeme_id: 1, statu_id: 5, miktar: p.yolda, uretim_emri_id: 4, istek_id: null, gonderim: '2026-01-07T08:00:00Z' });
  yaz(v, 'stok_malzeme_istegi', 4, { durum: 'acik' });
  ekle(v, 'stok_hareketi', { id: 101, tur: 'giris', giris_kaynagi: 'sayim', malzeme_id: 1, hedef_konum_id: 2, hedef_statu_id: 5, hedef_kalite_durumu: S, miktar: 6, onayli_eksi: false, uretim_emri_id: 4, zaman: '2026-01-07T07:00:00Z' });
  for (const [id, miktar, onayli_eksi] of [[102, p.sayilan - p.onayli, false], [103, p.onayli, true]] as const) {
    if (miktar > 0) ekle(v, 'stok_hareketi', { id, tur: 'cikis', cikis_nedeni: 'fire', malzeme_id: 1, kaynak_konum_id: 2, kaynak_statu_id: 5, kaynak_kalite_durumu: S, miktar, onayli_eksi, uretim_emri_id: p.sayan, zaman: '2026-01-07T09:00:00Z' });
  }
  ekle(v, 'stok_bakiye', { id: 21, malzeme_id: 1, konum_id: 2, statu_id: 5, kalite_durumu: S, miktar: p.bakiye ?? 6 - p.sayilan });
}
// 3 parçalık yeni emir: OP 10 hammaddeyi harcar, parçalar OP 20'yi bekler. isler: emrin ve kollarının iş emirleri; [id, emir, op, operasyon, tür]; en sonraki operasyon başlamamıştır.
function ucluEmir(v: OrnekVeri, kollar: readonly number[], isler: readonly [number, number, number, number | null, string][]): void {
  ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 3, durum: 'basladi' },
    ...kollar.map((id) => ({ id, emir_no: `BNZ-3/${String(id)}`, malzeme_no: 2, adet: 1, durum: 'iptal', ust_emir_id: 5, birlestigi_emir_id: 5 })));
  const sonOp = Math.max(...isler.map((x) => x[2]));
  ekle(v, 'uretim_emirleri_is_emri', ...isler.map(([id, uretim_emri_id, op_no, operasyon_id, tur], sira) => (
    { id, uretim_emri_id, sira, op_no, operasyon_id, tur, durum: op_no === sonOp ? 'bekliyor' : 'tamam', fason_firmasiz: false, kontrol_disi: false })));
  ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 3, is_emri_id: 51, malzeme_no: 1, miktar: 2.5 });
  ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 2, hedef_statu_id: 3, miktar: 7.5, onayli_eksi: false, uretim_emri_id: 5 });
  yaz(v, 'stok_bakiye', 1, { miktar: 2.5 });
  ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 2, parti_id: 1, statu_id: 3, kalite_durumu: S, miktar: 7.5 });
}
const saglam = (id: number, emir_id: number, is_emri_id: number, adet: number): OrnekSatir => ({ id, emir_id, is_emri_id, tur: 'saglam', adet, duzeltme: false, kaynak: 'terminal' });
// OP 20'de 1 sağlam 2 hatalı; rework'te biri düzelir, öteki yeniden hatalı çıkar ve ikinci koldadır.
function ikinciRework(v: OrnekVeri): void {
  ucluEmir(v, [6, 7], [[51, 5, 10, 201, 'rota'], [52, 5, 20, 202, 'rota'], [53, 5, 30, 203, 'rota'], [61, 6, 15, null, 'ek'], [62, 6, 16, null, 'rework'], [63, 6, 20, 202, 'rota'],
    [71, 7, 18, null, 'ek'], [72, 7, 19, null, 'rework'], [73, 7, 20, 202, 'rota']]);
  ekle(v, 'uretim_emirleri_hatali_kaydi', { id: 3, uretim_emri_id: 5, is_emri_id: 52, hedef_emir_id: 6, kalite_is_emri_id: 61, rework_is_emri_id: 62, adet: 2, karar: 'rework' },
    { id: 4, uretim_emri_id: 6, is_emri_id: 63, hedef_emir_id: 7, kalite_is_emri_id: 71, rework_is_emri_id: 72, adet: 1, karar: 'rework' });
  ekle(v, 'uretim_sayimi', saglam(21, 5, 51, 3), saglam(22, 5, 52, 1), saglam(23, 6, 63, 1));
}
// Sayılan parça OP 20'nin çıktısına döner.
function op20yeGec(v: OrnekVeri, kg: number): void {
  ekle(v, 'stok_hareketi', { id: 102, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 2, kaynak_statu_id: 3, hedef_statu_id: 4, miktar: kg, onayli_eksi: false, uretim_emri_id: 5 });
  if (kg === 7.5) sil(v, 'stok_bakiye', 11);
  else yaz(v, 'stok_bakiye', 11, { miktar: 7.5 - kg });
  yaz(v, 'stok_bakiye', 2, { miktar: 20 + kg });
}
// OP 10'un sayımı önce karar bekledi, sonra ilk parça onayıyla sağlama döndü; kararın satırları kaynaksız ama kararı veren kişilidir.
function ilkParcaKarari(v: OrnekVeri): void {
  yaz(v, 'uretim_sayimi', 1, { tur: 'karar_bekliyor' });
  const karar = { emir_id: 1, is_emri_id: 11, duzeltme: true, kaynak: null, karar_veren_kisi_id: 7, istasyon_id: 1, zaman: '2026-01-05T11:00:00Z' };
  ekle(v, 'uretim_sayimi', { id: 31, tur: 'karar_bekliyor', adet: -10, ...karar }, { id: 32, tur: 'saglam', adet: 10, ...karar });
}
function cevapYaz(c: OrnekCevaplar, yol: string, alan: string, sira: number, yeni: Record<string, unknown>): void {
  const s = c[yol]?.[alan]?.[sira];
  if (s === undefined) throw new Error(`örnek cevapta ${yol} ${alan} ${String(sira)} yok`);
  Object.assign(s, yeni);
}
// 4 adetlik yeni emir: OP 10'da sayılan parçadan OP 20'nin fasonuna giden yazılır, giden adedin tasinan kadarı firmaya geçer.
const ONCE = '2026-01-05T11:00:00Z', GIDIS_ANI = '2026-01-05T12:00:00Z', TASIMA_ANI = '2026-01-05T11:59:59.984Z', SONRA = '2026-01-05T13:00:00Z';
// Yola çıkan teslim gözündedir.
const RAFTAN = { statu_id: 4, kaynak_konum_id: 2, parti_id: 1, kalite_durumu: 'serbest', miktar: 20 };
function fasonaGiden(v: OrnekVeri, sayilan: number, giden: number, tasinan: number, sayimAni = ONCE): void {
  ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 4, durum: 'basladi' });
  ekle(v, 'uretim_emirleri_is_emri', { id: 51, uretim_emri_id: 5, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'calisiyor', fason_firmasiz: false, kontrol_disi: false, istasyon_id: 1 },
    { id: 52, uretim_emri_id: 5, sira: 2, op_no: 20, operasyon_id: 202, tur: 'rota', durum: 'calisiyor', fason_firma_id: 1, fason_firmasiz: false, kontrol_disi: false });
  ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 3, is_emri_id: 51, malzeme_no: 1, miktar: 2.5 });
  ekle(v, 'uretim_sayimi', { id: 21, emir_id: 5, is_emri_id: 51, tur: 'saglam', adet: sayilan, duzeltme: false, kaynak: 'terminal' });
  ekle(v, 'uretim_emirleri_fason_hareketi', { id: 3, is_emri_id: 52, yon: 'gidis', adet: giden, zaman: GIDIS_ANI });
  const ortak = { tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, onayli_eksi: false, uretim_emri_id: 5 };
  ekle(v, 'stok_hareketi', { ...ortak, id: 101, kaynak_konum_id: 2, hedef_konum_id: 3, hedef_statu_id: 3, miktar: sayilan * 2.5, zaman: sayimAni });
  if (tasinan > 0) ekle(v, 'stok_hareketi', { ...ortak, id: 102, kaynak_konum_id: 3, hedef_konum_id: 6, kaynak_statu_id: 3, hedef_statu_id: 3, miktar: tasinan * 2.5, zaman: TASIMA_ANI, aciklama: 'Fason gönderimi · emir BNZ-3 · gidis 3' });
  yaz(v, 'stok_bakiye', 1, { miktar: 10 - sayilan * 2.5 });
  if (sayilan === 4) sil(v, 'stok_bakiye', 1);
  if (sayilan > tasinan) ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 3, parti_id: 1, statu_id: 3, kalite_durumu: S, miktar: (sayilan - tasinan) * 2.5 });
  yaz(v, 'stok_bakiye', 3, { miktar: 2.5 + tasinan * 2.5 });
}
// fasonaGiden'in işine tornada ikinci hammadde de girer (parça başına 1 kg) ve parçayla birlikte gider; ikiGiden, o malzemeden firmaya geçen adet.
function ikiMalzemeli(v: OrnekVeri, ikiGiden: number, sayilan = 3): void {
  fasonaGiden(v, sayilan, 3, sayilan);
  ekle(v, 'malzeme_katalog_karti', { no: 9, tur: 'hammadde', stok_kodu: 'HM-9', kayit: 'aktif' });
  ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 4, is_emri_id: 51, malzeme_no: 9, miktar: 1 });
  const ortak = { malzeme_id: 9, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, onayli_eksi: false };
  ekle(v, 'stok_hareketi', { ...ortak, id: 111, tur: 'giris', hedef_konum_id: 2, miktar: sayilan, kaynak_kalite_durumu: null, zaman: ONCE },
    { ...ortak, id: 112, tur: 'transfer', kaynak_konum_id: 2, hedef_konum_id: 3, hedef_statu_id: 3, miktar: sayilan, uretim_emri_id: 5, zaman: ONCE },
    { ...ortak, id: 113, tur: 'transfer', kaynak_konum_id: 3, hedef_konum_id: 6, kaynak_statu_id: 3, hedef_statu_id: 3, miktar: ikiGiden, uretim_emri_id: 5, zaman: TASIMA_ANI, aciklama: 'Fason gönderimi · gidis 3' });
  ekle(v, 'stok_bakiye', { id: 21, malzeme_id: 9, konum_id: 6, statu_id: 3, kalite_durumu: S, miktar: ikiGiden });
  if (ikiGiden < sayilan) ekle(v, 'stok_bakiye', { id: 22, malzeme_id: 9, konum_id: 3, statu_id: 3, kalite_durumu: S, miktar: sayilan - ikiGiden });
}
// Frezede lotsuz şartlı duran parça lotuna kavuşur: lotsuz tornanın eksisine döner, aynı miktar L1'den aynı yere yazılır. donen: dönen hareketin farkı.
function lotunaKavusan(v: OrnekVeri, donen: OrnekSatir = {}): void {
  const ortak = { tur: 'transfer', malzeme_id: 1, miktar: 2.5, onayli_eksi: false };
  ekle(v, 'stok_hareketi', { ...ortak, id: 101, onayli_eksi: true, kaynak_konum_id: 3, hedef_konum_id: 4, hedef_statu_id: 1, kaynak_kalite_durumu: S, hedef_kalite_durumu: 'sartli', zaman: ONCE },
    { ...ortak, id: 102, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 3, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, zaman: SONRA },
    { ...ortak, id: 103, kaynak_konum_id: 4, hedef_konum_id: 3, kaynak_statu_id: 1, kaynak_kalite_durumu: 'sartli', hedef_kalite_durumu: S, zaman: SONRA },
    { ...ortak, id: 104, parti_id: 1, kaynak_konum_id: 3, hedef_konum_id: 4, hedef_statu_id: 1, kaynak_kalite_durumu: S, hedef_kalite_durumu: 'sartli', zaman: SONRA, ...donen });
  yaz(v, 'stok_bakiye', 1, { miktar: 7.5 });
  ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, statu_id: 1, kalite_durumu: donen['hedef_kalite_durumu'] ?? 'sartli', miktar: 2.5 });
}
// Fişli hareketler: akis boşsa elledir. Aynı çağrıdakiler tek işlemdir; acilis, akışı bilinmeyen eski kayıttır.
function fisli(v: OrnekVeri, akis: string | null, hareketler: OrnekSatir[], acilis = false): void {
  const fis = Number(hareketler[0]?.['id']);
  ekle(v, 'stok_hareket_fisi', { id: fis, tur: acilis ? 'acilis' : 'transfer', akis, islem_kimligi: acilis ? null : String(fis) });
  for (const h of hareketler) {
    ekle(v, 'stok_hareketi', { tur: 'transfer', malzeme_id: 1, parti_id: 1, miktar: 1, onayli_eksi: false, zaman: SONRA, ...h });
    ekle(v, 'stok_hareket_fisi_satiri', { hareket_id: h['id'] ?? null, fis_id: fis });
  }
}
// Rafa bu hâlde 1 kg girdi, sonra yerinde hâl değiştirdi.
const RAFTA = { kaynak_konum_id: 2, hedef_konum_id: 2 };
function yerindeDegisen(v: OrnekVeri, akis: string | null, eski: string, yeni: string, acilis = false): void {
  fisli(v, null, [{ id: 101, tur: 'giris', giris_kaynagi: 'mal_kabul', hedef_konum_id: 2, hedef_kalite_durumu: eski }]);
  fisli(v, akis, [{ ...RAFTA, id: 102, kaynak_kalite_durumu: eski, hedef_kalite_durumu: yeni }], acilis);
  if (yeni === S) yaz(v, 'stok_bakiye', 1, { miktar: 11 });
  else ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 2, parti_id: 1, kalite_durumu: yeni, miktar: 1 });
}
// Terminal raftaki 1 kg'yi karar bekler yaptı, sayım azalınca geri çevirdi.
function geriCevrilen(v: OrnekVeri, donen: number): void {
  fisli(v, 'terminal', [{ ...RAFTA, id: 101, kaynak_kalite_durumu: S, hedef_kalite_durumu: 'karar_bekliyor' }]);
  fisli(v, 'terminal', [{ ...RAFTA, id: 102, miktar: donen, kaynak_kalite_durumu: 'karar_bekliyor', hedef_kalite_durumu: S }]);
}
// Şartlı 1 kg hatalı kaydın lotuna ayrıldı, kayıt geri alınınca döndü.
function hatalidanDonen(v: OrnekVeri, yeni: string): void {
  v['stok_refakat_partisi'] = [{ id: 1 }, { id: 2, hatali_kaydi_id: 2 }];
  yaz(v, 'stok_parti', 1, { refakat_partisi_id: 1 });
  ekle(v, 'stok_parti', { id: 3, malzeme_id: 1, lot_no: 'L1-H', refakat_partisi_id: 2 });
  fisli(v, null, [{ id: 101, tur: 'giris', giris_kaynagi: 'mal_kabul', hedef_konum_id: 2, hedef_kalite_durumu: 'sartli' }]);
  fisli(v, 'terminal', [{ ...RAFTA, id: 102, hedef_parti_id: 3, kaynak_kalite_durumu: 'sartli', hedef_kalite_durumu: 'karar_bekliyor' }]);
  fisli(v, 'terminal', [{ ...RAFTA, id: 103, parti_id: 3, hedef_parti_id: 1, kaynak_kalite_durumu: 'karar_bekliyor', hedef_kalite_durumu: yeni }]);
  if (yeni === S) yaz(v, 'stok_bakiye', 1, { miktar: 11 });
  else ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 2, parti_id: 1, kalite_durumu: yeni, miktar: 1 });
}
// Fasondan dönen 8 parça iki harekette karantinaya girdi (5 + 15 kg); kabul satırı sonuncusuna bağlıdır.
function ikiHareketleDonen(v: OrnekVeri, sayilan: number, ilk: OrnekSatir = {}): void {
  const aciklama = 'Fason dönüşü · emir BNZ-2 · OP 20';
  yaz(v, 'stok_hareketi', 18, { miktar: 5, aciklama, zaman: SONRA, ...ilk });
  ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 6, hedef_konum_id: 8, kaynak_statu_id: 3, hedef_statu_id: 4, kaynak_kalite_durumu: S, hedef_kalite_durumu: 'karar_bekliyor',
    miktar: 15, onayli_eksi: false, uretim_emri_id: 4, is_emri_id: 42, aciklama, zaman: SONRA });
  ekle(v, 'stok_mal_kabul', { id: 3, no: 'MK-3', tur: 'fason', zaman: SONRA });
  ekle(v, 'stok_mal_kabul_satiri', { id: 3, mal_kabul_id: 3, sira: 1, malzeme_id: 1, sayilan_miktar: sayilan, hareket_id: 101, fason_is_emri_id: 42 });
}
const b = (yer: string, beklenen: string, gelen: string): Bulgu => ({ yer, beklenen, gelen });

// BNZ-2 (ya da verilen iş) üretim lotu akışındadır. Hareketlerinin hepsi lotludur, bütün sayaçlar sıfırdır.
const lotluIs = (v: OrnekVeri, emir = 4): void => { v['stok_uretim_lotu_emri'] = [{ uretim_emri_id: emir, zaman: '2026-01-05T08:00:00Z' }]; };
// BNZ-2'nin kendi üretim lotu, hammaddesi rafta.
function isinLotu(v: OrnekVeri, no: number, miktar: number, kalite = S): void {
  const [lot, eksi, id] = [`UL-${String(no)}`, miktar < 0, 100 + no];
  v['stok_refakat_partisi'] = [...(v['stok_refakat_partisi'] ?? []), { id: no, uretim_emri_id: 4, durum: 'acik', lot_no: lot }];
  ekle(v, 'stok_parti', { id: no, malzeme_id: 1, lot_no: lot, refakat_partisi_id: no });
  ekle(v, 'stok_hareketi', {
    id, malzeme_id: 1, parti_id: no, miktar: Math.abs(miktar), onayli_eksi: false, zaman: '2026-01-05T11:00:00Z',
    ...(eksi ? { tur: 'cikis', cikis_nedeni: 'fire', kaynak_konum_id: 2, kaynak_kalite_durumu: kalite } : { tur: 'giris', giris_kaynagi: 'acilis', hedef_konum_id: 2, hedef_kalite_durumu: kalite }),
  });
  ekle(v, 'stok_bakiye', { id, malzeme_id: 1, konum_id: 2, parti_id: no, kalite_durumu: kalite, miktar });
}
const kopma = (ek: Partial<KopmaSayilari> = {}): Record<string, string> => ({ K24: `üretim lotuyla yürüyen 1 işte: ${kopmaMetni({ ...KOPMA_YOK, ...ek })}` });
// Tek operasyonlu yan iş: sağlamı sayılmış, stok hareketi yok.
function yanIs(v: OrnekVeri, id: number, emir_no: string, durum: string, adet: number): void {
  ekle(v, 'uretim_emri', { id, emir_no, malzeme_no: 2, adet, durum });
  ekle(v, 'uretim_emirleri_is_emri', { id: id * 10 + 1, uretim_emri_id: id, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'tamam', fason_firmasiz: false, kontrol_disi: false });
  ekle(v, 'uretim_sayimi', saglam(id * 10 + 1, id, id * 10 + 1, adet));
}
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
    ad: 'K1: işin adına onayla fazla gönderilen fason parçasının eksisi ihlal değildir; azaltılan kısım izinden düşer',
    boz(v) {
      const ortak = { tur: 'transfer', malzeme_id: 1, uretim_emri_id: 5 };
      for (const parti_id of [1, 2]) ekle(v, 'stok_hareketi', { ...ortak, id: 100 + parti_id, parti_id, kaynak_konum_id: 4, hedef_konum_id: 5, miktar: 10, onayli_eksi: true, aciklama: 'Fason gönderimi · emir BNZ · gidis 1' });
      ekle(v, 'stok_hareketi', { ...ortak, id: 103, parti_id: 2, kaynak_konum_id: 5, hedef_konum_id: 4, miktar: 4, onayli_eksi: false, aciklama: 'Fason gidiş düzeltmesi · emir BNZ · gidis 1' });
      ekle(v, 'stok_hareketi', { id: 104, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 2, kaynak_konum_id: 4, miktar: 4, onayli_eksi: false });
      for (const [parti_id, giden] of [[1, 10], [2, 6]] as const) ekle(v, 'stok_bakiye', { id: 10 + parti_id, malzeme_id: 1, konum_id: 4, parti_id, kalite_durumu: S, miktar: -10 }, { id: 12 + parti_id, malzeme_id: 1, konum_id: 5, parti_id, kalite_durumu: S, miktar: giden });
    },
    yanan: { K1: [b('BNZ-HAM, FREZE, lot L2, serbest', 'en az -6 (onaylı)', '-10.000')] },
  },
  {
    ad: 'K1: terminalin iş adına kendiliğinden yazdığı eksi onaylı sayılmaz',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 4, hedef_konum_id: 4, hedef_statu_id: 3, miktar: 10, onayli_eksi: true, uretim_emri_id: 5, aciklama: 'Üretim sayımı · emir BNZ · OP 10' });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, kalite_durumu: S, miktar: -10 }, { id: 12, malzeme_id: 1, konum_id: 4, parti_id: 1, statu_id: 3, kalite_durumu: S, miktar: 10 });
    },
    yanan: { K1: [b('BNZ-HAM, FREZE, lot L1, serbest', '0 ya da fazlası', '-10.000')] },
  },
  {
    ad: 'K1: 1 kg onaylı eksi, aynı satırdaki 9 kg onaysız eksiyi örtmez',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 4, miktar: 1, onayli_eksi: true }, { id: 102, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 4, miktar: 9, onayli_eksi: false });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, kalite_durumu: S, miktar: -10 });
    },
    yanan: { K1: [b('BNZ-HAM, FREZE, lot L1, serbest', 'en az -1 (onaylı)', '-10.000')] },
  },
  {
    ad: 'K1: onay geri alınmış, eksi yeniden ve onaysız yazılmış',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 4, miktar: 10, onayli_eksi: true },
        { id: 102, tur: 'geri_alma', malzeme_id: 1, parti_id: 1, hedef_konum_id: 4, miktar: 10, onayli_eksi: false, geri_alinan_id: 101 }, { id: 103, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 4, miktar: 10, onayli_eksi: false });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, kalite_durumu: S, miktar: -10 });
    },
    yanan: { K1: [b('BNZ-HAM, FREZE, lot L1, serbest', '0 ya da fazlası', '-10.000')] },
  },
  {
    ad: 'K1: onay başka lotun eksisine verilmiş',
    boz(v) {
      ekle(v, 'stok_parti', { id: 3, malzeme_id: 1, lot_no: 'L3' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 3, kaynak_konum_id: 4, miktar: 10, onayli_eksi: true }, { id: 102, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 4, miktar: 10, onayli_eksi: false });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 4, parti_id: 1, kalite_durumu: S, miktar: -10 });
      ekle(v, 'stok_bakiye', { id: 12, malzeme_id: 1, konum_id: 4, parti_id: 3, kalite_durumu: S, miktar: -10 });
    },
    yanan: { K1: [b('BNZ-HAM, FREZE, lot L1, serbest', '0 ya da fazlası', '-10.000')] },
  },
  {
    ad: 'K1: emre yazılan eksi onaylı işaretli olsa da durulunca kapanmalıdır',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'diger', malzeme_id: 3, parti_id: null, kaynak_konum_id: 4, miktar: 2, onayli_eksi: true, uretim_emri_id: 4 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 3, konum_id: 4, kalite_durumu: S, miktar: -2 });
    },
    yanan: { K1: [b('BNZ-STOK, FREZE, serbest', '0 ya da fazlası', '-2.000')] },
  },
  {
    ad: 'K2: bakiye hareketlerden 2 kg fazla',
    boz(v) { yaz(v, 'stok_bakiye', 1, { miktar: 12 }); },
    yanan: { K2: [b('BNZ-HAM, RAF, lot L1, serbest', 'hareketlerin toplamı 10.000', 'bakiye 12.000')] },
  },
  {
    ad: 'K3: OP 30 kendine gelen 9 parçadan 10 sağlam sayıyor',
    boz(v) { yaz(v, 'uretim_sayimi', 7, { adet: 10 }); },
    yanan: { K3: [b('emir BNZ-1, OP 30', 'en çok giren 9', '10 (sağlam 10 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)')], K24: [b('emir BNZ-1', 'son operasyonun sağlamı 10', 'ürün kartına giren 9')] },
  },
  {
    ad: 'K3: ilk parça kararı verilmiş emir de kapsamdadır; OP 30 9 parçadan 10 sayıyor',
    boz(v) {
      ilkParcaKarari(v);
      yaz(v, 'uretim_sayimi', 7, { adet: 10 });
    },
    yanan: { K3: [b('emir BNZ-1, OP 30', 'en çok giren 9', '10 (sağlam 10 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)')], K24: [b('emir BNZ-1', 'son operasyonun sağlamı 10', 'ürün kartına giren 9')] },
  },
  {
    ad: 'K14: ilk parça kararı verilmiş, biten emrin malzeme isteği açık kaldı',
    boz(v) {
      ilkParcaKarari(v);
      yaz(v, 'stok_malzeme_istegi', 1, { durum: 'acik' });
    },
    yanan: { K14: [b('malzeme isteği MI-1, emir BNZ-1', 'kapalı (emir bitti)', 'acik')] },
  },
  {
    ad: 'K3, K4: üç parçanın üçü de hatalı; kol açılmaz, tekrar adımı aynı emirde 3 sağlam sayar',
    boz(v) {
      ucluEmir(v, [], [[51, 5, 10, 201, 'rota'], [54, 5, 15, null, 'ek'], [55, 5, 16, null, 'rework'], [56, 5, 17, null, 'rework'], [52, 5, 20, 202, 'rota']]);
      ekle(v, 'uretim_emirleri_hatali_kaydi', { id: 3, uretim_emri_id: 5, is_emri_id: 51, hedef_emir_id: 5, kalite_is_emri_id: 54, rework_is_emri_id: 55, tekrar_is_emri_id: 56, adet: 3, karar: 'rework' });
      ekle(v, 'uretim_sayimi', saglam(21, 5, 54, 3), saglam(22, 5, 55, 3), saglam(23, 5, 56, 3));
    },
    yanan: {},
  },
  {
    ad: 'K3: rework edilen parça yeniden hatalı çıktı, ikinci rework bekliyor; 2 sağlam 1 reworkte',
    boz(v) {
      ikinciRework(v);
      op20yeGec(v, 5);
    },
    yanan: {},
  },
  {
    ad: 'K3: ikinci rework de bitti; 1 + 1 + 1 = 3, reworkte kalan yok',
    boz(v) {
      ikinciRework(v);
      ekle(v, 'uretim_sayimi', saglam(24, 7, 73, 1));
      op20yeGec(v, 7.5);
    },
    yanan: {},
  },
  {
    ad: 'K3: ikinci rework bitti ama parça ilerlemedi',
    boz(v) {
      ikinciRework(v);
      ekle(v, 'uretim_sayimi', saglam(24, 7, 73, 1));
      op20yeGec(v, 5);
    },
    yanan: {
      K3: [b('emir BNZ-3, OP 20', 'kalan 0 (giren 3, işlenen sağlam 3 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1'),
        b('emir BNZ-3, OP 30', 'kalan 3 (giren 3, işlenen sağlam 0 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 2')],
    },
  },
  {
    ad: 'K3: ikinci rework sırasında parça hurda oldu; 2 sağlam 1 hurda',
    boz(v) {
      ikinciRework(v);
      ekle(v, 'uretim_sayimi', { id: 24, emir_id: 7, is_emri_id: 72, tur: 'hurda', adet: 1, duzeltme: false, kaynak: 'terminal' });
      op20yeGec(v, 5);
      ekle(v, 'stok_hareketi', { id: 103, tur: 'cikis', cikis_nedeni: 'fire', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, kaynak_statu_id: 3, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 7 });
      sil(v, 'stok_bakiye', 11);
    },
    yanan: {},
  },
  {
    ad: 'K3: geri alınan hatalı parça kaydı sayılmaz',
    boz(v) { ekle(v, 'uretim_emirleri_hatali_kaydi', { id: 3, uretim_emri_id: 1, is_emri_id: 13, hedef_emir_id: 1, adet: 1, karar: null, iptal_zamani: '2026-01-05T10:00:00Z' }); },
    yanan: {},
  },
  {
    ad: 'K3, K7: parça firmadan firmaya geçti; geçiş stok yazmaz, emir kapsam dışıdır',
    boz(v) {
      ucluEmir(v, [], [[51, 5, 10, 201, 'rota'], [52, 5, 20, 202, 'rota'], [53, 5, 30, 203, 'rota']]);
      for (const id of [52, 53]) yaz(v, 'uretim_emirleri_is_emri', id, { fason_firma_id: 1 });
      ekle(v, 'uretim_sayimi', saglam(21, 5, 51, 3));
      ekle(v, 'uretim_emirleri_fason_hareketi', { id: 3, is_emri_id: 52, yon: 'gidis', adet: 3 }, { id: 4, is_emri_id: 53, yon: 'gidis', adet: 3 }, { id: 5, is_emri_id: 53, yon: 'donus', adet: 3, hurda_adet: 0 });
      ekle(v, 'uretim_emirleri_fason_aktarimi', { id: 1, is_emri_id: 52, hedef_firma_id: 2, saglam_adet: 3, hurda_adet: 0 });
      ekle(v, 'stok_hareketi', { id: 102, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, hedef_konum_id: 6, kaynak_statu_id: 3, hedef_statu_id: 3, miktar: 7.5, onayli_eksi: false, uretim_emri_id: 5 });
      ekle(v, 'stok_hareketi', { id: 103, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 6, hedef_konum_id: 2, kaynak_statu_id: 3, hedef_statu_id: 4, miktar: 7.5, onayli_eksi: false, uretim_emri_id: 5 });
      sil(v, 'stok_bakiye', 11);
      yaz(v, 'stok_bakiye', 2, { miktar: 27.5 });
    },
    yanan: {},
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
    ad: 'K3: OP 10 9 adetle bitirildi, OP 20 parçası hurda oldu ve hammaddeden harcandı (5739); harcama K4 değildir',
    boz(v) { hamdanHurda(v); },
    yanan: { K3: [b('emir BNZ-1, OP 20', 'en çok giren 9', '10 (sağlam 9 + hurda 1 + karar bekleyen 0 + red 0 + reworkte 0)')] },
  },
  {
    ad: 'K3, K4: OP 10 8 adetle bitirildi, OP 20 bir hurda bir de fazla sağlam saydı; hammadde beklentisine yalnız hurda girer (5739)',
    boz(v) { hamdanHurda(v); yaz(v, 'uretim_sayimi', 1, { adet: 8 }); },
    yanan: {
      K3: [b('emir BNZ-1, OP 20', 'en çok giren 8', '10 (sağlam 9 + hurda 1 + karar bekleyen 0 + red 0 + reworkte 0)')],
      K4: [b('emir BNZ-1, OP 10, BNZ-HAM', '22.5 (9 adet x 2.5)', '25')],
    },
  },
  {
    ad: 'K3, K4: OP 10 8 adetle bitirildi, OP 20 fazla sayıldı ama hurda yok; hammadde beklentisi büyümez',
    boz(v) { hamdanHurda(v); yaz(v, 'uretim_sayimi', 1, { adet: 8 }); yaz(v, 'uretim_emirleri_hatali_kaydi', 1, { karar: 'kabul' }); },
    yanan: {
      K3: [
        b('emir BNZ-1, OP 20', 'en çok giren 8', '10 (sağlam 10 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)'),
        b('emir BNZ-1, OP 30', 'kalan 1 (giren 10, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 0'),
      ],
      K4: [b('emir BNZ-1, OP 10, BNZ-HAM', '20 (8 adet x 2.5)', '25')],
    },
  },
  {
    ad: 'K3, K4: aynı işte OP 10 sürüyor; sayılacak parça varken hurda hammaddeden düştü',
    boz(v) { hamdanHurda(v); yaz(v, 'uretim_emirleri_is_emri', 11, { durum: 'calisiyor' }); },
    yanan: {
      K3: [b('emir BNZ-1, OP 20', 'en çok giren 9', '10 (sağlam 9 + hurda 1 + karar bekleyen 0 + red 0 + reworkte 0)')],
      K4: [b('emir BNZ-1, OP 10, BNZ-HAM', '22.5 (9 adet x 2.5)', '25')],
    },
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
    ad: 'K4: önce elle 5 kg verildi, sayım onu düşmeyip yine tam harcadı',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 0, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, kaynak_kalite_durumu: S, miktar: 5, onayli_eksi: false, uretim_emri_id: 1 });
      yaz(v, 'stok_bakiye', 1, { miktar: 5 });
    },
    yanan: { K4: [b('emir BNZ-1, OP 10, BNZ-HAM', '25 (10 adet x 2.5)', '30')] },
  },
  {
    ad: 'K3, K4: önce elle 1 parçalık verildi, sayım kalan 3 parçalığı harcadı; toplam 4 x 2,5 = 10',
    boz(v) { elleVerilmisEmir(v, 4, 7.5); },
    yanan: {},
  },
  {
    ad: 'K3, K4: önce elle 1 parçalık verildi, 4 parçanın 2\'si sayıldı; elle verileni emrin sonu düşecek',
    boz(v) { elleVerilmisEmir(v, 2, 5); },
    yanan: {},
  },
  {
    ad: 'K3: elle 1 parçalık verildi ama yarı mamul stoğunda 2 parça eksik',
    boz(v) { elleVerilmisEmir(v, 4, 5); },
    yanan: {
      K3: [b('emir BNZ-3, OP 20', 'kalan 4 (giren 4, işlenen sağlam 0 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 2')],
      K4: [b('emir BNZ-3, OP 10, BNZ-HAM', '10 (4 adet x 2.5)', '7.5')],
    },
  },
  {
    ad: 'K3: iki operasyon aynı yarı mamul kartını çıkarıyor, statüyle aranan parça eksik görünse de yanlış alarm çıkmaz',
    boz(v) { elleVerilmisEmir(v, 4, 5); kartliRota(v, 7, 201, 202); },
    yanan: { K4: [b('emir BNZ-3, OP 10, BNZ-HAM', '10 (4 adet x 2.5)', '7.5')] },
  },
  {
    ad: 'K3: OP 10 kendi yarı mamul kartını çıkarıyor, biten 4 parça kartın stoğunda',
    boz(v) {
      elleVerilmisEmir(v, 4, 7.5); kartliRota(v, 7, 201);
      ekle(v, 'stok_hareketi', { id: 103, tur: 'giris', giris_kaynagi: 'uretim', malzeme_id: 3, hedef_konum_id: 2, miktar: 4, onayli_eksi: false, uretim_emri_id: 5 });
      ekle(v, 'stok_bakiye', { id: 12, malzeme_id: 3, konum_id: 2, kalite_durumu: S, miktar: 4 });
    },
    yanan: {},
  },
  {
    ad: 'K3: OP 10 kendi yarı mamul kartını çıkarıyor, biten 4 parçanın hiçbiri stoğa girmedi',
    boz(v) { elleVerilmisEmir(v, 4, 7.5); kartliRota(v, 7, 201); },
    yanan: { K3: [b('emir BNZ-3, OP 20', 'kalan 4 (giren 4, işlenen sağlam 0 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 0')] },
  },
  {
    ad: 'K3: OP 20 kartın 1 parçasını saydı, kart onun statüsüne döndü; 1 parça da karttan elle verildi',
    boz(v) {
      elleVerilmisEmir(v, 4, 7.5); kartliRota(v, 7, 201);
      ekle(v, 'uretim_emirleri_is_emri', { id: 53, uretim_emri_id: 5, sira: 3, op_no: 30, operasyon_id: 203, tur: 'rota', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false });
      ekle(v, 'uretim_sayimi', { id: 22, emir_id: 5, is_emri_id: 52, tur: 'saglam', adet: 1, duzeltme: false, kaynak: 'terminal' });
      ekle(v, 'stok_hareketi', { id: 103, tur: 'giris', giris_kaynagi: 'uretim', malzeme_id: 3, hedef_konum_id: 2, miktar: 4, onayli_eksi: false, uretim_emri_id: 5 },
        { id: 104, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 3, kaynak_konum_id: 2, miktar: 1, onayli_eksi: false, uretim_emri_id: 5 },
        { id: 105, tur: 'transfer', malzeme_id: 3, kaynak_konum_id: 2, hedef_konum_id: 2, hedef_statu_id: 4, miktar: 1, onayli_eksi: false, uretim_emri_id: 5 });
      ekle(v, 'stok_bakiye', { id: 12, malzeme_id: 3, konum_id: 2, kalite_durumu: S, miktar: 2 }, { id: 13, malzeme_id: 3, konum_id: 2, statu_id: 4, kalite_durumu: S, miktar: 1 });
    },
    yanan: {},
  },
  {
    ad: 'K3: kartı eski rota revizyonu çıkarıyordu, işin rotasında parça statüyle aranır',
    boz(v) { elleVerilmisEmir(v, 4, 5); kartliRota(v, 7, 201); yaz(v, 'uretim_emri', 5, { kaynak_rota_revizyonu_id: 8 }); },
    yanan: { K3: [b('emir BNZ-3, OP 20', 'kalan 4 (giren 4, işlenen sağlam 0 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 2')], K4: [b('emir BNZ-3, OP 10, BNZ-HAM', '10 (4 adet x 2.5)', '7.5')] },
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
    yanan: {}, not: { K24: '1 iş kapsam dışı (dallı, eski kayıt ya da aktarım)' },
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
    ad: 'K5: 10 parçalık işin OP 10\'u 11 sayıldı; artan parça frezede durur, ihlal değildir, notta yazar',
    boz(v) { fazlaSayildi(v, 1); },
    yanan: {},
    not: { K5: 'emir BNZ-1, BNZ-HAM, FREZE, lot L1, statü 1: 2.5 açıklandı (işin adedinden fazla sayılan)' },
  },
  {
    ad: 'K3, K5: 10 parçalık işin OP 10\'u 11 sayıldı ama frezede 2 parça duruyor; yalnız açıklanmayanı yazılır',
    boz(v) { fazlaSayildi(v, 2); },
    yanan: {
      K3: [b('emir BNZ-1, OP 20', 'kalan 1 (giren 11, işlenen sağlam 9 + hurda 1 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 2')],
      K5: [b('emir BNZ-1, BNZ-HAM, FREZE, lot L1, statü 1', '0', '2.5')],
    },
  },
  {
    ad: 'K5: biten emrin adıyla onayla fazla gönderilen fasonun eksisi ihlal değildir, notta yazar',
    boz(v) { onaylaFazlaGiden(v, 2.5); },
    yanan: {},
    not: { K5: 'emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2: -2.5 açıklandı (onayla fazla gönderilen fason)' },
  },
  {
    ad: 'K1, K5: eksi, onayla fazla gönderilenden büyük; fazlası onaylı sayılmaz',
    boz(v) { onaylaFazlaGiden(v, 5); },
    yanan: {
      K1: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, serbest', 'en az -2.5 (onaylı)', '-5.000')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '-5')],
    },
  },
  {
    ad: 'K3, K5: 1 parça reddedildi ama iki yerde birer parça duruyor; red payı toplamdan bir kez düşer',
    boz(v) {
      reddedilenKaldi(v);
      yaz(v, 'stok_hareketi', 11, { miktar: 20 });
      ekle(v, 'stok_bakiye', { id: 12, malzeme_id: 1, konum_id: 5, parti_id: 1, statu_id: 2, kalite_durumu: S, miktar: 2.5 });
    },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '2.5')],
    },
  },
  {
    ad: 'K3, K5: biten emrin 1 parçası yolda kaldı',
    boz(v) {
      yaz(v, 'stok_hareketi', 11, { miktar: 20 });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 5, hedef_konum_id: 9, kaynak_statu_id: 2, hedef_statu_id: 2, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 1 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 9, parti_id: 1, statu_id: 2, kalite_durumu: S, miktar: 2.5 });
    },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K5: [b('emir BNZ-1, BNZ-HAM, YOLDA, lot L1, statü 2', '0', '2.5')],
    },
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
    ad: 'K3: biten emrin artığını kapanıştan sonra başka emir aldı; artık kimsenin değildir, K5 ve K6 yanmaz',
    boz(v) { artigiKullanildi(v, '2026-01-06T08:00:00Z'); },
    yanan: { K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')] },
  },
  {
    ad: 'K3, K6: başka emir parçayı aldığında sahibi bitmemişti, sonradan bitti',
    boz(v) { artigiKullanildi(v, '2026-01-08T08:00:00Z'); },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-2', 'en çok 0 (kendi parçası) + 0 (emirsiz)', '2.500')],
    },
  },
  {
    ad: 'K3, K6: parça sahibi bitmeden alındı; alan emrin kapanıştan sonra kendi getirdiğini harcaması bunu örtmez',
    boz(v) {
      artigiKullanildi(v, '2026-01-08T08:00:00Z');
      ekle(v, 'stok_hareketi', taslamada(102, 4, 5, '2026-01-09T08:00:00Z'), taslamada(103, 4, -5, '2026-01-09T09:00:00Z'));
    },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-2', 'en çok 5.000 (kendi parçası) + 0 (emirsiz)', '7.500')],
    },
  },
  {
    ad: 'K3, K6: iki emrin artığından biri kapanmadan alındı; öteki kapandıktan sonraki alım yalnız kendi payını karşılar',
    boz(v) {
      artigiKullanildi(v, '2026-01-08T08:00:00Z');
      ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 1, durum: 'iptal', iptal: '2026-01-10T08:00:00Z' });
      ekle(v, 'stok_hareketi', taslamada(102, 5, 2.5, '2026-01-07T08:00:00Z'), taslamada(103, 4, -2.5, '2026-01-11T08:00:00Z'));
    },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-2', 'en çok 0 (kendi parçası) + 2.500 (emirsiz)', '5.000')],
    },
  },
  {
    ad: 'başka iş için getirilen hammadde uyarı onaylanarak gönderildi; ihlal değildir (5279)',
    boz(v) { baskaIseGiden(v, 'BNZ-3 için getirilmişti · İstek MI-9'); },
    yanan: {},
  },
  {
    ad: 'K6: başka iş için getirilen hammadde sorulmadan gönderildi (5279)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9'); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: başka işin lotu sorulmadan gönderildi; istasyondaki emirsiz lot onun payını karşılamaz (5279)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9'); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, null); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'işe ihtiyacından fazla getirilmiş hammaddenin fazlası sorulmadan gönderildi; ihlal değildir (5279 kabul 5)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9'); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5); },
    yanan: {},
  },
  {
    ad: 'K6: işe fazla getirilen, sorulmadan gönderilenin yalnız bir kısmı kadar (5279)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9'); hammaddeIsteyen(v); tornadaIkinciLot(v, 1, 5); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: işin iki lotu da istasyonda ama ikisine de ihtiyacı var (5279)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9'); hammaddeIsteyen(v, 2); tornadaIkinciLot(v, 2.5, 5); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: işin iki lotu da sorulmadan gönderildi, fazlası yalnız biri kadardı (5279)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9'); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5);
      ekle(v, 'stok_hareketi', { id: 108, tur: 'transfer', malzeme_id: 1, parti_id: 3, kaynak_konum_id: 3, hedef_konum_id: 4, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 4, zaman: '2026-01-07T09:30:00Z' });
      ekle(v, 'stok_teslim', { id: 10, no: 'TS-10', malzeme_id: 1, miktar: 2.5, alinan: 2.5, uretim_emri_id: 4, durum: 'teslim', kaynak_konum_id: 3, parti_id: 3, kalite_durumu: S, hareket_id: 108, aciklama: 'İstek MI-10' });
      yaz(v, 'stok_bakiye', 12, { konum_id: 4 });
     },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500'), b('BNZ-HAM, TORNA, lot L3, emir BNZ-2', 'en çok 0 (kendi parçası) + 0 (emirsiz)', '2.500')] },
  },
  {
    ad: 'K6: işin öteki lotu kararla kullanılamaz oldu; ihtiyacını karşılamaz (5279)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9'); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5); yaz(v, 'stok_hareketi', 105, { hedef_kalite_durumu: 'red' }); yaz(v, 'stok_bakiye', 12, { kalite_durumu: 'red' }); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: fazla getirilen lot parçası alınan işin değil, üçüncü işin (5279)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9'); hammaddeIsteyen(v); tornadaIkinciLot(v, 5, 6); ekle(v, 'uretim_emri', { id: 6, emir_no: 'BNZ-4', malzeme_no: 2, adet: 1, durum: 'basladi' }); ekle(v, 'uretim_emirleri_is_emri', { id: 61, uretim_emri_id: 6, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'calisiyor', fason_firmasiz: false, kontrol_disi: false }); ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 4, is_emri_id: 61, malzeme_no: 1, miktar: 2.5 });  },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: istasyonda başka işe harcanan, işe fazla getirilenden çok (4866)',
    boz(v) { tornadaHarcanan(v); hammaddeIsteyen(v); tornadaIkinciLot(v, 1, 5); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'işe ihtiyacından fazla getirilmiş hammaddenin fazlası istasyonda başka işe harcandı; ihlal değildir (4866)',
    boz(v) { tornadaHarcanan(v); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5); },
    yanan: {},
  },
  {
    ad: 'iş önce ortak lottan harcadı, sonra ihtiyacından fazlasını getirdi; fazlası başka işe harcandı, ihlal değildir (5786)',
    boz(v) { tornadaHarcanan(v); hammaddeIsteyen(v, 2); ortakLottanIslenen(v); tornadaIkinciLot(v, 2.5, 5); },
    yanan: {},
  },
  {
    ad: 'K6: iş ortak lottan harcadı ama getirdiğinin hepsine ihtiyacı var (5786)',
    boz(v) { tornadaHarcanan(v); hammaddeIsteyen(v, 3); ortakLottanIslenen(v); tornadaIkinciLot(v, 2.5, 5); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: getirilen fazla görünür ama işin kolu onu bekliyor (5786)',
    boz(v) {
      tornadaHarcanan(v); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5);
      ekle(v, 'uretim_emri', { id: 6, emir_no: 'BNZ-3/1', malzeme_no: 2, adet: 1, durum: 'planli', ust_emir_id: 5 });
      ekle(v, 'uretim_emirleri_is_emri', { id: 61, uretim_emri_id: 6, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false });
      ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 4, is_emri_id: 61, malzeme_no: 1, miktar: 2.5 });
    },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: iş ihtiyacından fazla harcamış; fazla harcadığı, başka işten aldığını karşılamaz (5786)',
    boz(v) { tornadaHarcanan(v); hammaddeIsteyen(v, 2); tornadaIkinciLot(v, 2.5, 4);
      ekle(v, 'stok_hareketi', { id: 108, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 3, kaynak_konum_id: 3, kaynak_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 5, zaman: '2026-01-07T10:00:00Z' });
      sil(v, 'stok_bakiye', 12);
    },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500'), b('BNZ-HAM, TORNA, lot L3, emir BNZ-3', 'en çok 0 (kendi parçası) + 0 (emirsiz)', '2.500')] },
  },
  {
    ad: 'birleşen kolun ihtiyacı üst işindir, ikinci kez sayılmaz; işin fazlası başka işe harcandı, ihlal değildir (5786)',
    boz(v) {
      tornadaHarcanan(v); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5);
      ekle(v, 'uretim_emri', { id: 6, emir_no: 'BNZ-3/1', malzeme_no: 2, adet: 1, durum: 'iptal', ust_emir_id: 5, birlestigi_emir_id: 5 });
      ekle(v, 'uretim_emirleri_is_emri', { id: 61, uretim_emri_id: 6, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'tamam', fason_firmasiz: false, kontrol_disi: false });
      ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 4, is_emri_id: 61, malzeme_no: 1, miktar: 2.5 });
    },
    yanan: {},
  },
  {
    ad: 'K6: işin fazlası başka istasyonda durur; buradaki parçasını karşılamaz (4866)',
    boz(v) { tornadaHarcanan(v); hammaddeIsteyen(v); tornadaIkinciLot(v, 5, 5, 4); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: hammaddenin fazlası ortaktır, aynı istasyondaki operasyondan çıkmış parça değildir (4866)',
    boz(v) {
      tornadaHarcanan(v); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5);
      ekle(v, 'recete_rota_statu', { id: 5, operasyon_id: 301 });
      const parca = { malzeme_id: 1, parti_id: 1, miktar: 2, onayli_eksi: false };
      ekle(v, 'stok_hareketi', { ...parca, id: 106, tur: 'giris', giris_kaynagi: 'sayim', hedef_konum_id: 3, hedef_statu_id: 5, hedef_kalite_durumu: S, uretim_emri_id: 5, zaman: '2026-01-07T08:00:00Z' },
        { ...parca, id: 107, tur: 'cikis', cikis_nedeni: 'fire', kaynak_konum_id: 3, kaynak_statu_id: 5, kaynak_kalite_durumu: S, uretim_emri_id: 4, zaman: '2026-01-07T09:00:00Z' });
    },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, statü 5, emir BNZ-2', 'en çok 0 (kendi parçası) + 0 (emirsiz)', '2.000')] },
  },
  {
    ad: 'iş getirdiğinin ihtiyacı kadarını harcamıştı, kalanı ortaktır; ihlal değildir (4866)',
    boz(v) {
      tornadaHarcanan(v); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5);
      ekle(v, 'stok_hareketi', { id: 106, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 3, kaynak_konum_id: 3, kaynak_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 5, zaman: '2026-01-07T08:00:00Z' });
      sil(v, 'stok_bakiye', 12);
    },
    yanan: {},
  },
  {
    ad: 'işin fazlası var, gönderim geri alındı, sonra fazlası istasyonda başka işe harcandı; ihlal değildir (4866)',
    boz(v) { baskaIseGiden(v, 'İstek MI-9', true); hammaddeIsteyen(v); tornadaIkinciLot(v, 2.5, 5); ekle(v, 'stok_hareketi', { id: 104, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 3, kaynak_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 4, zaman: '2026-01-07T11:00:00Z' }); sil(v, 'stok_bakiye', 11); },
    yanan: {},
  },
  {
    ad: 'K6: onaylı gönderim geri alındı, sonra aynı hammadde sorulmadan alındı; geri alınan BNZ-2 nin parçası olmaz',
    boz(v) {
      baskaIseGiden(v, 'BNZ-3 için getirilmişti', true);
      ekle(v, 'stok_hareketi', { id: 104, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 3, hedef_konum_id: 4, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 4, zaman: '2026-01-07T11:00:00Z' });
      yaz(v, 'stok_bakiye', 11, { konum_id: 4 });
    },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: başka işin getirttiği hammadde kişinin kendi notuyla gönderildi; uyarının notu değildir',
    boz(v) { baskaIseGiden(v, 'İstek MI-9 · BNZ-3 için getirilmişti'); },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, emir BNZ-2', 'en çok 25.000 (kendi parçası) + 0.000 (emirsiz)', '27.500')] },
  },
  {
    ad: 'K6: onay notu operasyondan çıkmış parçada geçmez; soru yalnız hammaddede sorulur',
    boz(v) {
      baskaIseGiden(v, 'BNZ-3 için getirilmişti');
      yaz(v, 'stok_hareketi', 101, { kaynak_konum_id: null, kaynak_kalite_durumu: null, tur: 'giris', giris_kaynagi: 'sayim', hedef_statu_id: 1 });
      yaz(v, 'stok_hareketi', 102, { kaynak_statu_id: 1, hedef_statu_id: 1 });
      yaz(v, 'stok_teslim', 9, { statu_id: 1 });
      yaz(v, 'stok_bakiye', 1, { miktar: 10 });
      yaz(v, 'stok_bakiye', 11, { statu_id: 1 });
    },
    yanan: { K6: [b('BNZ-HAM, TORNA, lot L1, statü 1, emir BNZ-2', 'en çok 0 (kendi parçası) + 0 (emirsiz)', '2.500')] },
  },
  {
    ad: 'kapanmış işin artığını alan emrin kendi parçası yolda unutuldu; ihlal değildir, K5 notunda yazar',
    boz(v) {
      ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 1, durum: 'iptal', iptal: '2026-01-05T08:00:00Z' });
      ekle(v, 'stok_hareketi', taslamada(102, 5, 2.5, '2026-01-04T08:00:00Z'), { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 5, hedef_konum_id: 9, kaynak_statu_id: 2, hedef_statu_id: 2,
        miktar: 2.5, onayli_eksi: false, uretim_emri_id: 1, zaman: '2026-01-06T08:00:00Z' });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 9, parti_id: 1, statu_id: 2, kalite_durumu: S, miktar: 2.5 });
    },
    yanan: {},
    not: { K5: 'emir BNZ-1, BNZ-HAM, YOLDA, lot L1, statü 2: 2.5 açıklandı (ret, iptal edilen ya da süren kol, kapanmış işin artığı)' },
  },
  {
    ad: 'K3: 1 adetlik kol iptal edildi, parçası biten emrin istasyonunda; açıklanan parça K5 değildir',
    boz(v) { iptalKolunParcasi(v, 1); },
    yanan: { K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')] },
  },
  {
    ad: 'K3, K5: üst iş de 1 adetlik kolu da bitti, taşlamada 1 parça duruyor; biten kol parçayı açıklamaz',
    boz(v) { iptalKolunParcasi(v, 1, 'bitti'); },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '2.5')],
    },
    denenmeyen: ['K24'],
  },
  {
    ad: 'K3, K5: üst iş bitti, 1 adetlik kolu sürüyor, taşlamada 2 parça duruyor; yalnız kolun parçası açıklanır',
    boz(v) { iptalKolunParcasi(v, 2, 'planli'); },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 2')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '2.5')],
    },
    denenmeyen: ['K24'],
  },
  {
    ad: 'K3, K5: 10 parçalık işin OP 10\'u 11 sayıldı, frezede 1 ve taşlamada 1 parça duruyor; fazla sayılan parça yalnız bir satırı açıklar',
    boz(v) {
      fazlaSayildi(v, 2);
      yaz(v, 'stok_hareketi', 101, { hedef_konum_id: 5 });
      yaz(v, 'stok_bakiye', 11, { miktar: 2.5 });
      ekle(v, 'stok_bakiye', { id: 12, malzeme_id: 1, konum_id: 5, parti_id: 1, statu_id: 1, kalite_durumu: S, miktar: 2.5 });
    },
    yanan: {
      K3: [b('emir BNZ-1, OP 20', 'kalan 1 (giren 11, işlenen sağlam 9 + hurda 1 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 2')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 1', '0', '2.5')],
    },
  },
  {
    ad: 'K1, K3, K6: süren 1 adetlik kolun parçası başka yerde, biten üst iş taşlamada 1 parça eksi; kol sürerken K5 değildir',
    boz(v) { kolunEksisi(v, 1, 'planli'); },
    yanan: {
      K1: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, serbest', '0 ya da fazlası', '-2.500')],
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta -1')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-1', 'en çok 22.500 (kendi parçası) + 0 (emirsiz)', '25.000')],
    },
    denenmeyen: ['K24'],
  },
  {
    ad: 'K1, K5, K6: kol sürüyor ama parçası üst işin eksisiyle aynı istasyon ve statüde, başka lotta; kol eksiyi açıklamaz (5851)',
    boz(v) { surenKolunArtisi(v, 5); },
    yanan: {
      K1: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, serbest', '0 ya da fazlası', '-2.500')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '-2.5')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-1', 'en çok 22.500 (kendi parçası) + 0 (emirsiz)', '25.000')],
    },
    denenmeyen: ['K24'],
  },
  {
    ad: 'K1, K6: süren kolun parçası rafta; üst işin eksisi K5 değildir',
    boz(v) { surenKolunArtisi(v, 2); },
    yanan: {
      K1: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, serbest', '0 ya da fazlası', '-2.500')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-1', 'en çok 22.500 (kendi parçası) + 0 (emirsiz)', '25.000')],
    },
    denenmeyen: ['K24'],
  },
  {
    ad: 'K1, K3, K5, K6: süren 1 adetlik kol, taşlamada 2 parça eksi; kolun açıklamadığı kadarı K5',
    boz(v) { kolunEksisi(v, 2, 'planli'); },
    yanan: {
      K1: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, serbest', '0 ya da fazlası', '-5.000')],
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta -2')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '-2.5')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-1', 'en çok 22.500 (kendi parçası) + 0 (emirsiz)', '27.500')],
    },
    denenmeyen: ['K24'],
  },
  {
    ad: 'K1, K3, K5, K6: kol iptal edildi, üst işin taşlamadaki eksisi duruyor; K5 yine bakar',
    boz(v) { kolunEksisi(v, 1, 'iptal'); },
    yanan: {
      K1: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, serbest', '0 ya da fazlası', '-2.500')],
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta -1')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '-2.5')],
      K6: [b('BNZ-HAM, TASLAMA, lot L1, statü 2, emir BNZ-1', 'en çok 22.500 (kendi parçası) + 0 (emirsiz)', '25.000')],
    },
  },
  {
    ad: 'K3, K5: 1 adetlik kol iptal edildi ama istasyonda 2 parça duruyor; yalnız açıklanmayanı yazılır',
    boz(v) { iptalKolunParcasi(v, 2); },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 0 (giren 9, işlenen sağlam 9 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 2')],
      K5: [b('emir BNZ-1, BNZ-HAM, TASLAMA, lot L1, statü 2', '0', '2.5')],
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
    yanan: {
      K3: [b('emir BNZ-2, OP 20', 'kalan 2 (giren 10, işlenen sağlam 8 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 1')],
      K7: [b('emir BNZ-2, OP 20', 'firmada 2 adet (gönderilen 10, dönen 8, hurda 0)', '1 adet')],
    },
  },
  {
    ad: 'K7: fasona giden 10 parçanın 1\'i hâlâ yolda; firmada sayılır',
    boz(v) {
      yaz(v, 'stok_hareketi', 17, { hedef_konum_id: 9 });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 9, hedef_konum_id: 6, kaynak_statu_id: 3, hedef_statu_id: 3, miktar: 22.5, onayli_eksi: false, uretim_emri_id: 4 });
      yaz(v, 'stok_bakiye', 3, { konum_id: 9 });
    },
    yanan: {},
  },
  {
    ad: 'K7: gidişte yerinde 1 parça vardı, 3 yazıldı 1 gitti; ürün olanı taşır',
    boz(v) { fasonaGiden(v, 1, 3, 1); },
    yanan: {},
  },
  {
    ad: 'K7: parça gidişten sonra sayıldı; gidişte yerinde yoktu',
    boz(v) { fasonaGiden(v, 3, 3, 0, SONRA); },
    yanan: {},
  },
  {
    ad: 'K7: kalan 2 parça önceki operasyonun istasyonundan başka istasyona alınmıştı; gidiş oradan parça taşımaz',
    boz(v) {
      fasonaGiden(v, 3, 3, 1);
      ekle(v, 'stok_hareketi', { id: 103, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 3, hedef_konum_id: 4, kaynak_statu_id: 3, hedef_statu_id: 3, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, miktar: 5, onayli_eksi: false, uretim_emri_id: 5, zaman: ONCE });
      yaz(v, 'stok_bakiye', 11, { konum_id: 4 });
    },
    yanan: {},
  },
  {
    ad: 'K7: kalan 2 parça rafa alınmıştı; gidiş raftan da taşır',
    boz(v) {
      fasonaGiden(v, 3, 3, 1);
      ekle(v, 'stok_hareketi', { id: 103, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 3, hedef_konum_id: 2, kaynak_statu_id: 3, hedef_statu_id: 3, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, miktar: 5, onayli_eksi: false, uretim_emri_id: 5, zaman: ONCE });
      yaz(v, 'stok_bakiye', 11, { konum_id: 2 });
    },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '1 adet')] },
  },
  {
    ad: 'K7: parça iki hammaddeden, ikisi de gitti; adet malzeme başına sayılır, toplanmaz (5464 B3)',
    boz(v) { ikiMalzemeli(v, 3); },
    yanan: {},
  },
  {
    ad: 'K7: parça iki hammaddeden, ikincisinin 1 adedi yerinde kaldı',
    boz(v) { ikiMalzemeli(v, 2); },
    yanan: { K7: [b('emir BNZ-3, OP 20, HM-9', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '2 adet')] },
  },
  {
    ad: 'K7: parça iki hammaddeden, yerinde 1 parça vardı, 3 yazıldı 1 gitti; yerindeki de malzeme başına sayılır',
    boz(v) { ikiMalzemeli(v, 1, 1); },
    yanan: {},
  },
  {
    ad: 'K7: ikinci hammadde işe fasondan sonra girer; firmada aranmaz',
    boz(v) {
      fasonaGiden(v, 3, 3, 3);
      ekle(v, 'malzeme_katalog_karti', { no: 9, tur: 'hammadde', stok_kodu: 'HM-9', kayit: 'aktif' });
      ekle(v, 'uretim_emirleri_is_emri', { id: 53, uretim_emri_id: 5, sira: 3, op_no: 30, operasyon_id: 203, tur: 'rota', durum: 'bekliyor', fason_firmasiz: false, kontrol_disi: false, istasyon_id: 3 });
      ekle(v, 'uretim_emirleri_is_emri_bileseni', { id: 4, is_emri_id: 53, malzeme_no: 9, miktar: 1 });
    },
    yanan: {},
  },
  {
    ad: 'K7: 3 parça yerindeydi, 3 yazıldı 1 gitti (4757)',
    boz(v) { fasonaGiden(v, 3, 3, 1); },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '1 adet')] },
  },
  {
    ad: 'K7: 3 parça yerindeydi, 3 yazıldı 2 gitti; taşınan 2 parça yerinde olmayan sayılmaz',
    boz(v) { fasonaGiden(v, 3, 3, 2); },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '2 adet')] },
  },
  {
    ad: 'K7: yerinde 1 parça vardı, 3 yazılıp 1\'i geri alındı; hoş görülen de azalır',
    boz(v) { fasonaGiden(v, 1, 3, 0); ekle(v, 'uretim_emirleri_fason_hareketi', { id: 4, is_emri_id: 52, yon: 'gidis', adet: -1, ters_hareket_id: 3, zaman: SONRA }); },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 2 adet (gönderilen 2, dönen 0, hurda 0)', '0 adet')] },
  },
  {
    ad: 'K7: kalan 2 parça reddedilmişti; fasona gidemezdi',
    boz(v) {
      fasonaGiden(v, 3, 3, 1);
      ekle(v, 'stok_hareketi', { id: 103, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 3, hedef_konum_id: 3, kaynak_statu_id: 3, hedef_statu_id: 3, kaynak_kalite_durumu: S, hedef_kalite_durumu: 'red', miktar: 5, onayli_eksi: false, uretim_emri_id: 5, zaman: ONCE });
      yaz(v, 'stok_bakiye', 11, { kalite_durumu: 'red' });
    },
    yanan: {},
  },
  {
    ad: 'K7: kalan 2 parça öteki kola gidişten sonra ayrıldı; gidişte boştaydı',
    boz(v) { fasonaGiden(v, 3, 3, 1); ekle(v, 'uretim_emri', { id: 6, emir_no: 'BNZ-3/1', malzeme_no: 2, adet: 2, durum: 'planli', ust_emir_id: 5 }); ekle(v, 'stok_rezerve_kaydi', { id: 1, malzeme_id: 1, statu_id: 3, uretim_emri_id: 6, tur: 'ayir', miktar: 5, zaman: SONRA }); },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '1 adet')] },
  },
  {
    ad: 'K7: gönderen kolun kendine ayrılmış 2 parçası yerindeydi',
    boz(v) {
      fasonaGiden(v, 3, 3, 1);
      ekle(v, 'uretim_emri', { id: 6, emir_no: 'BNZ-3/1', malzeme_no: 2, adet: 2, durum: 'planli', ust_emir_id: 5 });
      yaz(v, 'uretim_emirleri_is_emri', 52, { uretim_emri_id: 6 });
      yaz(v, 'stok_hareketi', 102, { uretim_emri_id: 6 });
      ekle(v, 'stok_rezerve_kaydi', { id: 1, malzeme_id: 1, statu_id: 3, uretim_emri_id: 6, tur: 'ayir', miktar: 7.5, zaman: ONCE });
    },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '1 adet')] },
  },
  {
    ad: 'K7: yerinde 2 parça vardı, 3 yazıldı 1 gitti; eksik 1 adet hoş görülür, 2 görülmez',
    boz(v) { fasonaGiden(v, 2, 3, 1); },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '1 adet')] },
  },
  {
    ad: 'K7: 3 yazıldı, firmaya 4 parça gitti',
    boz(v) { fasonaGiden(v, 4, 3, 4); },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '4 adet')] },
  },
  {
    ad: 'K7: kalan 2 parça gidiş anında yoldaki teslime ayrılmıştı',
    boz(v) { fasonaGiden(v, 3, 3, 1); ekle(v, 'stok_teslim', { id: 9, no: 'TS-9', malzeme_id: 1, miktar: 5, statu_id: 3, uretim_emri_id: 5, durum: 'teslim', gonderim: ONCE, kapanis: SONRA }); },
    yanan: {},
  },
  {
    ad: 'K7: teslim gidişten önce kapanmıştı; parça yerindeydi',
    boz(v) { fasonaGiden(v, 3, 3, 1); ekle(v, 'stok_teslim', { id: 9, no: 'TS-9', malzeme_id: 1, miktar: 5, statu_id: 3, uretim_emri_id: 5, durum: 'teslim', gonderim: '2026-01-05T10:00:00Z', kapanis: ONCE }); },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '1 adet')] },
  },
  {
    ad: 'K7: kalan 2 parça başka kola ayrılmıştı',
    boz(v) {
      fasonaGiden(v, 3, 3, 1);
      ekle(v, 'uretim_emri', { id: 6, emir_no: 'BNZ-3/1', malzeme_no: 2, adet: 2, durum: 'planli', ust_emir_id: 5 });
      ekle(v, 'stok_rezerve_kaydi', { id: 1, malzeme_id: 1, statu_id: 3, uretim_emri_id: 6, tur: 'ayir', miktar: 5, zaman: ONCE });
    },
    yanan: {},
  },
  {
    ad: 'K7: kola ayrılan 2 parçanın 1\'i geri verilmişti; o parça yerindeydi',
    boz(v) {
      fasonaGiden(v, 3, 3, 1);
      ekle(v, 'uretim_emri', { id: 6, emir_no: 'BNZ-3/1', malzeme_no: 2, adet: 2, durum: 'planli', ust_emir_id: 5 });
      ekle(v, 'stok_rezerve_kaydi', { id: 1, malzeme_id: 1, statu_id: 3, uretim_emri_id: 6, tur: 'ayir', miktar: 5, zaman: ONCE }, { id: 2, malzeme_id: 1, statu_id: 3, uretim_emri_id: 6, tur: 'kaldir', miktar: 2.5, zaman: ONCE });
    },
    yanan: { K7: [b('emir BNZ-3, OP 20', 'firmada 3 adet (gönderilen 3, dönen 0, hurda 0)', '1 adet')] },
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
    ad: 'K8: kaldırılan sevk kalemi ve geri alınan çıkış sayılmaz',
    boz(v) {
      ekle(v, 'sevkiyat_bekleyen', { id: 3, kaynak: 'urun', yon: 'gidis', uretim_emri_id: 1, malzeme_no: 2, adet: 9, depo_zamani: '2026-01-05T08:00:00Z', kaldirildi: '2026-01-05T09:00:00Z' });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'giris', giris_kaynagi: 'mal_kabul', malzeme_id: 3, hedef_konum_id: 7, hedef_kalite_durumu: S, miktar: 2, onayli_eksi: false },
        { id: 102, tur: 'cikis', cikis_nedeni: 'sevk', malzeme_id: 3, kaynak_konum_id: 7, kaynak_kalite_durumu: S, miktar: 2, onayli_eksi: false },
        { id: 103, tur: 'geri_alma', malzeme_id: 3, hedef_konum_id: 7, hedef_kalite_durumu: S, miktar: 2, onayli_eksi: false, geri_alinan_id: 102 });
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
    ad: 'K9: aynı sevkin ikinci faturası kesildi; ikisi de tek başına doğru (T17)',
    boz(v) { ekle(v, 'finans_belge', { id: 4, belge_no: 'FTR-9', yon: 'gelir', tur: 'fatura', durum: 'acik', siparis_id: 1, sevkiyat_isi_id: 1, para_birimi: 'TRY', tutar: 960.3, kdv_orani: 20, toplam: 1152.36 }); },
    yanan: { K9: [b('sevk #1', 'tek fatura', 'FTR-1, FTR-9; KDV hariç 1920.60')] },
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
    ad: 'K9: iade faturası asıl faturayı aştı',
    boz(v) { yaz(v, 'finans_belge', 3, { tutar: 1000, toplam: 1200 }); },
    yanan: { K9: [b('belge FTR-1', 'iade en çok 1152.36', '1200.00')] },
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
    yanan: { K10: [b('hareket 14, BNZ-URUN, lot L2, 9', 'sevke uygun', 'karar bekleyen parça çıktı')], K23: [b('BNZ-URUN, SEVK, lot L2, 9', 'izinli geçiş', 'sevk: karar bekliyor iken stokta yok, sırada iken stokta yok')] },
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
    ad: 'K10: parça karantina rafından sevk edildi',
    boz(v) { for (const [id, alan] of [[13, 'hedef_konum_id'], [14, 'kaynak_konum_id']] as const) yaz(v, 'stok_hareketi', id, { [alan]: 8 }); },
    yanan: { K10: [b('hareket 14, BNZ-URUN, lot L2, 9', 'sevke uygun', 'karantinadan çıktı')] },
  },
  {
    ad: 'K10: emrine açık uygunsuzluk yazılmış parça sevk edildi; lot yazılmamış',
    boz(v) {
      yaz(v, 'stok_hareketi', 14, { zaman: '2026-01-06T08:00:00Z' });
      const n = ncr('NCR-1', 'Açık', '2026-01-05T08:00:00Z');
      v['kalite_merkezi_belge'] = [{ ...n, govde: { no: 'NCR-1', durum: 'Açık', lot: '', emir: 'BNZ-1' } }];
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
    ad: 'K13: 7 adet sayıldı, stoğa 6 girdi',
    boz(v) {
      yaz(v, 'stok_mal_kabul_satiri', 2, { sayilan_miktar: 7 });
      yaz(v, 'satin_alma_teslim', 2, { miktar: 7 });
    },
    yanan: { K13: [b('mal kabul MK-2 satır 1', 'stok hareketi 7', '6')], K20: [b('sipariş SAS-1', 'en çok 6 adet', '7')] },
  },
  {
    ad: 'K13: 25 boy geldi, 24 boyun kilosu yazıldı',
    boz(v) { yaz(v, 'satin_alma_teslim', 1, { miktar: 25 }); },
    yanan: { K13: [b('mal kabul MK-1 satır 1, BNZ-HAM', '62.5 kg (25 boy x 2.5)', '60')], K20: [b('sipariş SAS-1', 'en çok 24 boy', '25')] },
  },
  {
    ad: 'K3, K11: sevk edilen parçanın taşlama sayımı yok',
    boz(v) { sil(v, 'uretim_sayimi', 7); },
    yanan: {
      K3: [b('emir BNZ-1, OP 30', 'kalan 9 (giren 9, işlenen sağlam 0 + hurda 0 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta 0')],
      K11: [b('emir BNZ-1', 'her operasyonda sağlam sayım', 'OP 30 kaydı yok')],
      K24: [b('emir BNZ-1', 'son operasyonun sağlamı 0', 'ürün kartına giren 9')],
    },
  },
  {
    ad: 'K3, K4, K5, K11: hammadde emre yazılmadan harcandı',
    boz(v) { yaz(v, 'stok_hareketi', 5, { uretim_emri_id: null }); },
    yanan: {
      K3: [b('emir BNZ-1, OP 20', 'kalan 0 (giren 10, işlenen sağlam 9 + hurda 1 + karar bekleyen 0 + red 0 + reworkte 0)', 'stokta -10')],
      K4: [b('emir BNZ-1, OP 10, BNZ-HAM', '25 (10 adet x 2.5)', '0')],
      K5: [b('emir BNZ-1, BNZ-HAM, TORNA, lot L1, statü 1', '0', '-25')],
      K11: [b('emir BNZ-1', 'hammadde çıkışı emre yazılı', 'BNZ-HAM çıkışı yok')],
    },
  },
  {
    ad: 'K13: satış satırı 3 paket x 3 = 9 yerine 10 adet',
    boz(v) { yaz(v, 'siparisler_siparis_satiri', 1, { miktar: 10 }); },
    yanan: { K13: [b('sipariş SIP-1 satır 1', '9 (3 x 3)', '10')] },
  },
  {
    ad: 'K13: boyla alınan hammaddenin kg karşılığı yazılmadı (4828)',
    boz(v) { yaz(v, 'satin_alma_teslim', 1, { stok_miktar: null }); },
    yanan: { K13: [b('mal kabul MK-1 satır 1, BNZ-HAM', '60 kg (24 boy x 2.5)', '24 boy, stok karşılığı yazılmamış')], K20: [b('mal kabul MK-1 satır 1', 'siparişe 60 teslim', '24')] },
  },
  {
    ad: 'K13: fason dönüşü iki harekette girdi, satır sonuncusuna bağlı; toplam tutuyor',
    boz(v) { ikiHareketleDonen(v, 20); },
    yanan: {},
  },
  {
    ad: 'K13: iki harekette giren fason dönüşünden 1 parça fazla sayıldı',
    boz(v) { ikiHareketleDonen(v, 22.5); },
    yanan: { K13: [b('mal kabul MK-3 satır 1', 'stok hareketi 22.5', '20')] },
  },
  {
    ad: 'K13: aynı işlemdeki eksi kapanışı dönüşün hareketi değildir',
    boz(v) { ikiHareketleDonen(v, 20, { aciklama: 'Fason dönüşü · emir BNZ-2 · OP 20 · İlerleyen parça eksiyi kapattı' }); },
    yanan: { K13: [b('mal kabul MK-3 satır 1', 'stok hareketi 20', '15')] },
  },
  {
    ad: 'K13: fason olmayan kabul satırı yalnız kendi hareketiyle karşılaştırılır',
    boz(v) { ikiHareketleDonen(v, 20); yaz(v, 'stok_mal_kabul_satiri', 3, { fason_is_emri_id: null }); },
    yanan: { K13: [b('mal kabul MK-3 satır 1', 'stok hareketi 20', '15')] },
  },
  {
    ad: 'K13: önceki dönüşün hareketi bu dönüşe sayılmaz',
    boz(v) { ikiHareketleDonen(v, 20, { zaman: GIDIS_ANI }); },
    yanan: { K13: [b('mal kabul MK-3 satır 1', 'stok hareketi 20', '15')] },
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
      yaz(v, 'stok_teslim', 2, { ...RAFTAN, durum: 'yolda' });
    },
    yanan: {
      K14: [b('emir BNZ-1, hatalı kaydı 1', 'kalite adımı kapalı (karar hurda)', 'bekliyor'), b('malzeme isteği MI-1, emir BNZ-1', 'kapalı (emir bitti)', 'acik'),
        b('teslim TS-2, emir BNZ-1', 'kapalı (emir bitti)', 'yolda')],
    },
  },
  {
    ad: 'K14: emir kapanırken yoldaki teslime uyarı yazıldı; alınana ya da iptal edilene kadar açık kalır',
    boz(v) { yaz(v, 'stok_teslim', 2, { ...RAFTAN, durum: 'yolda', aciklama: 'Emir kapandı: teslimi alın ya da iptal edin · acele' }); },
    yanan: {},
  },
  {
    ad: 'K14: kapanan emrin kalan parçası sonradan depoya gönderildi',
    boz(v) { yaz(v, 'uretim_emri', 1, { bitis: ONCE }); yaz(v, 'stok_teslim', 2, { ...RAFTAN, durum: 'yolda', gonderim: SONRA }); },
    yanan: {},
  },
  {
    ad: 'K14: emir kapanmadan gönderilen teslim uyarısız yolda kaldı',
    boz(v) { yaz(v, 'uretim_emri', 1, { bitis: SONRA }); yaz(v, 'stok_teslim', 2, { ...RAFTAN, durum: 'yolda', gonderim: ONCE }); },
    yanan: { K14: [b('teslim TS-2, emir BNZ-1', 'kapalı (emir bitti)', 'yolda')] },
  },
  {
    ad: 'K14: firmada kalan parça hurda, 10 = 8 + 2; dönüş satırı yine de bekliyor (4731, T15)',
    boz(v) {
      yaz(v, 'uretim_emirleri_fason_hareketi', 2, { hurda_adet: 2 });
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
    yanan: { K15: [b('BNZ-HAM, KABUL, lot L1 -> RAF, 60', 'karar_bekliyor', 'serbest')], K23: [b('BNZ-HAM, KABUL, lot L1, 60', 'izinli geçiş', 'elle: karar bekliyor iken serbest')] },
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
      K23: [b('BNZ-HAM, TORNA, lot L1, 5', 'izinli geçiş', 'elle, geri dönüş: serbest iken karar bekliyor')],
    },
  },
  {
    ad: 'K15: fason parçası karantinadan karar olmadan serbest çıktı',
    boz(v) { yaz(v, 'stok_hareketi', 19, { aciklama: 'Teslim TS-9' }); },
    yanan: { K15: [b('BNZ-HAM, KARANTINA, lot L1, statü 4 -> RAF, 20', 'karar_bekliyor', 'serbest')] },
  },
  {
    ad: 'K15: karar açıklaması fason olmayan adımın hareketinde istisna değildir',
    boz(v) { yaz(v, 'stok_hareketi', 19, { is_emri_id: 43 }); },
    yanan: { K15: [b('BNZ-HAM, KARANTINA, lot L1, statü 4 -> RAF, 20', 'karar_bekliyor', 'serbest')] },
  },
  {
    ad: 'K15: karar açıklamalı hareket karantinadan değil istasyondan çıktı',
    boz(v) {
      yaz(v, 'stok_hareketi', 18, { hedef_konum_id: 5 });
      yaz(v, 'stok_hareketi', 19, { kaynak_konum_id: 5 });
    },
    yanan: { K15: [b('BNZ-HAM, TASLAMA, lot L1, statü 4 -> RAF, 20', 'karar_bekliyor', 'serbest')] },
  },
  {
    ad: 'K15: fasondan red dönen parça karar açıklamasıyla serbest çıktı',
    boz(v) {
      yaz(v, 'stok_hareketi', 18, { hedef_kalite_durumu: 'red' });
      yaz(v, 'stok_hareketi', 19, { kaynak_kalite_durumu: 'red' });
    },
    yanan: { K15: [b('BNZ-HAM, KARANTINA, lot L1, statü 4 -> RAF, 20', 'red', 'serbest')] },
  },
  {
    ad: 'K15: red parça taşınırken yeniden karar bekler oldu',
    boz(v) {
      ekle(v, 'stok_hareketi', { id: 101, tur: 'giris', giris_kaynagi: 'mal_kabul', malzeme_id: 1, parti_id: 1, hedef_konum_id: 1, hedef_kalite_durumu: 'red', miktar: 1, onayli_eksi: false },
        { id: 102, tur: 'transfer', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 1, hedef_konum_id: 2, kaynak_kalite_durumu: 'red', hedef_kalite_durumu: 'karar_bekliyor', miktar: 1, onayli_eksi: false });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 2, parti_id: 1, kalite_durumu: 'karar_bekliyor', miktar: 1 });
    },
    yanan: { K15: [b('BNZ-HAM, KABUL, lot L1 -> RAF, 1', 'red', 'karar_bekliyor')] },
  },
  {
    ad: 'K15: lotsuz şartlı parça lotuna kavuştu, şartlı döndü',
    boz(v) { lotunaKavusan(v); },
    yanan: {},
  },
  {
    ad: 'K15: şartlı parça lotuna kavuşurken serbest döndü',
    boz(v) { lotunaKavusan(v, { hedef_kalite_durumu: S }); },
    yanan: { K15: [b('BNZ-HAM, FREZE, statü 1 -> TORNA, 2.5', 'sartli', 'serbest')] },
  },
  {
    ad: 'K15: 2,5 kg şartlı gitti, lotuyla 1 kg döndü',
    boz(v) { lotunaKavusan(v, { miktar: 1 }); yaz(v, 'stok_bakiye', 11, { miktar: 1 }); ekle(v, 'stok_bakiye', { id: 12, malzeme_id: 1, konum_id: 3, parti_id: 1, kalite_durumu: S, miktar: 1.5 }); },
    yanan: { K15: [b('BNZ-HAM, FREZE, statü 1 -> TORNA, 2.5', 'sartli', 'serbest')] },
  },
  {
    ad: 'K15: şartlı parça serbest taşındı, lotlu hareket başka işlemin',
    boz(v) { lotunaKavusan(v, { zaman: '2026-01-05T14:00:00Z' }); },
    yanan: { K15: [b('BNZ-HAM, FREZE, statü 1 -> TORNA, 2.5', 'sartli', 'serbest')] },
  },
  {
    ad: 'K15: iki şartlı parça serbest çıktı, biri lotuyla döndü',
    boz(v) {
      lotunaKavusan(v, { id: 107 });
      const ortak = { tur: 'transfer', malzeme_id: 1, miktar: 2.5, onayli_eksi: false };
      ekle(v, 'stok_hareketi', { ...ortak, id: 105, onayli_eksi: true, kaynak_konum_id: 3, hedef_konum_id: 4, hedef_statu_id: 1, kaynak_kalite_durumu: S, hedef_kalite_durumu: 'sartli', zaman: ONCE },
        { ...ortak, id: 106, kaynak_konum_id: 4, hedef_konum_id: 3, kaynak_statu_id: 1, kaynak_kalite_durumu: 'sartli', hedef_kalite_durumu: S, zaman: SONRA });
    },
    yanan: { K15: [b('BNZ-HAM, FREZE, statü 1 -> TORNA, 2.5', 'sartli', 'serbest')] },
  },
  {
    ad: 'K16: taşıma geri alınırken malzeme yarı mamule döndü',
    boz(v) {
      yaz(v, 'stok_hareketi', 22, { hedef_statu_id: 1 });
      yaz(v, 'stok_bakiye', 1, { miktar: 5 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 2, parti_id: 1, statu_id: 1, kalite_durumu: S, miktar: 5 });
    },
    yanan: { K16: [b('hareket 22 (geri alınan 21)', 'hareketin tersi', 'statü ters değil')] },
  },
  {
    ad: 'K16: geri alınan malzeme eski rafına değil kabule döndü',
    boz(v) {
      yaz(v, 'stok_hareketi', 22, { hedef_konum_id: 1 });
      yaz(v, 'stok_bakiye', 1, { miktar: 5 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 1, konum_id: 1, parti_id: 1, kalite_durumu: S, miktar: 5 });
    },
    yanan: { K16: [b('hareket 22 (geri alınan 21)', 'hareketin tersi', 'konum ters değil')] },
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
    ad: 'K18: düzeltme ödeme planını sildi, yenisi kurulmadı (4853, T21)',
    boz(v) { v['finans_siparis_odemesi']?.splice(0); },
    yanan: { K18: [b('sipariş SAS-1', 'ödeme planı', 'yok')] },
  },
  {
    ad: 'K18: kayıtlı olmayan tedarikçinin siparişi plansız kalır (T21)',
    boz(v) {
      const siparis = { talep_id: '00000000-0000-4000-8000-000000000011', teklif_id: '00000000-0000-4000-8000-000000000012' };
      const kalem_id = '00000000-0000-4000-8000-000000000013';
      ekle(v, 'satin_alma_talep', { id: siparis.talep_id, durum: 'teslim_alindi' });
      ekle(v, 'satin_alma_teklif', { talep_id: siparis.talep_id, id: siparis.teklif_id, iskonto_yuzdesi: 0, nakliye: 0, diger_masraf: 0, nakliye_dahil: true, vade_gun: 30, firma_id: null });
      ekle(v, 'satin_alma_teklif_satiri', { ...siparis, kalem_id, birim_fiyat: 10 });
      ekle(v, 'satin_alma_siparis', { id: 2, ...siparis, siparis_no: 'SAS-2', kdv_orani: 20, vade_baslangici: 'teslim' });
      ekle(v, 'satin_alma_siparis_satiri', { id: 3, miktar: 4, birim: 'adet', ...siparis, kalem_id });
      ekle(v, 'satin_alma_teslim', { id: 3, siparis_satiri_id: 3, mal_kabul_satiri_id: null, miktar: 4, stok_miktar: null, zaman: '2026-01-05T08:00:00Z' });
    },
    yanan: {},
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
    boz(v) {
      yaz(v, 'uretim_emirleri_is_emri', 42, { durum: 'bekliyor' });
      ekle(v, 'plan_yerlesimi', { id: 3, is_emri_id: 42, makine_id: 1, baslangic: '2026-01-06T11:00:00Z', bitis: '2026-01-06T13:00:00Z' });
    },
    yanan: { K19: [b('makine BNZ-MAK-1', 'canlı planda aynı anda tek iş', 'BNZ-2 OP 20 ve BNZ-2 OP 30')] },
  },
  {
    ad: 'K19: çalışan iş planladığından önce ilerledi, sıradaki iş onun eski saatine alındı',
    boz(v) { ekle(v, 'plan_yerlesimi', { id: 3, is_emri_id: 42, makine_id: 1, baslangic: '2026-01-06T11:00:00Z', bitis: '2026-01-06T13:00:00Z' }); },
    yanan: {},
  },
  {
    ad: 'K19: planlamacı çalışan işi ileriye sıraladı, aynı saate başka iş kondu',
    boz(v) { ekle(v, 'plan_yerlesimi', { id: 3, is_emri_id: 42, makine_id: 1, baslangic: '2126-01-06T11:00:00Z', bitis: '2126-01-06T13:00:00Z' }); yaz(v, 'plan_yerlesimi', 2, { baslangic: '2126-01-06T12:00:00Z', bitis: '2126-01-06T14:00:00Z' }); },
    yanan: { K19: [b('makine BNZ-MAK-1', 'canlı planda aynı anda tek iş', 'BNZ-2 OP 20 ve BNZ-2 OP 30')] },
  },
  {
    ad: 'K19: bir makinede iki iş aynı anda çalıştı (T22)',
    boz(v) { yaz(v, 'uretim_emirleri_makine_kullanimi', 3, { makine_id: 1 }); },
    yanan: { K19: [b('makine BNZ-MAK-1', 'aynı anda tek kullanım', 'BNZ-2 ve BNZ-1')] },
  },
  {
    ad: 'K22: istek 20 karşılandı yazıldı, istasyon 15 aldı',
    boz(v) { yaz(v, 'stok_teslim', 3, { alinan: 15 }); },
    yanan: { K22: [b('istek MI-3', 'karşılanan 15', '20')] },
  },
  {
    ad: 'K22: gönderilenin hepsi alındı, istek açık kaldı',
    boz(v) { yaz(v, 'stok_teslim', 4, { durum: 'teslim', alinan: 2 }); },
    yanan: { K22: [b('istek MI-4', 'gönderilenin hepsi alındı, istek kapanır', 'hazirlaniyor')] },
  },
  {
    ad: 'K22: eksik alınan isteğin kalanı açılmadı',
    boz(v) { yaz(v, 'stok_malzeme_istegi', 4, { kaynak_kimligi: 'i4' }); },
    yanan: { K22: [b('istek MI-3', 'kalan 2 tek istekle açılır', '0 istek, toplam 0')] },
  },
  {
    ad: 'K22: eksik alınan isteğin kalanı iki kez açıldı',
    boz(v) { ekle(v, 'stok_malzeme_istegi', { id: 5, no: 'MI-5', malzeme_id: 4, miktar: 2, durum: 'acik', kaynak_kimligi: 'i5~k3' }); },
    yanan: { K22: [b('istek MI-3', 'kalan 2 tek istekle açılır', '2 istek, toplam 4')] },
  },
  {
    ad: 'K22: aynı isteği iki depocu ayrı ayrı gönderdi',
    boz(v) { ikinciGonderim(v, '2026-01-07T08:00:01Z'); },
    yanan: { K22: [b('istek MI-4', 'gönderilen istenene varınca yenisi çıkmaz: istenen 2', 'son gönderimden önce 2 gitmiş')] },
  },
  {
    ad: 'depocu aynı isteğe arabasındaki iki lotu birlikte gönderdi; fazlası notlanır, ihlal değildir (1413)',
    boz(v) { ikinciGonderim(v, '2026-01-07T08:00:00Z'); },
    yanan: {},
  },
  {
    ad: 'K22: isteğin tamamı gittikten sonra bir parça daha gönderildi',
    boz(v) { ikinciGonderim(v, '2026-01-07T08:00:01Z'); yaz(v, 'stok_teslim', 5, { miktar: 1 }); },
    yanan: { K22: [b('istek MI-4', 'gönderilen istenene varınca yenisi çıkmaz: istenen 2', 'son gönderimden önce 2 gitmiş')] },
  },
  {
    ad: 'K22: istek tek seferde fazlasıyla gönderildi; emri biten isteğin kalanı aranmaz',
    boz(v) {
      yaz(v, 'stok_teslim', 4, { miktar: 6 });
      ekle(v, 'stok_malzeme_istegi', { id: 5, no: 'MI-5', malzeme_id: 4, miktar: 5, uretim_emri_id: 1, durum: 'teslim', karsilanan: 3, kaynak_kimligi: 'i5' });
      ekle(v, 'stok_teslim', { id: 5, no: 'TS-5', malzeme_id: 4, miktar: 3, alinan: 3, istek_id: 5, uretim_emri_id: 1, durum: 'teslim' });
      yaz(v, 'uretim_emri', 1, { bitis: ONCE });
    },
    yanan: {},
  },
  {
    ad: 'K22: yoldaki parça gözünde yok, gözdeki ikinci kez gönderilmiş',
    boz(v) { yaz(v, 'stok_teslim', 4, { miktar: 7 }); },
    yanan: { K22: [b('BNZ-SARF, RAF', 'yoldaki 7 yerinde durur', '6')] },
  },
  {
    ad: 'lotsuz parça yoldayken aynı iş 2 sini saydı; teslim alınınca yerine döner, ihlal değildir (5252)',
    boz(v) { yoldaykenSayilan(v, 4, '2026-01-07T09:00:00Z'); },
    yanan: {},
  },
  {
    ad: 'K22: yoldaki parçadan başka iş 2 saydı',
    boz(v) { yoldaykenSayilan(v, 1, '2026-01-07T09:00:00Z'); },
    yanan: { K22: [b('BNZ-SARF, RAF', 'yoldaki 6 yerinde durur', '4')] },
  },
  {
    ad: 'K22: aynı işin sayımı yola çıkmadan öncedir, yoldakini azaltmaz',
    boz(v) { yoldaykenSayilan(v, 4, '2026-01-07T07:00:00Z'); },
    yanan: { K22: [b('BNZ-SARF, RAF', 'yoldaki 6 yerinde durur', '4')] },
  },
  {
    ad: 'K22: yoldayken 1 sayıldı, satırdan 2 eksildi',
    boz(v) { yoldaykenSayilan(v, 4, '2026-01-07T09:00:00Z', { miktar: 1 }); },
    yanan: { K2: [b('BNZ-SARF, RAF, serbest', 'hareketlerin toplamı 5.000', 'bakiye 4.000')], K22: [b('BNZ-SARF, RAF', 'yoldaki 6, yoldayken sayılan 1 dışında yerinde durur', '4')] },
  },
  {
    ad: 'K22: yoldayken sayılan 2 geri alındı, satır yine 2 eksik',
    boz(v) {
      yoldaykenSayilan(v, 4, '2026-01-07T09:00:00Z');
      ekle(v, 'stok_hareketi', { id: 102, tur: 'geri_alma', geri_alinan_id: 101, malzeme_id: 4, hedef_konum_id: 2, hedef_kalite_durumu: S, miktar: 2, onayli_eksi: false, uretim_emri_id: 4, zaman: '2026-01-07T10:00:00Z' });
    },
    yanan: { K2: [b('BNZ-SARF, RAF, serbest', 'hareketlerin toplamı 6.000', 'bakiye 4.000')], K22: [b('BNZ-SARF, RAF', 'yoldaki 6 yerinde durur', '4')] },
  },
  {
    ad: 'K22: yoldayken sayılan 2 nin yerine başka yerden 2 getirildi, satır yine 2 eksik',
    boz(v) {
      yoldaykenSayilan(v, 4, '2026-01-07T09:00:00Z');
      ekle(v, 'stok_hareketi', { id: 102, tur: 'transfer', malzeme_id: 4, kaynak_konum_id: 3, hedef_konum_id: 2, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, miktar: 2, onayli_eksi: false, uretim_emri_id: 4,
        zaman: '2026-01-07T10:00:00Z', aciklama: 'Teslim TS-8 eksiyi kapattı' });
      ekle(v, 'stok_hareketi', { id: 103, tur: 'giris', giris_kaynagi: 'sayim', malzeme_id: 4, hedef_konum_id: 3, hedef_kalite_durumu: S, miktar: 2, onayli_eksi: false, uretim_emri_id: 4, zaman: '2026-01-07T08:30:00Z' });
    },
    yanan: { K2: [b('BNZ-SARF, RAF, serbest', 'hareketlerin toplamı 6.000', 'bakiye 4.000')], K22: [b('BNZ-SARF, RAF', 'yoldaki 6 yerinde durur', '4')] },
  },
  {
    ad: 'K22: lotlu parça yoldayken aynı iş 2,5 sini saydı; lotlu satırda yerine dönmez',
    boz(v) {
      yaz(v, 'stok_teslim', 4, { malzeme_id: 1, parti_id: 1, miktar: 10, uretim_emri_id: 4, istek_id: null, gonderim: '2026-01-07T08:00:00Z' });
      yaz(v, 'stok_malzeme_istegi', 4, { durum: 'acik' });
      yaz(v, 'stok_bakiye', 1, { miktar: 7.5 });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'cikis', cikis_nedeni: 'uretime_sarf', malzeme_id: 1, parti_id: 1, kaynak_konum_id: 2, kaynak_kalite_durumu: S, miktar: 2.5, onayli_eksi: false, uretim_emri_id: 4, zaman: '2026-01-07T09:00:00Z' });
    },
    yanan: { K22: [b('BNZ-HAM, RAF, lot L1', 'yoldaki 10 yerinde durur', '7.5')] },
  },
  {
    ad: 'lotsuz parça yoldayken başka iş, parçası gelmeden 2 sini uyarıyı geçerek aynı satırdan saydı; gelince kapanır, ihlal değildir (5490)',
    boz(v) { gelmedenSayilan(v, { sayan: 5, sayilan: 2, onayli: 2, yolda: 6 }); },
    yanan: {},
  },
  {
    ad: 'iş 1 parçası geri yoldayken 8 saydı, 2 si uyarı geçilerek; satırın eksisini K1 söyler, yoldaki parça için ayrıca ihlal yoktur (5490)',
    boz(v) { gelmedenSayilan(v, { sayan: 4, sayilan: 8, onayli: 2, yolda: 1 }); },
    yanan: { K1: [b('BNZ-HAM, RAF, statü 5, serbest', '0 ya da fazlası', '-2.000')] },
  },
  {
    ad: 'K22: yoldaki yarı mamulden başka iş 2 saydı, uyarı geçilmedi',
    boz(v) { gelmedenSayilan(v, { sayan: 5, sayilan: 2, onayli: 0, yolda: 6 }); },
    yanan: { K22: [b('BNZ-HAM, RAF, statü 5', 'yoldaki 6 yerinde durur', '4')] },
  },
  {
    ad: 'K22: başka iş 2 saydı, uyarı yalnız 1 i için geçildi',
    boz(v) { gelmedenSayilan(v, { sayan: 5, sayilan: 2, onayli: 1, yolda: 6 }); },
    yanan: { K22: [b('BNZ-HAM, RAF, statü 5', 'yoldaki 6, parçası gelmeden sayılan 1 dışında yerinde durur', '4')] },
  },
  {
    ad: 'K22: başka iş parçası gelmeden 2 saydı, satırdan 3 eksildi',
    boz(v) { gelmedenSayilan(v, { sayan: 5, sayilan: 2, onayli: 2, yolda: 6, bakiye: 3 }); },
    yanan: { K2: [b('BNZ-HAM, RAF, statü 5, serbest', 'hareketlerin toplamı 4.000', 'bakiye 3.000')], K22: [b('BNZ-HAM, RAF, statü 5', 'yoldaki 6, parçası gelmeden sayılan 2 dışında yerinde durur', '3')] },
  },
  {
    ad: 'K22: iş 1 parçası geri yoldayken uyarı geçilmeden 8 saydı',
    boz(v) { gelmedenSayilan(v, { sayan: 4, sayilan: 8, onayli: 0, yolda: 1 }); },
    yanan: { K1: [b('BNZ-HAM, RAF, statü 5, serbest', '0 ya da fazlası', '-2.000')], K22: [b('BNZ-HAM, RAF, statü 5', 'yoldaki 1, yoldayken sayılan 1 dışında yerinde durur', '-2')] },
  },
  {
    ad: 'K22: başka işin uyarıyı geçerek saydığı 2 geri alındı, satır yine 2 eksik',
    boz(v) {
      gelmedenSayilan(v, { sayan: 5, sayilan: 2, onayli: 2, yolda: 6 });
      ekle(v, 'stok_hareketi', { id: 104, tur: 'geri_alma', geri_alinan_id: 103, malzeme_id: 1, hedef_konum_id: 2, hedef_statu_id: 5, hedef_kalite_durumu: S, miktar: 2, onayli_eksi: false, uretim_emri_id: 5, zaman: '2026-01-07T10:00:00Z' });
    },
    yanan: { K2: [b('BNZ-HAM, RAF, statü 5, serbest', 'hareketlerin toplamı 6.000', 'bakiye 4.000')], K22: [b('BNZ-HAM, RAF, statü 5', 'yoldaki 6 yerinde durur', '4')] },
  },
  {
    ad: 'K22: işlere ayrılan hammadde eldekinden fazla',
    boz(v) { ekle(v, 'stok_rezerve', { id: 2, malzeme_id: 4, uretim_emri_id: 4, miktar: 11 }); },
    yanan: { K22: [b('BNZ-SARF', 'ayrılan 12 eldekini aşmaz', '6')] },
  },
  {
    ad: 'K21: kasadan içindekinden fazla para çıktı',
    boz(v) { yaz(v, 'finans_virman', 1, { tutar: 500 }); },
    yanan: { K21: [b('hesap BNZ kasa', 'kasa en az 0', '-10.00')] },
  },
  {
    ad: 'K21: karşılıksız çekin tahsilatı iptal edilmedi',
    boz(v) { yaz(v, 'finans_cek', 1, { durum: 'karsiliksiz' }); },
    yanan: { K21: [b('çek BNZ-C1', 'karsiliksiz: 0 ödeme, 0 ciro, tutarı çekle aynı', '1 ödeme, 0 ciro')] },
  },
  {
    ad: 'K21: cirosu geri alınan çekin ciro ödemesi yaşıyor',
    boz(v) { yaz(v, 'finans_cek', 2, { durum: 'portfoy' }); },
    yanan: { K21: [b('çek BNZ-C2', 'portfoy: 1 ödeme, 0 ciro, tutarı çekle aynı', '1 ödeme, 1 ciro')] },
  },
  {
    ad: 'K21: kilitli aya sonradan virman yazıldı',
    boz(v) { yaz(v, 'finans_virman', 1, { tarih: '2025-12-20' }); },
    yanan: { K21: [b('virman #1', '2025-12 kilitli, kayıt değişmez', 'kilitten sonra yazıldı')] },
  },
  {
    ad: 'K21: aynı güne bölünen iki ödeme birlikte eşiği aştı, onay yok',
    boz(v) { yaz(v, 'finans_odeme', 5, { tutar_tl: 950, tarih: '2026-01-05' }); },
    yanan: { K21: [b('firma #2, 2026-01-05', '1000.00 ve üstü ikinci kişinin onayıyla', '1060.00, kullanılmış onay yok')] },
  },
  {
    ad: 'K21: aynı ödeme onaylı talebin uygulanmasıyla yazıldı; kilitten önce yazılan Aralık kaydı durur',
    boz(v) {
      yaz(v, 'finans_odeme', 5, { tutar_tl: 950, tarih: '2026-01-05' });
      ekle(v, 'finans_onay', { id: 1, tur: 'odeme', durum: 'kullanildi', kullanim_zamani: '2026-01-05T09:00:00Z' });
      yaz(v, 'finans_virman', 1, { tarih: '2025-12-20', olusturma: '2025-12-20T09:00:00Z' });
    },
    yanan: {},
  },
  {
    ad: 'K21: onaylı ödemeden sonra aynı güne onaysız ödeme yazıldı',
    boz(v) {
      yaz(v, 'finans_odeme', 5, { tutar_tl: 950, tarih: '2026-01-05', olusturma: '2026-01-05T09:30:00Z' });
      ekle(v, 'finans_onay', { id: 1, tur: 'odeme', durum: 'kullanildi', kullanim_zamani: '2026-01-05T09:30:00Z' });
      yaz(v, 'finans_odeme', 2, { olusturma: '2026-01-05T09:40:00Z' });
    },
    yanan: { K21: [b('firma #2, 2026-01-05', '1000.00 ve üstü ikinci kişinin onayıyla', '1060.00, kullanılmış onay yok')] },
  },
  {
    ad: 'K21: kasaya tahsil edilen çek kasadan çıkanı karşılar',
    boz(v) { yaz(v, 'finans_virman', 1, { tutar: 500 }); yaz(v, 'finans_cek', 1, { durum: 'tahsil', sonuc_hesap_id: 1 }); },
    yanan: {},
  },
  {
    ad: 'K21: çekin ödemesi çekin tutarından farklı',
    boz(v) { yaz(v, 'finans_cek', 1, { tutar: 390 }); },
    yanan: { K21: [b('çek BNZ-C1', 'portfoy: 1 ödeme, 0 ciro, tutarı çekle aynı', '1 ödeme, 0 ciro, tutarı farklı')] },
  },
  {
    ad: 'K20: 60 kg gelen lotun giriş kontrolünde 50 kabul, 5 hatalı yazıldı',
    boz(v) { yaz(v, 'kalite_merkezi_giris_karari', 1, { kabul_miktar: 50, hatali_miktar: 5 }); },
    yanan: { K20: [b('mal kabul MK-1 satır 1', 'giriş kontrolünde 60', '50 kabul, 5 hatalı')] },
  },
  {
    ad: 'K20: 5 kg reddedildi, yenisi bekleniyor; ne stoktan çıktı ne siparişten düştü (4829)',
    boz(v) {
      yaz(v, 'kalite_merkezi_giris_karari', 1, { kabul_miktar: 55, hatali_miktar: 5 });
      ekle(v, 'kalite_merkezi_giris_karari', { id: 2, mal_kabul_satiri_id: 1, asama: 'karar', karar: 'red', yenisi_beklenir: true });
    },
    yanan: { K20: [b('lot L1', 'tedarikçiye iade 5', '0'), b('mal kabul MK-1 satır 1', 'siparişten iade 5', '0')] },
  },
  {
    ad: 'K20: 6 adet gelen malın teslimi siparişe iki kayıtta 7 yazıldı',
    boz(v) {
      yaz(v, 'satin_alma_siparis_satiri', 2, { miktar: 7 });
      yaz(v, 'finans_siparis_odemesi', 1, { tutar: 1482 });
      yaz(v, 'satin_alma_teslim', 2, { miktar: 3 });
      ekle(v, 'satin_alma_teslim', { id: 3, siparis_satiri_id: 2, mal_kabul_satiri_id: 2, miktar: 4, zaman: '2026-01-05T08:00:00Z' });
    },
    yanan: { K20: [b('mal kabul MK-2 satır 1', 'siparişe 6 teslim', '7')] },
  },
  {
    ad: 'K20: sipariş 4, gelen 6, fazlayı kimse onaylamadı (4820)',
    boz(v) { yaz(v, 'satin_alma_siparis_satiri', 2, { miktar: 4 }); yaz(v, 'finans_siparis_odemesi', 1, { tutar: 1464 }); },
    yanan: { K20: [b('sipariş SAS-1', 'en çok 4 adet', '6')] },
  },
  {
    ad: 'K20: sipariş 4, gelen 6, fazla 2 onaylı (4820)',
    boz(v) { yaz(v, 'satin_alma_siparis_satiri', 2, { miktar: 4 }); yaz(v, 'finans_siparis_odemesi', 1, { tutar: 1464 }); ekle(v, 'satin_alma_fazla_kabulu', { id: 1, siparis_satiri_id: 2, siparis_miktari: 4, fazla: 2, kaynak: 'kabul-onayi' }); },
    yanan: {},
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
    yanan: { K12: [b('sipariş SIP-1 satır 1 sevk edilen', 'kayıtta 9', 'sunucuda 3'), b('sipariş SIP-1 satır 2 sevk edilen', 'kayıtta 6', 'sunucuda null')] },
  },
  {
    ad: 'K12: 9 parça sevk edilmiş, sunucu sevk sayısını söylemiyor (4726)',
    boz: () => undefined,
    cevap(c) { cevapYaz(c, '/api/akis/siparis-asamalari', 'asamalar', 0, { kalemler: [{ satirId: 1, sevkEdilen: null }, { satirId: 2, sevkEdilen: 6 }] }); },
    yanan: { K12: [b('sipariş SIP-1 satır 1 sevk edilen', 'kayıtta 9', 'sunucuda null')] },
  },
  {
    ad: 'K12: sunucu kaydı olmayan belgeyi ve hareketi olmayan kartın stoğunu söylüyor (T19)',
    boz: () => undefined,
    cevap(c) {
      c['/api/finans/belgeler']?.['satirlar']?.push({ id: 77, kapanan: '0.00', kalan: '5.00' });
      c['/api/stok/malzemeler']?.['satirlar']?.push({ malzemeId: 77, toplam: '4.000' });
    },
    yanan: { K12: [b('stok kart 77', 'kayıtta hareket yok', 'sunucuda 4.000'), b('belge #77', 'kayıtta yok', 'sunucuda var')] },
  },
  {
    ad: 'K12: firmanın kendi aldığı 3 adedin sevkiyat işi yoktur, sevk sayılır (Z13)',
    boz(v) {
      ekle(v, 'siparisler_siparis', { id: 2, no: 'SIP-2', para_birimi: 'TRY', durum: 'onayli' });
      ekle(v, 'siparisler_siparis_satiri', { id: 3, siparis_id: 2, sira: 1, malzeme_no: 3, miktar: 3, birim_fiyat: 10 });
      ekle(v, 'sevkiyat_bekleyen', { id: 3, kaynak: 'siparis', yon: 'gidis', malzeme_no: 3, adet: 3, depo_zamani: '2026-01-06T08:00:00Z', satis_siparis_satiri_id: 3 });
      ekle(v, 'stok_hareketi', { id: 101, tur: 'giris', giris_kaynagi: 'uretim', malzeme_id: 3, hedef_konum_id: 7, hedef_kalite_durumu: S, miktar: 3, onayli_eksi: false },
        { id: 102, tur: 'cikis', cikis_nedeni: 'sevk', malzeme_id: 3, kaynak_konum_id: 7, kaynak_kalite_durumu: S, miktar: 3, onayli_eksi: false });
    },
    cevap(c) { c['/api/akis/siparis-asamalari']?.['asamalar']?.push({ kalemler: [{ satirId: 3, sevkEdilen: 3 }] }); },
    yanan: {},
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
    boz: reddedilenKaldi,
    cevap(c) {
      cevapYaz(c, '/api/oee', 'makineler', 1, { hurda: 0, red: 1 });
      cevapYaz(c, '/api/stok/malzemeler', 'satirlar', 0, { toplam: '35.000' });
    },
    yanan: {},
  },
  {
    ad: 'K17: kalite adımının sayımı, parça işlemeyen istasyona ve makineye yazıldı (4830)',
    boz(v) { ekle(v, 'makine', { id: 3, kod: 'BNZ-MAK-3' }); },
    cevap(c) {
      c['/api/oee']?.['makineler']?.push({ id: 3, saglam: 2, hurda: 0, red: 0, vardiyaDisi: { saglam: 0, hurda: 0, red: 0 } });
      c['/api/oee/rapor']?.['istasyonlar']?.push({ kod: 'IST-KALITE', saglam: 2, hurda: 1, red: 0 });
    },
    yanan: { K17: [b('OEE BNZ-MAK-3', 'sağlam 0', '2'), b('rapor IST-KALITE', 'sağlam 0', '2'), b('rapor IST-KALITE', 'hurda 0', '1')] },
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
  ...([[null, 'red', S, 'elle: red iken serbest'], ['sevk', 'sartli', S, 'sevk: şartlı iken serbest'], ['terminal', 'karar_bekliyor', S, 'terminal: karar bekliyor iken serbest'],
    ['emir', 'red', 'sartli', 'iş emri: red iken şartlı']] as const).map(([akis, eski, yeni, gelen]): SinavDurumu => ({
    ad: `K23: raftaki parça yerinde ${eski} iken ${yeni} oldu, yazan ${akis ?? 'elle'}`,
    boz(v) { yerindeDegisen(v, akis, eski, yeni); },
    yanan: { K23: [b('BNZ-HAM, RAF, lot L1, 1', 'izinli geçiş', gelen)] },
  })),
  {
    ad: 'K23: aynı parçayı kalite kararı serbest bıraktı',
    boz(v) { yerindeDegisen(v, 'kalite', 'red', S); },
    yanan: {},
  },
  {
    ad: 'K23: akışı bilinmeyen eski kayıt (açılış fişi) listelenmez',
    boz(v) { yerindeDegisen(v, null, 'red', S, true); },
    yanan: {},
  },
  {
    ad: 'K23: sayım azalınca parça geldiği hâle döndü',
    boz(v) { geriCevrilen(v, 1); },
    yanan: {},
  },
  {
    ad: 'K23: 1 kg karar bekledi, 3 kg serbest döndü',
    boz(v) {
      geriCevrilen(v, 3);
      fisli(v, null, [{ id: 103, tur: 'giris', giris_kaynagi: 'mal_kabul', hedef_konum_id: 2, hedef_kalite_durumu: 'karar_bekliyor', miktar: 2 }]);
      yaz(v, 'stok_bakiye', 1, { miktar: 12 });
    },
    yanan: { K23: [b('BNZ-HAM, RAF, lot L1, 2', 'izinli geçiş', 'terminal: karar bekliyor iken serbest')] },
  },
  {
    ad: 'K23: hatalıya şartlı ayrılan parça şartlı döndü',
    boz(v) { hatalidanDonen(v, 'sartli'); },
    yanan: {},
  },
  {
    ad: 'K23: hatalıya şartlı ayrılan parça serbest döndü',
    boz(v) { hatalidanDonen(v, S); },
    yanan: { K23: [b('BNZ-HAM, RAF, lot L1-H, 1', 'izinli geçiş', 'hatalı parça ayırma, geri dönüş: karar bekliyor iken serbest')] },
  },
  {
    ad: 'K23: hurda yerindeki parça rafa döndü',
    boz(v) {
      ekle(v, 'stok_konum', { id: 10, kod: 'HURDA', tur: 'hurda' });
      fisli(v, null, [{ id: 101, kaynak_konum_id: 2, hedef_konum_id: 10, kaynak_kalite_durumu: S, hedef_kalite_durumu: S }]);
      fisli(v, null, [{ id: 102, kaynak_konum_id: 10, hedef_konum_id: 2, kaynak_kalite_durumu: S, hedef_kalite_durumu: S }]);
    },
    yanan: { K23: [b('BNZ-HAM, HURDA, lot L1, 1', 'izinli geçiş', 'elle: hurdada iken sırada')] },
  },
  {
    ad: 'K24: biten işin 9 ürününden 7 tanesi ürün kartına girdi',
    boz(v) { for (const id of [12, 13, 14]) yaz(v, 'stok_hareketi', id, { miktar: 7 }); },
    yanan: { K8: [b('emir BNZ-1, BNZ-URUN', 'sevk kaleminde 9', 'depodan çıkan 7')], K24: [b('emir BNZ-1', 'son operasyonun sağlamı 9', 'ürün kartına giren 7')] },
  },
  {
    ad: 'K24: ürün iki kez girdi; geri alınan giriş sayılmaz',
    boz(v) {
      const giris = (id: number): OrnekSatir => ({ id, tur: 'giris', giris_kaynagi: 'uretim', malzeme_id: 2, parti_id: 2, hedef_konum_id: 7, hedef_kalite_durumu: S, miktar: 9, onayli_eksi: false, uretim_emri_id: 1 });
      ekle(v, 'stok_hareketi', giris(101), giris(102), { id: 103, tur: 'geri_alma', malzeme_id: 2, parti_id: 2, kaynak_konum_id: 7, kaynak_kalite_durumu: S, miktar: 9, onayli_eksi: false, geri_alinan_id: 102 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 2, konum_id: 7, parti_id: 2, kalite_durumu: S, miktar: 9 });
    },
    yanan: { K24: [b('emir BNZ-1', 'son operasyonun sağlamı 9', 'ürün kartına giren 18')] },
  },
  {
    ad: 'K24: lotla yürüyen işin bütün hareketleri lotlu',
    boz(v) { lotluIs(v); },
    yanan: {}, not: kopma(),
  },
  {
    ad: 'K24: lotlu işin malzemesi lotsuz taşındı; işin numarası bir kez harekette, bir kez teslimde. Önceki ve geri alınan taşıma sayılmaz',
    boz(v) {
      lotluIs(v);
      const tasima = (id: number, x: OrnekSatir): OrnekSatir => ({
        id, tur: 'transfer', malzeme_id: 4, kaynak_konum_id: 2, hedef_konum_id: 7, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, miktar: 1, onayli_eksi: false, zaman: '2026-01-05T11:00:00Z', ...x,
      });
      ekle(v, 'stok_hareketi', tasima(101, { uretim_emri_id: 4 }), tasima(102, {}), tasima(103, { uretim_emri_id: 4, zaman: '2026-01-05T07:00:00Z' }), tasima(104, { uretim_emri_id: 4 }),
        tasima(105, { tur: 'geri_alma', kaynak_konum_id: 7, hedef_konum_id: 2, geri_alinan_id: 104 }));
      ekle(v, 'stok_teslim', { id: 11, no: 'TS-11', malzeme_id: 4, miktar: 1, uretim_emri_id: 4, durum: 'teslim', alinan: 1, hareket_id: 102 });
      yaz(v, 'stok_bakiye', 4, { miktar: 3 });
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 4, konum_id: 7, kalite_durumu: S, miktar: 3 });
    },
    yanan: {}, not: kopma({ lotsuz: 2 }),
  },
  {
    ad: 'K24: işin bir lotu eksiye düştü, öteki aynı yerde artıda',
    boz(v) { lotluIs(v); isinLotu(v, 5, 2); isinLotu(v, 6, -2); },
    yanan: { K1: [b('BNZ-HAM, RAF, lot UL-6, serbest', '0 ya da fazlası', '-2.000')] }, not: kopma({ eksi: 1, yanYana: 1 }),
  },
  ...(['basladi', 'iptal'] as const).map((durum): SinavDurumu => ({
    ad: durum === 'iptal' ? 'K24: işin tek partisi iptal edildi; malzeme kendi lotundadır' : 'K24: iş partiye bölündü, malzemesi üst işin lotunda kaldı',
    boz(v) { lotluIs(v); isinLotu(v, 5, 2); ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-2/1', malzeme_no: 2, adet: 4, durum, ust_emir_id: 4 }); },
    yanan: {}, not: kopma(durum === 'iptal' ? {} : { ustLot: 1 }),
  })),
  {
    ad: 'K24: lotlu parça karar bekliyor, tutan kaydı yok',
    boz(v) { lotluIs(v); isinLotu(v, 5, 2, 'karar_bekliyor'); },
    yanan: {}, not: kopma({ tutansiz: 1 }),
  },
  {
    ad: 'K24: reworke giden parçanın lotu kararsız, bir kalite lotunun kaydı yok; kararı yazılmış lot sayılmaz',
    boz(v) {
      lotluIs(v, 1);
      const lot = (id: number, x: OrnekSatir): OrnekSatir => ({ id, uretim_emri_id: 1, durum: 'acik', lot_no: `UL-1-K${String(id)}`, ...x });
      v['stok_refakat_partisi'] = [lot(1, { hatali_kaydi_id: 2 }), lot(2, {}), lot(3, { hatali_kaydi_id: 2, kalite_karari: 'rework' }), lot(4, { lot_no: 'UL-1' })];
    },
    yanan: {}, not: kopma({ lotsuzKarar: 2 }),
  },
  {
    ad: 'K24: kartsız sayımda lotu program seçti; başka işin seçimi sayılmaz',
    boz(v) {
      lotluIs(v);
      const iz = (id: number, emir: number): OrnekSatir => ({ id, yontem: 'POST', yol: '/stok/uretim-lotlari/sayim-lotu', govde: { uretimEmriId: emir }, zaman: '2026-01-05T11:00:00Z' });
      v['denetim_kaydi'] = [iz(1, 4), iz(2, 1)];
    },
    yanan: {}, not: kopma({ lotSecilen: 1 }),
  },
  {
    ad: 'K24: rotanın sonuna adım eklenmiş biten iş hesaplanmaz; araya eklenmiş olan hesaplanır',
    boz(v) {
      ekle(v, 'uretim_emirleri_is_emri', { id: 14, uretim_emri_id: 1, sira: 4, op_no: 15, tur: 'ek', durum: 'tamam', fason_firmasiz: false, kontrol_disi: false });
      ekle(v, 'uretim_emri', { id: 5, emir_no: 'BNZ-3', malzeme_no: 2, adet: 1, durum: 'bitti' });
      ekle(v, 'uretim_emirleri_is_emri', { id: 51, uretim_emri_id: 5, sira: 1, op_no: 10, operasyon_id: 201, tur: 'rota', durum: 'tamam', fason_firmasiz: false, kontrol_disi: false },
        { id: 52, uretim_emri_id: 5, sira: 2, op_no: 20, tur: 'ek', durum: 'tamam', fason_firmasiz: false, kontrol_disi: false });
    },
    yanan: {}, not: { K24: '1 iş hesaplanamadı' },
  },
  // Yan iş BNZ-3: tek operasyonlu, ürünü girmemiş ya da farklı yoldan girmiş küçük işler.
  {
    ad: 'K24: süren ve bütünüyle iptal edilen iş hesaplanmaz',
    boz(v) { yanIs(v, 5, 'BNZ-3', 'basladi', 3); yaz(v, 'uretim_emirleri_is_emri', 51, { durum: 'calisiyor' }); yanIs(v, 6, 'BNZ-4', 'iptal', 3); },
    yanan: {},
  },
  {
    ad: 'K24: ürün statüden kendi kartına dönerek girer; çıkışı girişi geri alır',
    boz(v) {
      yanIs(v, 5, 'BNZ-3', 'bitti', 3);
      const don = (id: number, kaynak_statu_id: number | null, hedef_statu_id: number | null, miktar: number): OrnekSatir => (
        { id, tur: 'transfer', malzeme_id: 2, parti_id: 2, kaynak_konum_id: 7, hedef_konum_id: 7, kaynak_statu_id, hedef_statu_id, kaynak_kalite_durumu: S, hedef_kalite_durumu: S, miktar, onayli_eksi: false, uretim_emri_id: 5 });
      ekle(v, 'stok_hareketi', don(101, 4, null, 5), don(102, null, 4, 2));
      ekle(v, 'stok_bakiye', { id: 11, malzeme_id: 2, konum_id: 7, parti_id: 2, kalite_durumu: S, miktar: 3 }, { id: 12, malzeme_id: 2, konum_id: 7, parti_id: 2, statu_id: 4, kalite_durumu: S, miktar: -3 });
    },
    yanan: { K1: [b('BNZ-URUN, SEVK, lot L2, statü 4, serbest', '0 ya da fazlası', '-3.000')] },
  },
  {
    ad: 'K24: son adımı dış kontrol olan iş ondan önceki operasyondan okunur',
    boz(v) { ekle(v, 'uretim_emirleri_is_emri', { id: 14, uretim_emri_id: 1, sira: 4, op_no: 40, operasyon_id: 104, tur: 'rota', durum: 'tamam', fason_firmasiz: false, kontrol_disi: true }); },
    yanan: {},
  },
  {
    ad: 'K24: çarpanlı, hizmet ve fason dönüşünde reddi olan iş hesaplanmaz',
    boz(v) {
      yanIs(v, 5, 'BNZ-3', 'bitti', 3); yaz(v, 'uretim_emri', 5, { parca_carpani: 2 });
      ekle(v, 'malzeme_katalog_karti', { no: 5, tur: 'hizmet', stok_kodu: 'BNZ-HZM', kayit: { com: { birim: 'adet' } } });
      yanIs(v, 6, 'BNZ-4', 'bitti', 3); yaz(v, 'uretim_emri', 6, { malzeme_no: 5 });
      yaz(v, 'stok_hareketi', 14, { miktar: 9 });
      ekle(v, 'uretim_emri', { id: 7, emir_no: 'BNZ-5', malzeme_no: 2, adet: 3, durum: 'bitti' });
      yanIs(v, 8, 'BNZ-6', 'bitti', 3);
      ekle(v, 'stok_hareketi', { id: 101, tur: 'transfer', malzeme_id: 4, kaynak_konum_id: 2, hedef_konum_id: 2, kaynak_kalite_durumu: 'red', hedef_kalite_durumu: 'red', miktar: 1, onayli_eksi: false, uretim_emri_id: 8, aciklama: 'Fason dönüşü · emir BNZ-6 · OP 10' });
    },
    yanan: {}, not: { K24: '2 iş hesaplanamadı' },
  },
  {
    ad: 'K24: kalite kararının son operasyondan sonraki adımı işi dışarıda bırakmaz; kolun girişi ana işindir',
    boz(v) {
      yaz(v, 'uretim_emirleri_is_emri', 21, { op_no: 35 });
      yaz(v, 'stok_hareketi', 12, { uretim_emri_id: 3, miktar: 7 });
      yaz(v, 'stok_hareketi', 13, { miktar: 7 }); yaz(v, 'stok_hareketi', 14, { miktar: 7 });
    },
    yanan: { K8: [b('emir BNZ-1, BNZ-URUN', 'sevk kaleminde 9', 'depodan çıkan 7')], K24: [b('emir BNZ-1', 'son operasyonun sağlamı 9', 'ürün kartına giren 7')] },
  },
  {
    ad: 'K24: rotası güncellenmiş işte araya giren adım en büyük numarayı alır; son operasyon sırayla bulunur',
    boz(v) { for (const id of [12, 33]) yaz(v, 'uretim_emirleri_is_emri', id, { op_no: 50 }); },
    yanan: {},
  },
];
