import type { FirmaTuru } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { durumKur, kategoriKalemi, verileriHazirla, yuvarla, type FinansHamVerisi, type FirmaCekirdegi } from '#paylasilan/finans-motor/donustur.ts';
import { kdvDahildenNet, olcekli } from '#paylasilan/finans-motor/kdv.ts';
import { finansMotoru } from '#paylasilan/finans-motor/motor.ts';
import { KAPANIS_MADDE_ADI, KAPANIS_MADDELERI, type FinansKapanisMaddesi } from '#paylasilan/finans-motor/kapanis.ts';
import { BUTCE_DISI_KATEGORILER, type ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import { aylikFaizdenGunluk, gunlukFaizdenAylik } from '#paylasilan/sozlesme/finansman.ts';

// Finans iş kuralları (saf). Numara (FNS-n) ON-PAKET-finans ve KURAL-TEST.md ile aynıdır.

export interface AlanHatasi { alan: string; ileti: string }

// Firma kartının kuralları (vergi no, Logo kilidi, aktiflik geçişi, arama sınırı) musteri-tedarikci modülündedir (kart #1164).

// FNS-60: kapanmamış faturası, dağıtılmamış ödemesi (avans) ya da sonuçlanmamış çeki olan firma pasife alınamaz.
// Tutarlar yalnız finans rakamlarını görebilen kullanıcıya yazılır (FNS-48); öteki kullanıcı yalnız ne kaldığını görür.
export interface AcikKayitOzeti { belge: number; belgeTl: string; avans: number; avansTl: string; cek: number; cekTl: string }
export function pasifeAlmaEngeli(o: AcikKayitOzeti, rakamGoster: boolean): string | null {
  const tl = (v: string): string => (rakamGoster ? ` (${Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL)` : '');
  const kalan: string[] = [];
  if (o.belge > 0) kalan.push(`${o.belge} açık fatura${tl(o.belgeTl)}`);
  if (o.avans > 0) kalan.push(`${o.avans} faturaya dağıtılmamış ödeme${tl(o.avansTl)}`);
  if (o.cek > 0) kalan.push(`${o.cek} sonuçlanmamış çek/senet${tl(o.cekTl)}`);
  if (kalan.length === 0) return null;
  return `Firma pasife alınamaz: ${kalan.join(', ')} var. Alınacak ve verilecek ödeme kalmayınca pasife alınabilir.`;
}

// =====================================================================
// Para kuralları (saf). Veritabanı tetikleyicileri aynı kuralları ikinci kez tutar.
// =====================================================================
export type Yon = 'gelir' | 'gider';
const kurus = (tutar: string | number): number => Math.round(Number(tutar) * 100);

// K12 a: kasa eksiye düşmez (fiziki nakit eksi olamaz); banka ve kredi kartı hesabı eksi olabilir.
export function kasaBakiyesiHatasi(tur: string, bakiye: string): string | null {
  return tur === 'kasa' && kurus(bakiye) < 0 ? `Kasa eksiye düşemez (işlemden sonra bakiye ${bakiye}). Önce kasaya para girin ya da ödemeyi bankadan yapın.` : null;
}
// FIN-9 a: olmamış para hareketi (ödeme, tahsil, virman, çek sonucu, eşitleme) bugünden ileri tarihle girilmez; belge ve çek düzenleme tarihi
// en çok ILERI_BELGE_GUNU ileri olabilir (önceden gelen kira faturası gibi). bugun ve sinir YYYY-AA-GG metnidir.
export const ILERI_BELGE_GUNU = 31;
// Kart 3671: kayıt kuru girilmediğinde o güne kadarki son alış kuru alınır; bu kadar günden eskiyse sessizce kullanılmaz, kuru elle girmek ya da
// güncel kuru kaydetmek gerekir. Tatil ve hafta sonu için bir haftadır.
export const KUR_ESKIME_GUNU = 7;
export function kurEskiHatasi(paraBirimi: string, kurTarihi: string, kayitTarihi: string): string | null {
  const gun = (Date.parse(`${kayitTarihi}T00:00:00Z`) - Date.parse(`${kurTarihi}T00:00:00Z`)) / 86_400_000;
  return gun > KUR_ESKIME_GUNU
    ? `${paraBirimi} için son girilmiş alış kuru ${kurTarihi} tarihli (${Math.round(gun)} gün eski); güncel kuru kaydedin ya da kuru elle girin.`
    : null;
}
export function ileriTarihHatasi(tarih: string, bugun: string, belgeSiniri: string, tur: 'hareket' | 'belge'): string | null {
  if (tur === 'hareket') return tarih > bugun ? 'Para hareketi bugünden ileri tarihle girilemez; hareket gerçekleşince girin.' : null;
  return tarih > belgeSiniri ? `Belge ve çek tarihi bugünden en çok ${ILERI_BELGE_GUNU} gün ileri olabilir.` : null;
}
// Çekin vadesi düzenleme tarihinden önce olamaz (belgedeki vade kuralının karşılığı).
export const cekVadeHatasi = (duzenlemeTarihi: string, vade: string): string | null =>
  vade < duzenlemeTarihi ? 'Çekin vadesi düzenleme tarihinden önce olamaz.' : null;
const tl = (k: number): string => (k / 100).toFixed(2);

// FNS-1: KDV oranı belge tarihinde geçerli oranlardan biridir.
export interface KdvOraniKaydi { oran: string; gecerlilikBaslangic: string; gecerlilikBitis: string | null }
export function kdvOraniGecerliMi(oranlar: readonly KdvOraniKaydi[], oran: string, tarih: string): boolean {
  return oranlar.some((o) => Number(o.oran) === Number(oran) && o.gecerlilikBaslangic <= tarih && (o.gecerlilikBitis === null || tarih < o.gecerlilikBitis));
}

// 2132-7: satın alma ödeme planının varsayılan KDV oranı, gündeki geçerli oranların en yükseğidir (genel oran). Geçerli oran yoksa null.
export function gecerliKdvOranlari(oranlar: readonly KdvOraniKaydi[], tarih: string): string[] {
  const l = oranlar.filter((o) => o.gecerlilikBaslangic <= tarih && (o.gecerlilikBitis === null || tarih < o.gecerlilikBitis)).map((o) => Number(o.oran));
  return [...new Set(l)].sort((x, y) => x - y).map((x) => x.toFixed(2));
}
export const genelKdvOrani = (oranlar: readonly KdvOraniKaydi[], tarih: string): string | null => gecerliKdvOranlari(oranlar, tarih).at(-1) ?? null;

// 2132-1 teyit: beklenen tahsilatın sevk günü. İptal edilmemiş sevk işlerinden yola çıkmış ya da tamamlanmış olanın en erken günü
// (gerçek sevk; plandan erken çıkan iş vadeyi öne çeker), yoksa planlanan en erken gün, iş yoksa siparişin termini.
export function tahsilatSevki(termin: string, sevkler: readonly { tarih: string; durum: string; iptal: boolean }[]): { tarih: string; kaynak: 'termin' | 'plan' | 'gercek' } {
  const acik = sevkler.filter((x) => !x.iptal);
  const enErken = (l: readonly { tarih: string }[]) => l.map((x) => x.tarih.slice(0, 10)).sort()[0];
  const gercek = enErken(acik.filter((x) => x.durum === 'yolda' || x.durum === 'tamamlandi'));
  if (gercek !== undefined) return { tarih: gercek, kaynak: 'gercek' };
  const plan = enErken(acik);
  return plan !== undefined ? { tarih: plan, kaynak: 'plan' } : { tarih: termin, kaynak: 'termin' };
}

// FNS-51: satış yalnız müşteri ya da "ikisi", alış yalnız tedarikçi ya da "ikisi" türündeki firmaya açılır.
export function firmaYonaUygunMu(tur: FirmaTuru, yon: Yon): boolean {
  return tur === 'ikisi' || (yon === 'gelir' ? tur === 'musteri' : tur === 'tedarikci');
}

// FNS-62 (karar D6 b): satın alma siparişine yalnız iptal edilmemiş alış faturası, siparişin tedarikçisinin faturası bağlanır.
export function siparisBagiHatasi(belge: { yon: Yon; durum: string; firmaId: number | null }, siparisFirmaId: number): string | null {
  if (belge.yon !== 'gider') return 'Siparişe yalnız alış faturası bağlanır.';
  if (belge.durum === 'iptal') return 'İptal edilmiş belge siparişe bağlanmaz.';
  if (belge.firmaId !== siparisFirmaId) return 'Faturanın firması siparişin tedarikçisi değil.';
  return null;
}

// FNS-66 (260 a): sipariş bağı yalnız satış faturasında; sipariş onaylı ya da kapanmış ve müşterisi faturanın firmasıdır.
// Sevk bağı yalnız siparişle birlikte olur. Sipariş yoksa (null) bağ istenmemiştir.
export function satisBagiHatasi(belge: { yon: Yon; tur: string; firmaId: number | null; sevkVar: boolean },
  siparis: { durum: string; firmaId: number } | null | undefined): string | null {
  if (siparis === null) return belge.sevkVar ? 'Sevk bağı yalnız siparişle birlikte girilir.' : null;
  if (siparis === undefined) return 'Sipariş bulunamadı.';
  if (belge.yon !== 'gelir' || belge.tur !== 'fatura') return 'Siparişe yalnız satış faturası bağlanır.';
  if (siparis.durum !== 'onayli' && siparis.durum !== 'kapandi') return 'Fatura yalnız onaylı ya da kapanmış siparişe bağlanır.';
  if (siparis.firmaId !== belge.firmaId) return 'Faturanın firması siparişin müşterisi değil.';
  return null;
}

const SEVK_YOK = 'Sevk işi bulunamadı.';
export const FIRMA_SEVKI_YOK = 'Bu ürün firmaya verilmek üzere depodan çıkmamış ya da sevk işiyle gidiyor; sevk seçimini yenileyin.';
export const SEVK_TEK_BAG = 'Fatura ya sevk işine ya firmanın aldığı kaleme bağlanır; ikisi birden olmaz.';
// Soru 186 a: sevki bağlayan faturalar; iadelerinin toplamı kendi toplamına ulaşmış fatura sevki bağlamaz. Gelenler iptal edilmemiştir.
export function acikFaturaNolari(faturalar: readonly { id: number; tur: 'fatura' | 'iade'; belgeNo: string | null; iadeBelgeId: number | null; toplam: string }[]): string[] {
  const kurus = (tutar: string): number => Math.round(Number(tutar) * 100);
  return faturalar.filter((f) => f.tur === 'fatura'
    && faturalar.filter((x) => x.tur === 'iade' && x.iadeBelgeId === f.id).reduce((t, x) => t + kurus(x.toplam), 0) < kurus(f.toplam))
    .map((f) => f.belgeNo ?? `#${String(f.id)}`);
}

// FNS-68 (260 a): faturaya iptal edilmemiş teslimat sevki bağlanır; sevkin bilinen müşterisi ve siparişi faturanınkidir.
// Sevkiyat bilmediğini null verir (noktası firmasız, ürünsüz ya da siparişsiz iş); bilinmeyen alan bağı engellemez.
// Bir sevk tek satış faturasıyla faturalanır; iptal edilen fatura ve iadeler sayılmaz (iade asılın sevkini taşır).
export function sevkBagiHatasi(fatura: { firmaId: number | null; siparisId: number | null },
  sevk: { tur: string; firmaId: number | null; siparisId: number | null; iptal: boolean } | null,
  oncekiFatura: { belgeNo: string | null } | null = null): string | null {
  if (sevk === null) return SEVK_YOK;
  if (sevk.iptal) return 'İptal edilmiş sevk işine fatura bağlanmaz.';
  if (sevk.tur !== 'teslimat') return 'Faturaya yalnız teslimat sevki bağlanır.';
  if (sevk.firmaId !== null && sevk.firmaId !== fatura.firmaId) return 'Faturanın firması sevkin müşterisi değil.';
  if (sevk.siparisId !== null && sevk.siparisId !== fatura.siparisId) return 'Sevk başka bir siparişin.';
  if (oncekiFatura !== null) return `Bu sevk zaten faturalandı${oncekiFatura.belgeNo ? ` (${oncekiFatura.belgeNo})` : ''}; önce o faturayı iptal edin.`;
  return null;
}

// 302 a: satış formundaki sevk seçimi. Sevkiyat işi ürün satırı başına verir; iş bir kez, geldiği sırayla gösterilir, iptal edilen gösterilmez.
// 4720: firmanın depodan aldığı kalem işsizdir; kendi kimliği ve adediyle ayrı satırdır.
// iadeYerine: satırdaki adedin, müşteriden dönenin yerine giden kısmı; onun ikinci satış faturası kesilmez.
export interface SatisSevkiSatiri { isId: number | null; kalemId: number; tarih: string; belgeNo: string | null; durum: string; adet: string | null; malzemeAd?: string | null; birim?: string | null; iptal: boolean; bizimArac?: boolean; iadeYerine?: number | null }
export function satisSevkleri(satirlar: readonly SatisSevkiSatiri[]):
  { id: number | null; kalemId: number | null; tarih: string; belgeNo: string | null; durum: string; adet: string | null; malzemeAd: string | null; birim: string | null; bizimArac?: boolean; iadeYerine?: number }[] {
  const gorulen = new Set<number>();
  const sonuc = [];
  // İşte birden çok kalem varsa yerine giden adet işin bütün kalemlerinden toplanır; satırda yalnız ilk kalem görünür.
  const yerine = (s: SatisSevkiSatiri): number => (s.isId === null ? [s] : satirlar.filter((x) => x.isId === s.isId && !x.iptal)).reduce((t, x) => t + (x.iadeYerine ?? 0), 0);
  for (const s of satirlar) {
    if (s.iptal || (s.isId !== null && gorulen.has(s.isId))) continue;
    if (s.isId !== null) gorulen.add(s.isId);
    sonuc.push({ id: s.isId, kalemId: s.isId === null ? s.kalemId : null, tarih: s.tarih, belgeNo: s.belgeNo, durum: s.durum, adet: s.adet, malzemeAd: s.malzemeAd ?? null, birim: s.birim ?? null, ...(s.bizimArac === true ? { bizimArac: true } : {}), ...(yerine(s) > 0 ? { iadeYerine: yerine(s) } : {}) });
  }
  return sonuc;
}

// FNS-67 (260 a): iade faturası iptal edilmemiş bir faturanın ters yönündedir (satış iadesi gider, alış iadesi gelir); firması ve para
// birimi asıl faturanınkidir. Asıl faturanın iadeleri toplamı asıl faturanın toplamını geçmez (kuruş olarak karşılaştırılır).
export function iadeHatasi(
  asil: { yon: Yon; tur: string; durum: string; firmaId: number | null; paraBirimi: string; toplam: string } | null,
  iade: { yon: Yon; kategori: string; firmaId: number | null; paraBirimi: string },
): string | null {
  if (asil === null) return 'İade edilen fatura bulunamadı.';
  if (asil.tur !== 'fatura') return 'Yalnız faturanın iadesi girilir.';
  if (asil.durum === 'iptal') return 'İptal edilmiş faturanın iadesi girilmez.';
  if (iade.yon === asil.yon) return 'İade faturası asıl faturanın ters yönündedir (satış iadesi gider, alış iadesi gelirdir).';
  if (iade.kategori !== (asil.yon === 'gelir' ? 'satis_iadesi' : 'alis_iadesi')) return 'İade faturasının kategorisi satış ya da alış iadesidir.';
  if (iade.firmaId !== asil.firmaId) return 'İade faturasının firması asıl faturanın firmasıdır.';
  if (iade.paraBirimi !== asil.paraBirimi) return 'İade faturasının para birimi asıl faturanınkidir.';
  return null;
}
export const iadeAsimi = (asilToplam: string, oncekiIadeler: string, buIade: string): boolean =>
  Math.round(Number(oncekiIadeler) * 100) + Math.round(Number(buIade) * 100) > Math.round(Number(asilToplam) * 100);

// FNS-65 (206 a, 211 a): genel gider her makine saatine aylık genel gider / aylık makine saati olarak eklenir (dört ondalık TL).
// Saat sıfır ya da girilmemişse oran bilinmez (null); sıfır uydurulmaz.
export function genelGiderSaatBasi(aylikGenelGider: string, aylikMakineSaati: string): number | null {
  const saat = Number(aylikMakineSaati);
  if (!(saat > 0)) return null;
  return Math.round((Number(aylikGenelGider) / saat) * 10_000) / 10_000;
}

// FNS-63 (kart #1124): siparişin ödeme planı faturası bağlanana kadar değişir; fatura gelince borcun vadesi faturadadır.
// FNS-64: plan en çok 12 satırdır, avans satırı vadeli satırdan sonra gelmez.
export const SIPARIS_PLANI_EN_COK = 12;
export function siparisOdemePlaniHatasi(satirlar: readonly { tur: 'avans' | 'vade' }[], faturali: boolean): string | null {
  if (faturali) return 'Faturası bağlanmış siparişin ödeme planı değişmez; vade faturadadır.';
  if (satirlar.length > SIPARIS_PLANI_EN_COK) return `Ödeme planı en çok ${SIPARIS_PLANI_EN_COK} satırdır.`;
  const ilkVade = satirlar.findIndex((x) => x.tur === 'vade');
  if (ilkVade >= 0 && satirlar.slice(ilkVade).some((x) => x.tur === 'avans')) return 'Avans satırları vadeli satırlardan önce gelir.';
  return null;
}

// Borç B15 (17.10.2026 onayı): siparişten beklenen ödeme tahmine girer, ama aynı para iki kez sayılmasın diye iki koruma var.
// Vadesi geçmiş plan satırı tahmine girmez (ödendi mi bilinmez, kontrol edilir). Firmaya ödenip faturaya dağıtılmamış para
// avans sayılır ve o firmanın avans satırlarından vade sırasıyla düşülür. Satırlar vade sırasıyla gelir; kuru olmayan satır düşülmez.
export interface BeklenenKoruma { avansDusulenTl: string; tahminTl: string | null; gecikmis: boolean }
export function beklenenOdemeKorumasi(
  satirlar: readonly { firmaId: number; tur: 'avans' | 'vade'; vade: string; tutarTl: string | null }[], avansTl: ReadonlyMap<number, string>, bugun: string,
): BeklenenKoruma[] {
  const kalan = new Map([...avansTl].map(([f, tl]) => [f, Math.max(0, Math.round(Number(tl) * 100))]));
  return satirlar.map((s) => {
    const gecikmis = s.vade < bugun;
    if (s.tutarTl === null) return { avansDusulenTl: '0.00', tahminTl: null, gecikmis };
    const tutar = Math.round(Number(s.tutarTl) * 100);
    const dus = s.tur === 'avans' ? Math.min(kalan.get(s.firmaId) ?? 0, tutar) : 0;
    if (dus > 0) kalan.set(s.firmaId, (kalan.get(s.firmaId) ?? 0) - dus);
    return { avansDusulenTl: (dus / 100).toFixed(2), tahminTl: ((tutar - dus) / 100).toFixed(2), gecikmis };
  });
}
// Ana sayfadaki "7 gün içinde ödeme" yanındaki sipariş tahmini: vadesi gelmemiş ve avansla kapanmamış satırlar; kuru eksik satır varsa tutar null.
export function yaklasanSiparisTahmini(satirlar: readonly BeklenenKoruma[]): { sayi: number; tutarTl: string | null } {
  const sayilan = satirlar.filter((s) => !s.gecikmis && s.tahminTl !== '0.00');
  if (sayilan.some((s) => s.tahminTl === null)) return { sayi: sayilan.length, tutarTl: null };
  return { sayi: sayilan.length, tutarTl: (sayilan.reduce((t, s) => t + Math.round(Number(s.tahminTl) * 100), 0) / 100).toFixed(2) };
}

// FNS-9 ve FNS-10: kapanmış, kısmen kapanmış ya da Logo'dan gelen veya eşleşmiş belgede parasal alan değişmez.
export interface BelgeKilitDurumu { kapanan: string; kaynak: 'elle' | 'logo'; logoEsleme: string | null; durum: string }
export function belgeDuzeltmeHatasi(b: BelgeKilitDurumu, paraAlaniDegisti: boolean): string | null {
  if (b.durum === 'iptal') return 'İptal edilmiş belge düzeltilemez.';
  if (!paraAlaniDegisti) return null;
  if (kurus(b.kapanan) > 0) return 'Kapanmış ya da kısmen kapanmış belgenin tutar, KDV, tevkifat, para birimi, kur, tarih ve firması değişmez; önce ödemesini iptal edin.';
  if (b.kaynak === 'logo' || b.logoEsleme === 'eslesti') return 'Logo\'dan gelen ya da Logo ile eşleşmiş belgenin bu alanları elle değişmez.';
  return null;
}

// 4947 madde 22: birim ve bütçe kalemi yalnız gerçekleşen gidere yazılır. İadeninki asıl faturadan okunur; iki yerde durursa ayrışır.
export interface ButceAlanlari { butceBirimNo: number | null; butceKalemi: ButceGiderKalemi | null }
export const butceAlaniOlurMu = (b: { yon: Yon; tur: string; kategori: string }): boolean =>
  b.yon === 'gider' && b.tur !== 'iade' && !(BUTCE_DISI_KATEGORILER as readonly string[]).includes(b.kategori);
export function butceAlaniHatasi(b: { yon: Yon; tur: string; kategori: string }, a: ButceAlanlari): string | null {
  if ((a.butceBirimNo === null && a.butceKalemi === null) || butceAlaniOlurMu(b)) return null;
  if (b.tur === 'iade') return 'İade faturası asıl faturanın birimini ve bütçe kalemini kullanır; ayrıca yazılmaz.';
  if (b.yon === 'gelir') return 'Birim ve bütçe kalemi yalnız gider belgesine yazılır.';
  return 'KDV ödemesi ve kredi anaparası bütçeye girmez; birim ve bütçe kalemi yazılmaz.';
}

// Birim başına personel gideri yalnız bütün bütçeyi görene açıktır: ötekine giden belge ve düzenli ödemede personel kaleminin birimi boştur,
// yoksa belgeler birime göre toplanıp raporda gizlenen tutar bulunurdu.
export const butceninTamaminiGorurMu = (islemler: readonly string[]): boolean => islemler.includes('finans.butce-yaz') || islemler.includes('finans.butce-onayla');
const personelGideriMi = (b: { kategori: string; butceKalemi: ButceGiderKalemi | null }): boolean => (b.butceKalemi ?? kategoriKalemi(b.kategori)) === 'personel';
export const personelBirimiGizle = <T extends ButceAlanlari & { kategori: string }>(tam: boolean, b: T): T => (tam || !personelGideriMi(b) ? b : { ...b, butceBirimNo: null });
// Gizli birimi boş gören yazarsa kayıttaki birim silinmez.
export const birimiKoru = (tam: boolean, eski: (ButceAlanlari & { kategori: string }) | null, gelen: number | null | undefined): number | null | undefined =>
  (!tam && gelen === null && eski !== null && personelGideriMi(eski) ? undefined : gelen);

// K-9: dağıtım satırı belgenin para biriminde kapanan ve ödemenin para biriminde ödenen tutarı ve aradaki kuru taşır.
// Aynı para biriminde kur 1, iki tutar eşittir; farklı para biriminde kur zorunludur ve ödenen = kapanan x kur.
export interface DagitimIstegi { belgeId: number; belgeTutari: string; caprazKur: string | null }
export interface HesaplananDagitim { belgeId: number; belgeTutari: string; odemeTutari: string; caprazKur: string }
export function dagitimHesapla(belgeParaBirimi: string, odemeParaBirimi: string, d: DagitimIstegi): HesaplananDagitim | string {
  if (belgeParaBirimi === odemeParaBirimi) {
    if (d.caprazKur !== null && Number(d.caprazKur) !== 1) return 'Aynı para biriminde kur 1\'dir.';
    return { belgeId: d.belgeId, belgeTutari: d.belgeTutari, odemeTutari: d.belgeTutari, caprazKur: '1.00000000' };
  }
  if (d.caprazKur === null) return `Farklı para birimindeki belge için kur gerekli (1 ${belgeParaBirimi} = ? ${odemeParaBirimi}).`;
  // Veritabanı `round(belge_tutari * capraz_kur, 2)` ile denetler; kayan nokta yarım kuruşta ayrışmasın diye tamsayıyla.
  const odemeTutari = tl(Number((BigInt(kurus(d.belgeTutari)) * olcekli(d.caprazKur, 8) + 50_000_000n) / 100_000_000n));
  if (kurus(odemeTutari) <= 0) return 'Kurla hesaplanan ödeme tutarı sıfır olamaz.';
  return { belgeId: d.belgeId, belgeTutari: d.belgeTutari, odemeTutari, caprazKur: d.caprazKur };
}
// B-008, B-009 (kullanıcı kararı FK1): çapraz kur (1 birim belge/satış para birimi = ? birim ödeme/alış para birimi) iki para biriminin
// o günkü TL kurlarının oranından en çok `payYuzde` kadar sapar. O gün için kur girilmemişse kaydın kendi kuru kullanılır (sorgu);
// referans bulunamazsa denetim atlanmaz, kur istenir. Pay finans ayarındadır; veritabanı aynı ayarı okur.
export interface CaprazReferans { referans: number | null; payYuzde: number }
export function caprazKurHatasi(capraz: number, r: CaprazReferans, kaynakPb: string, hedefPb: string): string | null {
  if (r.referans === null || !(r.referans > 0)) return `1 ${kaynakPb} kaç ${hedefPb} bilinmiyor; Ayarlar > Kurlar'da o günün kurunu girin.`;
  const alt = r.referans * (1 - r.payYuzde / 100);
  const ust = r.referans * (1 + r.payYuzde / 100);
  if (capraz >= alt && capraz <= ust) return null;
  const k = (v: number): string => v.toLocaleString('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  return `Girilen kur 1 ${kaynakPb} = ${k(capraz)} ${hedefPb}; referans kur ${k(r.referans)}, izin verilen aralık ${k(alt)} - ${k(ust)} (±%${r.payYuzde}). `
    + 'Kur doğruysa Ayarlar > Kurlar\'da o günün kurunu girin.';
}

// B-003: KDV dahil tutardan net tutar tek KDV kuralındadır (paylasilan/finans-motor/kdv.ts); sunucu ve ekran aynı işlevi kullanır.
export { kdvDahildenNet };

export function toplamOdeme(dagitimlar: readonly { odemeTutari: string }[]): string {
  return tl(dagitimlar.reduce((a, d) => a + kurus(d.odemeTutari), 0));
}
export function asiyorMu(a: string, sinir: string): boolean { return kurus(a) > kurus(sinir); }
export function toplamTutar(a: string, b: string): string { return tl(kurus(a) + kurus(b)); }
export function farkTutar(a: string, b: string): string { return tl(kurus(a) - kurus(b)); }

// K-12: mahsupta aynı para biriminde iki taraf eşit kapanır; farklı para biriminde alış tarafı tutarı zorunludur.
export function mahsupTutarlari(satisPb: string, alisPb: string, satisTutari: string, alisTutari: string | null): { satisTutari: string; alisTutari: string } | string {
  if (satisPb === alisPb) {
    if (alisTutari !== null && kurus(alisTutari) !== kurus(satisTutari)) return 'Aynı para biriminde iki taraf eşit kapanır.';
    return { satisTutari, alisTutari: satisTutari };
  }
  if (alisTutari === null) return `Belgeler farklı para biriminde: alış belgesinde kapanacak tutarı (${alisPb}) girin.`;
  return { satisTutari, alisTutari };
}

// Ödeme yöntemi ile hesap türü (FNS-15).
export const YONTEM_HESAP_TURU = { nakit: 'kasa', banka: 'banka', kredi_karti: 'kredi_karti' } as const;

// FNS-22: çek ve senet durum geçişleri. İleri geçişler finans.yaz; karşılıksız, geri alma ve iptal finans.cek-yonet (uç ayırır).
export type CekDurumu = 'portfoy' | 'tahsilde' | 'tahsil' | 'ciro' | 'karsiliksiz' | 'bekliyor' | 'odendi' | 'iptal';
export type CekKomutu = 'tahsile-ver' | 'tahsil' | 'odendi' | 'ciro' | 'karsiliksiz' | 'geri-al' | 'iptal';
const GECISLER: Record<CekKomutu, { yon: 'alinan' | 'verilen' | 'ikisi'; kaynak: CekDurumu[] }> = {
  'tahsile-ver': { yon: 'alinan', kaynak: ['portfoy'] },
  tahsil: { yon: 'alinan', kaynak: ['portfoy', 'tahsilde'] },
  odendi: { yon: 'verilen', kaynak: ['bekliyor'] },
  ciro: { yon: 'alinan', kaynak: ['portfoy'] },
  karsiliksiz: { yon: 'alinan', kaynak: ['portfoy', 'tahsilde', 'ciro'] },
  'geri-al': { yon: 'ikisi', kaynak: ['tahsilde', 'tahsil', 'ciro', 'odendi'] },
  iptal: { yon: 'ikisi', kaynak: ['portfoy', 'bekliyor'] },
};
export function cekGecisiHatasi(yon: 'alinan' | 'verilen', durum: CekDurumu, komut: CekKomutu): string | null {
  const g = GECISLER[komut];
  if (g.yon !== 'ikisi' && g.yon !== yon) return yon === 'alinan' ? 'Bu işlem yalnız verilen çekte yapılır.' : 'Bu işlem yalnız alınan çekte yapılır.';
  if (!g.kaynak.includes(durum)) return `Çek bu durumdayken (${durum}) bu işlem yapılamaz.`;
  return null;
}
// Geri almada önceki durum: tahsilde ve tahsil portföye, ciro portföye, ödendi beklemeye döner.
export function geriAlinanDurum(durum: CekDurumu): CekDurumu { return durum === 'odendi' ? 'bekliyor' : 'portfoy'; }

// FNS-32: bakiyesi sıfır olmayan hesap pasife alınamaz. FNS-59: hareketi olan hesabın açılış bakiyesi, tarihi ve para birimi değişmez.
export function hesapPasifHatasi(bakiye: string): string | null {
  return kurus(bakiye) === 0 ? null : 'Bakiyesi sıfır olmayan hesap pasife alınamaz; önce bakiyeyi aktarın ya da eşitleyin.';
}
export function hesapAcilisHatasi(hareketVar: boolean, degisti: boolean): string | null {
  return hareketVar && degisti ? 'Hareketi olan hesabın açılış bakiyesi, açılış tarihi ve para birimi değişmez.' : null;
}

// FNS-50: toplu içe aktarmada firma, koduyla ya da (kodla eşleşmezse) adıyla tek ve tam eşleşmelidir; büyük/küçük harf
// ve baştaki/sondaki boşluk farkı yok sayılır.
export interface EslesecekFirma { id: number; kod: string | null; ad: string; aktif: boolean; tur: FirmaTuru }
// Türkçe büyük harfte İ ile I ayrıdır; Excel'den gelen "FIRMA" ile kayıttaki "Firma" aynı sayılır.
const normal = (s: string): string => s.trim().toLocaleUpperCase('tr-TR').replace(/İ/g, 'I');
export function firmaEsle(metin: string, firmalar: readonly EslesecekFirma[]): EslesecekFirma | string {
  const m = normal(metin);
  const koda = firmalar.filter((f) => f.kod !== null && normal(f.kod) === m);
  const aday = koda.length > 0 ? koda : firmalar.filter((f) => normal(f.ad) === m);
  if (aday.length === 0) return `"${metin}" adlı ya da kodlu firma bulunamadı.`;
  if (aday.length > 1) return `"${metin}" birden çok firmaya uyuyor; firma kodunu yazın.`;
  const f = aday[0] as EslesecekFirma;
  if (!f.aktif) return `"${metin}" pasif bir firma.`;
  return f;
}

// FNS-61: düzeltme ve iptal deftere değişen her alanın önceki ve yeni değerini bırakır (çekirdek denetim eki: satır başına
// en çok 8 alan ve 512 bayt, en çok 100 satır). Sürüm ve kayıt zamanı her yazımda değiştiği için satır olmaz.
export type DefterDegeri = string | number | boolean | null;
export type DefterSatiri = Readonly<Record<string, DefterDegeri>>;
export const DEFTER_SATIR_SINIRI = 100;
// Metin değeri JSON biçimindeki bayt boyuyla kısaltılır (kaçış karakterleri dahil): iki değer ve kayıt adı birlikte satır
// sınırının altında kalır.
export const DEFTER_DEGER_BAYT_SINIRI = 200;
const DEFTER_DISI = new Set(['surum', 'olusturma', 'guncelleme']);
const kodlayici = new TextEncoder();
const jsonBayti = (metin: string): number => kodlayici.encode(JSON.stringify(metin)).length;

function defterDegeri(deger: unknown): DefterDegeri {
  if (deger === undefined || deger === null) return null;
  if (typeof deger === 'boolean' || (typeof deger === 'number' && Number.isFinite(deger))) return deger;
  const metin = typeof deger === 'string' ? deger : JSON.stringify(deger);
  if (jsonBayti(metin) <= DEFTER_DEGER_BAYT_SINIRI) return metin;
  let kisa = '';
  for (const harf of metin) {
    if (jsonBayti(`${kisa}${harf}…`) > DEFTER_DEGER_BAYT_SINIRI) break;
    kisa += harf;
  }
  return `${kisa}…`;
}

export function defterFarki(kayit: string, onceki: Readonly<Record<string, unknown>>, sonraki: Readonly<Record<string, unknown>>): DefterSatiri[] {
  const alanlar = [...new Set([...Object.keys(onceki), ...Object.keys(sonraki)])].filter((a) => !DEFTER_DISI.has(a));
  // Karşılaştırma kısaltmadan önce yapılır: başı aynı iki uzun metin değişiklik olarak kalır.
  const satirlar = alanlar
    .filter((alan) => JSON.stringify(onceki[alan] ?? null) !== JSON.stringify(sonraki[alan] ?? null))
    .map((alan) => ({ kayit, alan, onceki: defterDegeri(onceki[alan]), yeni: defterDegeri(sonraki[alan]) }));
  if (satirlar.length <= DEFTER_SATIR_SINIRI) return satirlar;
  return [...satirlar.slice(0, DEFTER_SATIR_SINIRI - 1), { kayit, alan: 'kesildi', onceki: null, yeni: satirlar.length }];
}

// ---- Amortisman (yönetim amaçlı) ----
// Ay 'YYYY-MM' biçimindedir. Amortisman alış ayından başlar, ömür ayı kadar sürer; pasif ayından sonra durur.
// Azalan bakiyeler: yıllık oran normalin iki katı, en çok yüzde 50; son yıl kalan değerin tamamı yazılır.
// Devirde, devir ayına kadarki tutar elle girilen birikmiştir; kalan tutar planın kalan aylarına aynı biçimle yayılır.
export interface AmortismanGirdisi {
  bedelTl: number; kalintiTl: number; alisAyi: string; omurAy: number; yontem: 'normal' | 'azalan';
  devirAyi: string | null; devirBirikmisTl: number | null; pasifAyi: string | null;
}
const ayNo = (ay: string): number => Number(ay.slice(0, 4)) * 12 + Number(ay.slice(5, 7)) - 1;
export const ayFarki = (bas: string, son: string): number => ayNo(son) - ayNo(bas);
export const ayEkle = (ay: string, n: number): string => {
  const t = ayNo(ay) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

// Takvim günü kaydırma (UTC gece yarısı; saat dilimi kaymaz).
export function gunEkle(tarih: string, n: number): string {
  const t = new Date(`${tarih}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

function hamPlan(baz: number, omur: number, yontem: 'normal' | 'azalan'): number[] {
  if (yontem === 'normal') return new Array<number>(omur).fill(baz / omur);
  const oran = Math.min(24 / omur, 0.5);
  const yillar = Math.ceil(omur / 12);
  const plan: number[] = [];
  let kalan = baz;
  for (let y = 0; y < yillar; y += 1) {
    const aylar = Math.min(12, omur - y * 12);
    const yillik = y === yillar - 1 ? kalan : kalan * oran;
    for (let a = 0; a < aylar; a += 1) plan.push(yillik / aylar);
    kalan -= yillik;
  }
  return plan;
}

// Aylık tutarlar kuruşa birikimli yuvarlanır: toplam bazı kuruşu kuruşuna tutar.
export function amortismanPlani(g: AmortismanGirdisi): number[] {
  const baz = Math.max(0, g.bedelTl - g.kalintiTl);
  let ham = hamPlan(baz, g.omurAy, g.yontem);
  if (g.devirAyi !== null && g.devirBirikmisTl !== null) {
    const d = ayFarki(g.alisAyi, g.devirAyi);
    const kalan = Math.max(0, baz - g.devirBirikmisTl);
    const kuyruk = ham.slice(d + 1).reduce((t, v) => t + v, 0);
    ham = ham.map((v, i) => (i <= d || kuyruk === 0 ? 0 : (v * kalan) / kuyruk));
  }
  const plan: number[] = [];
  let birikim = 0;
  let onceki = 0;
  for (const v of ham) {
    birikim += v;
    const yuvarlak = Math.round(birikim * 100) / 100;
    plan.push(Math.round((yuvarlak - onceki) * 100) / 100);
    onceki = yuvarlak;
  }
  return plan;
}

const aktifMi = (g: AmortismanGirdisi, ay: string): boolean => g.pasifAyi === null || ayFarki(g.pasifAyi, ay) <= 0;

export function aylikAmortisman(g: AmortismanGirdisi, ay: string, plan = amortismanPlani(g)): number {
  const i = ayFarki(g.alisAyi, ay);
  if (i < 0 || i >= plan.length || !aktifMi(g, ay)) return 0;
  return plan[i] ?? 0;
}

export function birikmisAmortisman(g: AmortismanGirdisi, ay: string, plan = amortismanPlani(g)): number {
  const son = g.pasifAyi !== null && ayFarki(g.pasifAyi, ay) > 0 ? g.pasifAyi : ay;
  const i = Math.min(ayFarki(g.alisAyi, son), plan.length - 1);
  if (i < 0) return 0;
  const devir = g.devirAyi !== null && g.devirBirikmisTl !== null && ayFarki(g.devirAyi, son) >= 0 ? g.devirBirikmisTl : 0;
  const toplam = plan.slice(0, i + 1).reduce((t, v) => t + v, 0) + devir;
  return Math.round(toplam * 100) / 100;
}

// Birim maliyeti: her tür kendi tablosunda ve anahtar sütunundadır. Sütun adı yalnız bu sabitten SQL'e girer.
export const MALIYET_TABLOLARI = {
  malzeme: { tablo: 'finans_malzeme_maliyet', anahtar: 'malzeme_no', tutar: 'birim_maliyet' },
  istasyon: { tablo: 'finans_istasyon_maliyet', anahtar: 'istasyon_id', tutar: 'saat_maliyeti' },
  kisi: { tablo: 'finans_kisi_maliyet', anahtar: 'kisi_id', tutar: 'saat_maliyeti' },
} as const;
export type MaliyetTuru = keyof typeof MALIYET_TABLOLARI;

// İlk giriş surum olmadan, düzeltme okunan sürümle gelir; ikisi karışırsa kayıt sessizce ezilmez.
export function maliyetYazimi(mevcutSurum: number | null, istenenSurum: number | null): 'ekle' | 'guncelle' | 'cakisma' | 'bulunamadi' {
  if (mevcutSurum === null) return istenenSurum === null ? 'ekle' : 'bulunamadi';
  if (istenenSurum === null) return 'cakisma';
  return istenenSurum === mevcutSurum ? 'guncelle' : 'cakisma';
}

// Kur ve faiz toplu yükleme (1085 a): kayıtlı olmayan satır eklenir; kayıtlı günle aynı değer de farklı değer de atlanır, düzeltme
// tek tek yapılır ki aynı günün kuru dosyayla sessizce değişmesin. Karşılaştırma sayıdır: '41.85' ile '41.850000' aynıdır.
export type TopluKurFaizKarari = 'ekle' | 'ayni' | 'farkli';
export function topluKurFaizKarari(deger: string, kayitli: string | undefined): TopluKurFaizKarari {
  if (kayitli === undefined) return 'ekle';
  return Number(kayitli) === Number(deger) ? 'ayni' : 'farkli';
}
// 1086 a: kur bugün ya da geçmiş günündür, faiz ileri tarihten başlayabilir. İlk ileri tarihli kur satırının sırası (0'dan), yoksa null.
export function ileriTarihliKurSirasi(satirlar: readonly { tur: string; tarih: string }[], bugun: string): number | null {
  const i = satirlar.findIndex((s) => s.tur === 'kur' && s.tarih > bugun);
  return i < 0 ? null : i;
}

// 2238-1 c: kur çifti alış ve satışıyla birlikte karşılaştırılır; ikisi de aynıysa aynı, biri farklıysa farklı (1085 a: atlanır).
export function topluKurCiftiKarari(yeni: { alis: string; satis: string }, kayitli: { alis: string; satis: string } | undefined): TopluKurFaizKarari {
  if (kayitli === undefined) return 'ekle';
  return Number(kayitli.alis) === Number(yeni.alis) && Number(kayitli.satis) === Number(yeni.satis) ? 'ayni' : 'farkli';
}

// Vergi takvimi (891, 1162 b): Finans ekranının vergi takvimiyle aynı genel kural (istemci finans motoru `taxDay` ve
// `taxCalendar`; iki kopya UYUM-BORCU'dadır). Son gün ayın verilen günüdür, ay kısaysa son günü; cumartesi ve pazar
// pazartesiye kayar. Resmî tatil ve süre uzatma sirküleri hesaba katılmaz. Dönem bir önceki aydır.
// sonAy: beyan döneminin son ayı (aylıkta önceki ay, geçici vergide çeyreğin, yıllıkta önceki yılın son ayı).
export interface VergiGunu { tarih: string; kod: string; ad: string; donem: string; sonAy: string }

const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const ikiHane = (n: number): string => String(n).padStart(2, '0');

export function vergiSonGunu(yil: number, ay: number, gun: number): string {
  const ayinSonu = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const t = new Date(Date.UTC(yil, ay - 1, Math.min(gun, ayinSonu)));
  const hg = t.getUTCDay();
  if (hg === 6) t.setUTCDate(t.getUTCDate() + 2);
  if (hg === 0) t.setUTCDate(t.getUTCDate() + 1);
  return `${String(t.getUTCFullYear())}-${ikiHane(t.getUTCMonth() + 1)}-${ikiHane(t.getUTCDate())}`;
}

// [baslangic, bitis] içine düşen son günler, tarih sırasıyla. Kayma ayı aşabildiği için bir ay önceden başlanır.
export function vergiTakvimi(baslangic: string, bitis: string): VergiGunu[] {
  const sonuc: VergiGunu[] = [];
  let yil = Number(baslangic.slice(0, 4));
  let ay = Number(baslangic.slice(5, 7)) - 1;
  if (ay === 0) { ay = 12; yil -= 1; }
  const sonYil = Number(bitis.slice(0, 4));
  const sonAy = Number(bitis.slice(5, 7));
  while (yil < sonYil || (yil === sonYil && ay <= sonAy)) {
    const onceki = ay === 1 ? { y: yil - 1, a: 12 } : { y: yil, a: ay - 1 };
    const donem = `${AY_ADLARI[onceki.a - 1] ?? ''} ${String(onceki.y)}`;
    const oncekiAy = `${String(onceki.y)}-${ikiHane(onceki.a)}`;
    const ekle = (gun: number, kod: string, ad: string, d = donem, sonAy = oncekiAy) => { sonuc.push({ tarih: vergiSonGunu(yil, ay, gun), kod, ad, donem: d, sonAy }); };
    ekle(25, 'kdv-tevkifat', "KDV tevkifatı (2 no'lu) beyanı ve ödemesi");
    ekle(26, 'muhtasar', 'Muhtasar ve prim hizmet beyannamesi');
    ekle(28, 'kdv', 'KDV beyannamesi ve ödemesi');
    if ([2, 5, 8, 11].includes(ay)) ekle(17, 'gecici-vergi', 'Geçici vergi beyanı ve ödemesi', 'Önceki çeyrek', ayEkle(oncekiAy, -1));
    if (ay === 4) ekle(30, 'kurumlar-vergisi', 'Yıllık kurumlar vergisi beyannamesi', 'Önceki yıl', `${String(yil - 1)}-12`);
    if (ay === 3) ekle(31, 'gelir-vergisi', 'Yıllık gelir vergisi beyannamesi', 'Önceki yıl', `${String(yil - 1)}-12`);
    ay += 1;
    if (ay === 13) { ay = 1; yil += 1; }
  }
  return sonuc.filter((v) => v.tarih >= baslangic && v.tarih <= bitis)
    .sort((a, b) => (a.tarih < b.tarih ? -1 : a.tarih > b.tarih ? 1 : a.kod < b.kod ? -1 : 1));
}

// 4947: son günü geçmiş ve işaretsiz beyan yalnız sistemde kaydı olan dönem için listelenir; ilk kayıttan önce biten dönem "Kaçırıldı"
// sayılmaz, hiç kayıt yoksa geçmiş dönem yoktur. "Verildi" işaretli dönem her durumda kalır.
export function listelenenBeyanlar(gunler: readonly VergiGunu[], bugun: string, ilkAy: string | null, verildiMi: (v: VergiGunu) => boolean): VergiGunu[] {
  return gunler.filter((v) => v.tarih >= bugun || verildiMi(v) || (ilkAy !== null && v.sonAy >= ilkAy));
}

// 1456 b: günlük sağlık skoru sunucuda, ekranla aynı motor ve dönüşümle hesaplanır (paylasilan/finans-motor). Skor
// hesaplanamıyorsa (kayıt yok, ağırlıklar sıfır) null döner; sıfır uydurulmaz. Nakit bugünkü hesap toplamıdır (TL, iki ondalık).
export interface GunlukSkor { skor: number; nakit: string }
export function gunlukSkorHesapla<F extends FirmaCekirdegi>(ham: FinansHamVerisi<F>, bugun: string): GunlukSkor | null {
  const motor = finansMotoru(bugun);
  durumKur(verileriHazirla(ham, motor.bugun), motor);
  const skor = motor.runAnalysis().score;
  if (skor === null) return null;
  return { skor, nakit: yuvarla(motor.cashToday()).toFixed(2) };
}

// 1700 b, 1725 a: hesabın faizi ayardaki birimden gelir; o birimde o güne kadar başlamış oran yoksa öbür birimin oranı çevrilir.
// Aylıktan çevrilen günlük yuvarlanmaz (planın bugünkü hesabı böyledir); günlükten çevrilen aylık, aylığın saklandığı dört ondalıkladır.
// İkisi de yoksa null (oran bilinmiyor, sıfır değil).
export type FaizBirimi = 'aylik' | 'gunluk';
export interface FaizAdayi { yuzde: string; gecerlilikBaslangic: string }
export interface SecilenFaiz { aylikYuzde: string; gunlukYuzde: number; gecerlilikBaslangic: string; birim: FaizBirimi }
export function faizSec(tercih: FaizBirimi, aylik: FaizAdayi | undefined, gunluk: FaizAdayi | undefined): SecilenFaiz | null {
  const aylikla = (a: FaizAdayi): SecilenFaiz => ({ aylikYuzde: a.yuzde, gunlukYuzde: aylikFaizdenGunluk(Number(a.yuzde)), gecerlilikBaslangic: a.gecerlilikBaslangic, birim: 'aylik' });
  const gunlukle = (g: FaizAdayi): SecilenFaiz => ({ aylikYuzde: gunlukFaizdenAylik(Number(g.yuzde)).toFixed(4), gunlukYuzde: Number(g.yuzde), gecerlilikBaslangic: g.gecerlilikBaslangic, birim: 'gunluk' });
  if (tercih === 'gunluk') return gunluk ? gunlukle(gunluk) : aylik ? aylikla(aylik) : null;
  return aylik ? aylikla(aylik) : gunluk ? gunlukle(gunluk) : null;
}

// Beyan işareti (1846): yalnız kuralın ürettiği bir son güne konur; dönemi bitmemiş (son günü 31 günden ileride) beyan işaretlenmez.
export const BEYAN_ILERI_GUN = 31;
export function beyanIsaretHatasi(sonGun: string, kod: string, bugun: string): string | null {
  if (!vergiTakvimi(sonGun, sonGun).some((v) => v.kod === kod)) return 'Bu gün bu beyanın son günü değil.';
  const ileri = (Date.parse(`${sonGun}T00:00:00Z`) - Date.parse(`${bugun}T00:00:00Z`)) / 86_400_000;
  return ileri > BEYAN_ILERI_GUN ? 'Dönemi bitmemiş beyan işaretlenmez.' : null;
}

// 2540 (Güvenlik K2): tedarikçi alacağının izinli geçişleri; düşüldü ve kapandı son durumdur, yeniden açılmaz. Düşürme ve kapatma
// gerekçeyle yapılır. Geçerli geçişte null, değilse ileti.
const ALACAK_GECISLERI: Readonly<Record<string, readonly string[]>> = { teyit_bekliyor: ['acik', 'dusuldu'], acik: ['kapandi'], dusuldu: [], kapandi: [] };
export function tedarikciAlacagiGecisHatasi(eski: string, yeni: string, aciklama: string | null): string | null {
  if (!(ALACAK_GECISLERI[eski] ?? []).includes(yeni)) return `Alacak "${eski}" durumundan "${yeni}" durumuna geçemez.`;
  if ((yeni === 'dusuldu' || yeni === 'kapandi') && (aciklama === null || aciklama.trim() === '')) return 'Düşürme ve kapatma gerekçe ister.';
  return null;
}

// =====================================================================
// 3673: ikinci kişi onayı (saf kurallar). Eşik boşsa o işlem onay istemez; eşik dahildir (tutar >= eşik).
// =====================================================================
export type OnayTuru = 'odeme' | 'iptal' | 'esitleme';
export interface OnayAyari { esikOdeme: string | null; esikIptal: string | null; esikEsitleme: string | null }
export function onayEsigi(a: OnayAyari, tur: OnayTuru): string | null {
  return tur === 'odeme' ? a.esikOdeme : tur === 'iptal' ? a.esikIptal : a.esikEsitleme;
}
// tutarTl null: dövizin hiç kayıtlı kuru yok, tutar bilinemez; eşik varsa aşılmış sayılır (3945 R1).
export function onayGerekliMi(esik: string | null, tutarTl: string | null): boolean {
  return esik !== null && (tutarTl === null || kurus(tutarTl) >= kurus(esik));
}
// Onayın bağlandığı komut: anahtarları sıralı, onayId ve tanımsız alanları dışarıda JSON. Aynı komut her zaman aynı metni verir.
export function kanonikKomut(govde: unknown): string {
  const sirala = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sirala);
    if (v !== null && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>)
        .filter(([a, d]) => a !== 'onayId' && d !== undefined)
        .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
        .map(([a, d]) => [a, sirala(d)]));
    }
    return v;
  };
  return JSON.stringify(sirala(govde));
}
// Dövizli tutarın TL karşılığı (kayıtların tutar_tl sütunuyla aynı yuvarlama: round(tutar * kur, 2)).
export function tlKarsiligi(tutar: string, kur: string): string { return tl(Math.round(Number(tutar) * Number(kur) * 100)); }
// 3945: istemcinin yazdığı küçük kur onay eşiğini düşüremez; eşik girilen kurla o güne kadar kayıtlı alış kurundan büyük olanla
// hesaplanır. Kayıtlı kur, işlem gününe kadarki son alış kurudur; o yoksa günden sonraki ilk alış kuru (esikTl).
export function esikKuru(girilen: string, kayitli: string | null): string {
  return kayitli !== null && Number(kayitli) > Number(girilen) ? kayitli : girilen;
}
// Elle yazılan kur kayıtlı kurdan bu orandan çok saparsa sorulur (yanlış basamak, ters kur); sınırın kendisi sapma sayılmaz.
export const KUR_SAPMA_SINIRI = 0.2;
export function kurSapmasi(girilen: string, kayitli: string): number | null {
  const oran = Math.abs(Number(girilen) / Number(kayitli) - 1);
  return oran > KUR_SAPMA_SINIRI + 1e-9 ? oran : null;
}
export function onayDurumuHatasi(durum: string): string | null {
  switch (durum) {
    case 'onaylandi': return null;
    case 'bekliyor': return 'Onay talebi henüz karara bağlanmadı; onaylayacak kişiyi bekleyin.';
    case 'reddedildi': return 'Onay talebi reddedildi; gerekçesini talep kaydında görürsünüz.';
    case 'kullanildi': return 'Bu onay bir kez kullanıldı; yeni işlem için yeni onay isteyin.';
    default: return 'Onay talebinden vazgeçilmiş.';
  }
}

// 5001: düzenli ödemeye bağlanamayan fatura yine gösterilir (ikinci gider yazılmasın), neden bağlanmadığı ve ne yapılacağı yazılır.
// Bağlanan belge kendi ayını kapatır (finans_belge_duzenli_donem); başka ayın faturası o ayı dolu gösterirdi.
export function duzenliFaturaEngeli(ayniAy: boolean, paraBirimi: string): string | null {
  if (paraBirimi !== 'TRY') return 'Dövizli fatura buradan kapanmaz; "Ödeme gir" ile kurunu yazarak ödeyin.';
  return ayniAy ? null : 'Başka ayın tarihini taşıyor; bu ödemeninse "Ödeme gir" ile o faturayı ödeyin.';
}

// 5303: ay, kapanış maddeleri bitmeden yalnız gerekçeyle kilitlenir. Listeden çıkmış eski madde anahtarı sayılmaz.
export const eksikKapanisMaddeleri = (isaretliler: readonly string[]): FinansKapanisMaddesi[] => KAPANIS_MADDELERI.filter((m) => !isaretliler.includes(m));
export const kilitGerekcesiHatasi = (eksikler: readonly FinansKapanisMaddesi[], neden: string | undefined): string | null =>
  eksikler.length === 0 || neden !== undefined ? null
    : `${eksikler.length} kapanış maddesi tamamlanmadı: ${eksikler.map((m) => KAPANIS_MADDE_ADI[m]).join(', ')}. Ayı yine de kilitlemek için gerekçe yazın.`;
