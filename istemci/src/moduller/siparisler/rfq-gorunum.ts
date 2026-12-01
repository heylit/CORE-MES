import type { BaslikDurumu, DegerlendirmeBasligi, NoGoNedeni, RfqAyrintisi, RfqDurumu } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { FormSablonIcerigi, FormSorusu, RfqFormTuru, SoruTipi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { RozetTonu, Sekme } from '../../ortak/arayuz/index.ts';

// 4001-8 a: aşamalar sonradan uyarıyla düzenlenir. Sunucudaki eşi siparisler/kurallar.ts RFQ_DUZENLEME_DURUMLARI'dır
// (istemci paylasilan'ı yalnız tip olarak ithal eder); sunucu yine reddeder, bu liste yalnız düğmeyi gösterir.
type RfqDuzenlemeAlani = 'rfq' | 'on-teknik' | 'go-no-go';
const RFQ_DUZENLEME_DURUMLARI: Readonly<Record<RfqDuzenlemeAlani, readonly RfqDurumu[]>> = {
  rfq: ['taslak', 'degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go'],
  'on-teknik': ['degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'no-go'],
  'go-no-go': ['karar-bekliyor', 'go', 'no-go'],
};
const RFQ_ALAN_ASAMASI: Readonly<Record<RfqDuzenlemeAlani, RfqDurumu>> = { rfq: 'taslak', 'on-teknik': 'degerlendirmede', 'go-no-go': 'karar-bekliyor' };

// 3829: RFQ durumlarının ekran adı ve rengi; aşama şeridindeki yeri.
export const RFQ_DURUMU: Record<RfqDurumu, { etiket: string; ton: RozetTonu }> = {
  taslak: { etiket: 'Taslak', ton: 'pasif' },
  degerlendirmede: { etiket: 'Değerlendirmede', ton: 'bilgi' },
  'karar-bekliyor': { etiket: 'Karar bekliyor', ton: 'uyari' },
  go: { etiket: 'GO', ton: 'tamam' },
  'teklife-dondu': { etiket: 'Teklife döndü', ton: 'tamam' },
  'no-go': { etiket: 'NO-GO', ton: 'hata' },
  beklemede: { etiket: 'Beklemede', ton: 'uyari' },
  iptal: { etiket: 'İptal', ton: 'pasif' },
};

export type RfqSekmesi = RfqDurumu | 'tumu';
export const RFQ_SEKMELERI: readonly Sekme<RfqSekmesi>[] = [
  { anahtar: 'tumu', baslik: 'Tümü' },
  ...(['taslak', 'degerlendirmede', 'karar-bekliyor', 'beklemede', 'go', 'teklife-dondu', 'no-go', 'iptal'] as const)
    .map((d) => ({ anahtar: d, baslik: RFQ_DURUMU[d].etiket })),
];

// Şeritte dar ekranda "GO/" ve "NO-GO" diye kırılsın: eğik çizgiden sonra sıfır genişlikli boşluk, tire bölünmez.
export const RFQ_ASAMALARI = ['RFQ', 'Ön teknik', 'GO/\u200bNO\u2011GO', 'Teklif'] as const;

// Şeritte sıradaki aşama; NO-GO karar aşamasında durur. Bekleyen ve iptal edilen RFQ durduğu aşamada gösterilir (önceki durum);
// önceki durumu bilinmeyen eski iptal kaydı ilk aşamada.
const ASAMA_SIRASI: Record<RfqDurumu, number> = {
  taslak: 0, degerlendirmede: 1, 'karar-bekliyor': 2, go: 3, 'teklife-dondu': 4, 'no-go': 2, beklemede: 1, iptal: 0,
};
export function rfqSeridi(durum: RfqDurumu, oncekiDurum: RfqDurumu | null = null): { sira: number; durdu: number | null } {
  if (durum === 'no-go') return { sira: 2, durdu: 2 };
  if (durum === 'iptal') { const s = oncekiDurum === null ? 0 : ASAMA_SIRASI[oncekiDurum]; return { sira: s, durdu: s }; }
  if (durum === 'beklemede' && oncekiDurum !== null) return { sira: ASAMA_SIRASI[oncekiDurum], durdu: null };
  return { sira: ASAMA_SIRASI[durum], durdu: null };
}

// 3902 madde 1 a: RFQ ayrıntısı aşama başına bir sekme. Açılışta RFQ'nun bulunduğu aşamanın sekmesi seçilir (şeritle aynı sıra).
export type RfqAsamaSekmesi = 'rfq' | 'on-teknik' | 'go-no-go' | 'teklif';
export const RFQ_ASAMA_SEKMELERI: readonly Sekme<RfqAsamaSekmesi>[] = [
  { anahtar: 'rfq', baslik: 'RFQ', simge: 'file' },
  { anahtar: 'on-teknik', baslik: 'Ön teknik', simge: 'wrench' },
  { anahtar: 'go-no-go', baslik: 'GO/NO-GO', simge: 'flag' },
  { anahtar: 'teklif', baslik: 'Teklif', simge: 'lira' },
];
const SIRADAKI_SEKME: readonly RfqAsamaSekmesi[] = ['rfq', 'on-teknik', 'go-no-go', 'teklif', 'teklif'];
export const rfqAcilisSekmesi = (durum: RfqDurumu, oncekiDurum: RfqDurumu | null = null): RfqAsamaSekmesi =>
  SIRADAKI_SEKME[rfqSeridi(durum, oncekiDurum).sira] ?? 'rfq';
export const rfqAsamaSekmesiMi = (s: string | null): s is RfqAsamaSekmesi => RFQ_ASAMA_SEKMELERI.some((k) => k.anahtar === s);

export const BASLIK_ETIKETLERI: Record<DegerlendirmeBasligi, { baslik: string; ipucu: string }> = {
  geometri: { baslik: 'Geometri ve tolerans', ipucu: 'En dar tolerans, yüzey, özel ölçü' },
  tezgah: { baslik: 'Tezgah ve kapasite', ipucu: 'Hangi istasyon, eksen; kaba termin' },
  malzeme: { baslik: 'Malzeme ve temin', ipucu: 'Malzeme, sertifika, tedarik süresi' },
  fason: { baslik: 'Fason ve özel işlem', ipucu: 'Kaplama, ısıl işlem, NDT' },
  kalite: { baslik: 'Kalite isterleri', ipucu: 'İlk numune, ölçüm cihazı, sertifika' },
  takim: { baslik: 'Takım ve aparat', ipucu: 'Özel takım, fikstür' },
};
// Sıra sözleşmedekiyle aynı (Record her başlığı ister; istemci sözleşmeyi yalnız tip olarak ithal eder).
export const DEGERLENDIRME_BASLIKLARI = Object.keys(BASLIK_ETIKETLERI) as DegerlendirmeBasligi[];
export const BASLIK_DURUMU: Record<BaslikDurumu, { etiket: string; ton: RozetTonu }> = {
  uygun: { etiket: 'Uygun', ton: 'tamam' }, risk: { etiket: 'Risk', ton: 'uyari' }, engel: { etiket: 'Engel', ton: 'hata' },
};
export const YAPILABILIRLIK: Record<'yapilabilir' | 'sartli' | 'yapilamaz', { etiket: string; ton: RozetTonu }> = {
  yapilabilir: { etiket: 'Yapılabilir', ton: 'tamam' }, sartli: { etiket: 'Şartlı', ton: 'uyari' }, yapilamaz: { etiket: 'Yapılamaz', ton: 'hata' },
};
export const ONERI: Record<'go' | 'sartli' | 'no-go', string> = { go: 'GO', sartli: 'Şartlı GO', 'no-go': 'NO-GO' };
export const NO_GO_NEDENI: Record<NoGoNedeni, string> = {
  teknik: 'Teknik olarak yapılamaz', kapasite: 'Kapasite yok', termin: 'Termin tutmaz', malzeme: 'Malzeme ya da temin',
  ticari: 'Ticari olarak uygun değil', 'musteri-riski': 'Müşteri riski', diger: 'Diğer',
};
export const NO_GO_NEDENLERI = Object.keys(NO_GO_NEDENI) as NoGoNedeni[];

// ---- 3902: RFQ formları ----
export const RFQ_FORMU: Record<RfqFormTuru, { baslik: string; ipucu: string }> = {
  rfq: { baslik: 'RFQ gereksinimleri', ipucu: 'Müşterinin ticari, teknik, kalite ve teslim isterleri' },
  'on-teknik': { baslik: 'Ön teknik kontrol listesi', ipucu: 'Başlıkların altındaki sorular; her soru Uygun, Risk, Engel ya da Uygulanmaz' },
  'go-no-go': { baslik: 'GO/NO-GO kriterleri', ipucu: 'Ağırlıklı puan yalnız öneridir; kararı yetkili verir' },
};
export const RFQ_FORM_TURLERI = Object.keys(RFQ_FORMU) as RfqFormTuru[];
// Bölümler türün sabit listesidir (sunucu sözleşmesiyle aynı sıra; sözleşme istemciye yalnız tip olarak girer).
export const RFQ_FORM_BOLUMLERI: Record<RfqFormTuru, readonly { anahtar: string; baslik: string }[]> = {
  rfq: [
    { anahtar: 'ticari', baslik: 'Ticari şartlar' }, { anahtar: 'teknik', baslik: 'Teknik gereksinimler' },
    { anahtar: 'kalite', baslik: 'Kalite ve belgeler' }, { anahtar: 'lojistik', baslik: 'Paketleme ve teslim' },
  ],
  'on-teknik': DEGERLENDIRME_BASLIKLARI.map((b) => ({ anahtar: b, baslik: BASLIK_ETIKETLERI[b].baslik })),
  'go-no-go': [
    { anahtar: 'stratejik', baslik: 'Stratejik uyum' }, { anahtar: 'teknik', baslik: 'Teknik' },
    { anahtar: 'ticari', baslik: 'Ticari' }, { anahtar: 'risk', baslik: 'Risk' },
  ],
};
export const bolumBasligi = (tur: RfqFormTuru, anahtar: string): string => RFQ_FORM_BOLUMLERI[tur].find((b) => b.anahtar === anahtar)?.baslik ?? anahtar;
export const SORU_TIPI_ADI: Record<SoruTipi, string> = {
  'evet-hayir': 'Evet / Hayır', metin: 'Metin', secim: 'Seçim', durum: 'Uygun / Risk / Engel', puan: 'Puan (1-5)',
};
export const RFQ_FORM_TIPLERI: Record<RfqFormTuru, readonly SoruTipi[]> = { rfq: ['evet-hayir', 'metin', 'secim'], 'on-teknik': ['durum'], 'go-no-go': ['puan'] };
export const SORU_DURUMU: Record<'uygun' | 'risk' | 'engel' | 'yok', { etiket: string; ton: RozetTonu }> = {
  uygun: { etiket: 'Uygun', ton: 'tamam' }, risk: { etiket: 'Risk', ton: 'uyari' }, engel: { etiket: 'Engel', ton: 'hata' }, yok: { etiket: 'Uygulanmaz', ton: 'pasif' },
};
export const EVET_HAYIR: Record<'evet' | 'hayir', string> = { evet: 'Evet', hayir: 'Hayır' };

// 4058 a: GO/NO-GO puanının anlamı ekranda ve kağıtta yazar; yüksek puan iyidir (ağırlıklı ortalama eşiği geçerse öneri GO).
export const PUAN_OLCEGI: Readonly<Record<'1' | '2' | '3' | '4' | '5', string>> = { 1: 'Çok zayıf', 2: 'Zayıf', 3: 'Orta', 4: 'İyi', 5: 'Çok iyi' };
export const puanAdi = (p: string): string | null => PUAN_OLCEGI[p as keyof typeof PUAN_OLCEGI] ?? null;
export const agirlikMetni = (a: number | null): string => (a === null ? 'ağırlık —' : `×${String(a)} ${a <= 1 ? 'normal' : a === 2 ? 'önemli' : 'çok önemli'}`);
export const puanSayisi = (p: number): string => p.toFixed(2).replace('.', ',');
// Özetin tek cümlesi; eşik yoksa öneri hesaplanmaz.
export function puanCumlesi(puan: number, esik: string | null, oneri: 'go' | 'no-go' | null): string {
  const ana = `Ağırlıklı puan ${puanSayisi(puan)} / 5 (1 çok zayıf, 5 çok iyi)`;
  if (esik === null || oneri === null) return `${ana}. Eşik tanımlı değil; öneri hesaplanmadı.`;
  // Sunucu puan eşiğe eşitken de GO önerir (puan >= eşik); cümle "üstünde" demez.
  const yer = oneri === 'no-go' ? 'eşiğin altında' : puanSayisi(puan) === puanSayisi(Number(esik)) ? 'eşikte' : 'eşiğin üstünde';
  return `${ana}, eşik ${puanSayisi(Number(esik))}: puan ${yer}, öneri ${oneri === 'go' ? 'GO' : 'NO-GO'}.`;
}

// Sunucudaki ağırlıklı puanla aynı hesap; pencerede yazarken canlı gösterilir (kayıtta sunucunun değeri esastır).
export function agirlikliPuan(icerik: FormSablonIcerigi, cevaplar: Readonly<Record<string, { deger: string | null } | undefined>>): { puan: number | null; oneri: 'go' | 'no-go' | null } {
  let toplam = 0;
  let agirlik = 0;
  for (const q of icerik.bolumler.flatMap((b) => b.sorular)) {
    const p = cevaplar[q.anahtar]?.deger;
    if (q.tip !== 'puan' || q.agirlik === null || p == null || !/^[1-5]$/.test(p)) continue;
    toplam += q.agirlik * Number(p);
    agirlik += q.agirlik;
  }
  if (agirlik === 0) return { puan: null, oneri: null };
  const puan = Math.round((toplam / agirlik) * 100) / 100;
  return { puan, oneri: icerik.esik === null ? null : puan >= Number(icerik.esik) ? 'go' : 'no-go' };
}


const DURUM_SIRASI: Readonly<Record<string, number>> = { uygun: 0, risk: 1, engel: 2 };

// Değerlendirme bitirilirken kontrol listesinin uyarıları (karar 20:24Z c: yalnız uyarı, bitirmeyi engellemez): cevaplanmamış soru,
// notsuz risk ve engel, sorusunda risk ya da engel varken daha iyi işaretlenmiş başlık.
export function onTeknikUyarilari(
  form: { icerik: FormSablonIcerigi; cevaplar: Readonly<Record<string, { deger: string | null; not: string | null } | undefined>> } | null,
  sablonSoruVar: boolean,
  basliklar: Readonly<Partial<Record<DegerlendirmeBasligi, { durum: BaslikDurumu | null }>>> | null,
): string[] {
  if (form === null) return sablonSoruVar ? ['Ön teknik kontrol listesi doldurulmadı.'] : [];
  const uyari: string[] = [];
  let cevapsiz = 0;
  for (const b of form.icerik.bolumler) {
    let enKotu = -1;
    for (const q of b.sorular) {
      const c = form.cevaplar[q.anahtar];
      if (c?.deger == null) { cevapsiz += 1; continue; }
      if ((c.deger === 'risk' || c.deger === 'engel') && c.not === null) uyari.push(`"${q.metin}" ${c.deger === 'risk' ? 'risk' : 'engel'} işaretli ama notu yok.`);
      enKotu = Math.max(enKotu, DURUM_SIRASI[c.deger] ?? -1);
    }
    const baslik = basliklar?.[b.anahtar as DegerlendirmeBasligi]?.durum ?? null;
    if (baslik !== null && enKotu > (DURUM_SIRASI[baslik] ?? 0)) {
      uyari.push(`${BASLIK_ETIKETLERI[b.anahtar as DegerlendirmeBasligi].baslik}: kontrol listesinde ${enKotu === 2 ? 'engel' : 'risk'} var, başlık "${BASLIK_DURUMU[baslik].etiket}" işaretli.`);
    }
  }
  if (cevapsiz > 0) uyari.unshift(`Kontrol listesinde ${String(cevapsiz)} soru cevaplanmadı.`);
  return uyari;
}

// Şablonda seçeneğin adı değişip kısaltması parantezde kaldıysa (4001-5: "EXW" -> "İşyerinde teslim (EXW)") eski cevap yeni adına
// eşlenir; eşleşmeyen eski değer olduğu gibi kalır ve sunucu kaydederken reddeder.
export function eskiSecenekCevabi(q: FormSorusu, deger: string | null): string {
  if (deger === null) return '';
  if (q.tip !== 'secim' || q.secenekler.includes(deger)) return deger;
  return q.secenekler.find((s) => s.endsWith(`(${deger})`)) ?? deger;
}

// 4055 a: EN 10204 belge türü adıyla gösterilir. Eski kayıtlar kendi soru kopyalarını taşır ("3.1" seçeneğiyle); şablon yeni adı
// taşısa da taşımasa da ipucu EN 10204 olan seçimde çıplak kod adıyla okunur. Başka soruya ve listede olmayan koda dokunulmaz.
const EN_10204_ADLARI: Readonly<Record<string, string>> = {
  '2.1': 'Uygunluk beyanı (2.1)', '2.2': 'Deney raporu (2.2)', '3.1': 'Muayene belgesi (3.1)', '3.2': 'Bağımsız onaylı muayene belgesi (3.2)',
};
export function secimCevabi(q: FormSorusu, deger: string): string {
  if (q.tip !== 'secim') return deger;
  if (q.ipucu?.includes('EN 10204') === true && deger in EN_10204_ADLARI) return EN_10204_ADLARI[deger] ?? deger;
  return eskiSecenekCevabi(q, deger);
}
// Seçimli soruda ipucu standardı ya da ölçütü adlandırır (EN 10204 gibi); cevap listesinde ve PDF'te soruyla görünür. Metin
// sorusunun ipucu yazma örneğidir ("Örnek: 60 gün"), listede gösterilmez.
export const listeIpucu = (q: FormSorusu): string | null => (q.tip === 'secim' ? q.ipucu : null);

const AGIRLIK_SIRASI: Record<string, number> = { uygun: 1, risk: 2, engel: 3 };

// 4001-2 a: başlığın sonucu altındaki soruların en kötüsünden önerilir (Engel > Risk > Uygun; "Yok" ve boş sayılmaz). Kişi değiştirebilir.
export function baslikDurumOnerisi(degerler: readonly string[]): BaslikDurumu | null {
  let en: BaslikDurumu | null = null;
  for (const d of degerler) {
    if (!(d in AGIRLIK_SIRASI)) continue;
    if (en === null || (AGIRLIK_SIRASI[d] ?? 0) > (AGIRLIK_SIRASI[en] ?? 0)) en = d as BaslikDurumu;
  }
  return en;
}

const DURUM_PUANI: Record<string, string> = { uygun: '5', risk: '3', engel: '1' };
const ONERI_PUANI: Record<string, string> = { go: '5', sartli: '3', 'no-go': '1' };

// Yılda kaç kez sipariş gelir: yıllık adet / parti (parti yoksa RFQ miktarı); kalemlerin en büyüğü. Yıllık adet yoksa bilinmez.
export function yillikTekrar(kalemler: RfqAyrintisi['kalemler']): number | null {
  const oranlar = kalemler.flatMap((k) => {
    const yillik = k.yillikAdet === null ? NaN : Number(k.yillikAdet);
    const parti = Number(k.partiMiktari ?? k.miktar);
    return Number.isFinite(yillik) && yillik > 0 && parti > 0 ? [yillik / parti] : [];
  });
  return oranlar.length === 0 ? null : Math.max(...oranlar);
}

const tekrarPuani = (t: number): string => (t >= 12 ? '5' : t >= 6 ? '4' : t >= 3 ? '3' : t > 1 ? '2' : '1');

// 4001-4 a: GO/NO-GO'da başka yerde cevaplanmış kriterler önerilen puanla açılır: teknik yeterlilik ön teknik önerisinden,
// kapasite ön teknik formunun kapasite sorusundan (yoksa tezgah başlığından), yıllık hacim kalemlerin yıllık tekrarından.
// Yalnız şablonda o anahtarla puan sorusu varsa önerilir; öneri bağlamaz, kişi değiştirir.
export function goNoGoOnerileri(rfq: RfqAyrintisi, icerik: FormSablonIcerigi): Record<string, string> {
  const puanSorusu = new Set(icerik.bolumler.flatMap((b) => b.sorular).filter((q) => q.tip === 'puan').map((q) => q.anahtar));
  const o: Record<string, string> = {};
  const oneri = rfq.degerlendirme?.oneri ?? null;
  if (puanSorusu.has('teknik-yeterlilik') && oneri !== null) o['teknik-yeterlilik'] = ONERI_PUANI[oneri] ?? '';
  const kapasite = rfq.formlar.onTeknik?.cevaplar['kapasite']?.deger ?? rfq.degerlendirme?.basliklar.tezgah.durum ?? null;
  if (puanSorusu.has('kapasite') && kapasite !== null && DURUM_PUANI[kapasite] !== undefined) o['kapasite'] = DURUM_PUANI[kapasite];
  const tekrar = yillikTekrar(rfq.kalemler);
  if (puanSorusu.has('hacim') && tekrar !== null) o['hacim'] = tekrarPuani(tekrar);
  return Object.fromEntries(Object.entries(o).filter(([, p]) => p !== ''));
}

// 4001-8 a: alan kendi aşamasından sonra da düzenlenir (sunucu aynı listeyle denetler); aşama geçmişse form uyarır.
export const rfqDuzenlenir = (rfq: Pick<RfqAyrintisi, 'durum'>, alan: RfqDuzenlemeAlani): boolean => RFQ_DUZENLEME_DURUMLARI[alan].includes(rfq.durum);

export function gecmisAsamaUyarisi(rfq: Pick<RfqAyrintisi, 'durum'>, alan: RfqDuzenlemeAlani): string | null {
  if (!rfqDuzenlenir(rfq, alan) || rfq.durum === RFQ_ALAN_ASAMASI[alan]) return null;
  return `Bu aşama geçti; RFQ şu an "${RFQ_DURUMU[rfq.durum].etiket}". Kaydederseniz RFQ'nun aşaması değişmez, değişiklik geçmişe yazılır.`;
}
