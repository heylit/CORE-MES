// 5459: hem bizim hem müşterinin malı olabilen kartın statüsüz stoğu kaplara ayrılır: bizimki ve müşteri başına onun partileri. Müşterinin
// işi önce kendi partisinden, kalanını bizimkinden kullanır; başka iş yalnız bizimkinden.
export interface MusteriKaplari {
  toplam: bigint;
  // Müşteri firma -> onun partilerinde duran.
  sahipli: ReadonlyMap<number, bigint>;
  // Öteki işlere ayrılan; musteri: işin tek müşterisi, yoksa ya da birden çoksa null.
  ayrilanlar: readonly { musteri: number | null; miktar: bigint }[];
}
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Müşterinin işlerine ayrılanın, onun partilerini aşan kısmı bizimkinden karşılanmış sayılır. Eksi sonuç, ayrılana yetmeyen miktardır.
function bizimKalan(k: MusteriKaplari): { bizden: bigint; ayrilan: ReadonlyMap<number, bigint> } {
  const ayrilan = new Map<number, bigint>();
  let bizden = k.toplam;
  for (const m of k.sahipli.values()) bizden -= m;
  for (const r of k.ayrilanlar) {
    if (r.musteri === null) bizden -= r.miktar;
    else ayrilan.set(r.musteri, (ayrilan.get(r.musteri) ?? 0n) + r.miktar);
  }
  for (const [firma, m] of ayrilan) bizden -= sifirdan(m - sifirdan(k.sahipli.get(firma) ?? 0n));
  return { bizden, ayrilan };
}
export function musteriPaylari(k: MusteriKaplari, musteri: number | null): { kendi: bigint; bizden: bigint } {
  const { bizden, ayrilan } = bizimKalan(k);
  const kendi = musteri === null ? 0n : sifirdan((k.sahipli.get(musteri) ?? 0n) - (ayrilan.get(musteri) ?? 0n));
  // Bizimkinin eksisi müşterinin kendi partisindeki hakkını azaltmaz.
  return { kendi, bizden: sifirdan(bizden) };
}
// Müşteri -> işlerine ayrılanın kendi partilerini aşıp bizimkinden karşılanan kısmı. Yalnız bu kısmın düşmesi bizimkinin açığını kapatır.
export function bizdenKarsilanan(k: MusteriKaplari): Map<number, bigint> {
  return new Map([...bizimKalan(k).ayrilan].map(([firma, m]) => [firma, sifirdan(m - sifirdan(k.sahipli.get(firma) ?? 0n))]));
}
export const ayrilanAcigi = (k: MusteriKaplari): bigint => sifirdan(-bizimKalan(k).bizden);
export function musteriliRezerveSiniri(k: MusteriKaplari, musteri: number | null, istenen: bigint): bigint {
  const p = musteriPaylari(k, musteri);
  return sifirdan(enAz(p.kendi + p.bizden, istenen));
}

export const LOT_SAHIBI_FARKLI = 'Lotlardan biri müşterinin gönderdiği malzeme, öteki değil ya da başka müşterinin; bir lotta toplanamaz.';
const isinDurumu = (emirNo: string, musteriSayisi: number): string => musteriSayisi === 0 ? `${emirNo} işinin müşterisi yok` : musteriSayisi > 1 ? `${emirNo} birden çok müşteriye gidiyor` : `${emirNo} başka müşterinin işi`;
export const musteriPartisiIletisi = (lotNo: string, emirNo: string, musteriSayisi: number): string => `${lotNo} lotu müşterinin gönderdiği malzeme; ${isinDurumu(emirNo, musteriSayisi)}. Bizim lotlardan seçin.`;
export const musteriUrunuIletisi = (ad: string, emirNo: string, musteriSayisi: number): string => `${ad} müşterinin gönderdiği malzemeden yapıldı; ${isinDurumu(emirNo, musteriSayisi)}. Yalnız o müşterinin işine verilir.`;
export const harcananLotIletisi = (lotNolar: readonly string[], emirNo: string, musteriSayisi: number): string => `${lotNolar.join(', ')} lotu müşterinin gönderdiği malzeme, bu işte kullanıldı; ${isinDurumu(emirNo, musteriSayisi)}.`;
export const ikiMusterininUrunu = (ad: string): string => `${ad} birden çok müşterinin malzemesinden yapıldı; kullanmadan önce müşterilere sorun.`;
export const SIPARIS_BASKA_LOT = (kod: string, istenen: string, olan: string): string => `${kod}: sevk için ${istenen} gerekli; bu siparişle sevk edilebilen ${olan}. Kalan lotlar başka müşterinin malı.`;

export const MUSTERININ_MALI = (ad: string | null): string => (ad === null ? 'Müşterinin malı' : `Müşterinin malı: ${ad}`);
export const KIMIN_MALZEMESI_SECIN = (kod: string): string => `${kod} hem bizim hem müşterinin malzemesi olabilir; kimin malzemesi olduğunu seçin.`;
export const SAHIP_YALNIZ_DIGER = 'Kimin malzemesi olduğu yalnız "Diğer" girişinde seçilir.';
export const KART_MUSTERI_MALZEMESI_DEGIL = (kod: string): string => `${kod}: kartında "Müşteri malzemesi" seçili değil. Kartı düzeltin ya da bizim malzemeyi ayrı belgeyle girin.`;
export const KART_BASKA_SAHIPLI = (kod: string): string => `${kod}: kartında başka müşteri yazılı. Müşteriyi düzeltin ya da ayrı belgeyle girin.`;
export const BELGEDE_FARKLI_SAHIP = 'Belgedeki lotların sahipleri farklı; tek belgeyle düzeltilemez. Belgeyi iptal edip her sahibin malını ayrı belgeyle girin.';
export const LOT_SAHIBI_GIRISE_UYMAZ = (lotNo: string): string => `${lotNo} lotunun sahibi bu girişinkinden farklı; yeni lotla girin.`;
// Kendiliğinden öneri: sahipsiz lot bizimdir. musteri: işin tek müşterisi; iş belli değilse null, müşterinin lotu önerilmez. İki müşterinin
// malından yapılmış parça hiçbir işe kendiliğinden önerilmez.
export const partiOnerisi = (sahipler: readonly number[], musteri: number | null): { once?: true; onerilmez?: true } =>
  (sahipler.length === 0 ? {} : sahipler.length === 1 && sahipler[0] === musteri ? { once: true } : { onerilmez: true });
