import type { BaslikDurumu, DegerlendirmeBasligi, NoGoNedeni, RfqDurumu } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import type { FormSablonIcerigi, FormSorusu, RfqFormTuru, SoruTipi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import type { RozetTonu, Sekme } from '../../ortak/arayuz/index.ts';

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
