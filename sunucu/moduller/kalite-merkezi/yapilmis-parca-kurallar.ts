import type { BirakmaPayi, RedPayi } from '../stok/disari.ts';
import { UYGUNSUZLUK_KOLEKSIYONU, kapanmisKayitMi, serbestBirakanMrb } from './kurallar.ts';

// 5398, 5414: uygunsuz malzemeden yapılmış ve "Yeniden işle" ile kapanmış parçanın kararı (saf). Kararı malzemenin kapanışı ya da parçanın kendi
// lotuna açılan uygunsuzluk verir.

const YENIDEN_ISLE = 'Yeniden işle';
export const yenidenIsleMi = (govde: Record<string, unknown>): boolean => typeof govde.mrb === 'string' && govde.mrb.trim().startsWith(YENIDEN_ISLE);

// hatali: kararı hatalı parça kaydında verilir. birakmayan: Hurda ya da iade gibi bir kararla kapanmış.
export type SahipHali = 'kapanan' | 'acik' | 'birakan' | 'yeniden_isle' | 'birakmayan' | 'hatali' | 'silinmis';
export interface PaySahibi {
  hal: SahipHali; no: string; mrb: string;
  // Kapandığı an, mikrosaniye; okunamıyorsa null.
  kapandi: bigint | null;
}
export type PaySahipleri = (kimlik: string) => PaySahibi;
export function sahipHali(kimlik: string, govde: Record<string, unknown> | null, kapanan: string, hataliKaydi: boolean): SahipHali {
  if (kimlik === kapanan) return 'kapanan';
  if (govde === null) return 'silinmis';
  if (!kapanmisKayitMi(UYGUNSUZLUK_KOLEKSIYONU, govde)) return 'acik';
  if (serbestBirakanMrb(govde) !== null) return 'birakan';
  if (hataliKaydi) return 'hatali';
  return yenidenIsleMi(govde) ? 'yeniden_isle' : 'birakmayan';
}

// Payı bırakmaya engel olan uygunsuzluk; null: bırakılabilir. kendiLotu: kapanan uygunsuzluğun kendi lotu; değilse lota malzemesinden gelinmiştir.
// Uygunsuzluğun kendi aldığı parçada açık duran başka kayıt engel değildir: lotu tutan açık kayıt ayrıca aranır.
export type Engel = { sahip: string; neden: 'acik' | 'karardan_sonra' | 'an_bilinmiyor' | 'lota_uygunsuzluk' | 'karar' | 'hatali' | 'sayan' };
export function birakmaEngeli(p: RedPayi, kendiLotu: boolean, sahipleri: PaySahipleri): Engel | null {
  if (p.tur !== 'uygunsuzluk' || p.sahip === null) return null;
  const engeller = (p.turetilen ?? [{ sahip: p.sahip, partiId: null, zaman: 0n }]).map(({ sahip, partiId, zaman }): Engel | null => {
    const { hal, kapandi } = sahipleri(sahip);
    if (hal === 'kapanan' || hal === 'birakan') return null;
    if (hal === 'hatali') return { sahip, neden: 'hatali' };
    if (hal === 'acik') return partiId === null ? null : { sahip, neden: 'acik' };
    if (partiId === null && hal !== 'yeniden_isle') return { sahip, neden: 'karar' };
    if (partiId !== null && hal === 'birakmayan' && (kapandi === null || zaman > kapandi)) return { sahip, neden: kapandi === null ? 'an_bilinmiyor' : 'karardan_sonra' };
    return kendiLotu ? null : { sahip, neden: 'lota_uygunsuzluk' };
  }).filter((e) => e !== null);
  return engeller.find((e) => e.neden !== 'lota_uygunsuzluk') ?? engeller[0] ?? null;
}
// Kapanan uygunsuzluğun parçası mı, ya da onun malzemesinden mi yapılmış.
export const uygunsuzlugunMu = (p: RedPayi, kimlik: string): boolean => p.sahip === kimlik || p.turetilen?.some((s) => s.sahip === kimlik) === true;
// 5471: bu lotların malzemesinden mi yapılmış, malzemeyi hangi uygunsuzluk almış olursa olsun. Lotu en son bırakan kayıt, lottaki öteki kayıtların
// parçasını da sorar; ondan yapılan da o zaman sorulur.
export const malzemesindenYapilmis = (p: RedPayi, lotlar: readonly number[]): boolean => p.turetilen?.some((s) => s.partiId !== null && lotlar.includes(s.partiId)) === true;
// Kontrol edilmeden ya da ürüne bakılmadan bırakılmasın diye adedi hazır yazılmayan pay.
export const adediYazilir = (p: RedPayi, sahipleri: PaySahipleri): boolean => p.turetilen !== undefined || (p.sahip !== null && sahipleri(p.sahip).hal === 'yeniden_isle');

const adiyla = ({ no, mrb }: PaySahibi): string => (mrb === '' ? no : `${no} (${mrb})`);
const LOTA_AC = 'Kararı için bu lota uygunsuzluk açın.';
// Kırmızı kalan payın nedeni; adet cümlenin başına gelir. null: genel cümle.
export function kalanCumlesi(p: RedPayi, engel: Engel | null, sahipleri: PaySahipleri, son: 'kalır' | 'kaldı'): string | null {
  if (p.tur === 'baska') return p.turetilen === undefined ? null : `${p.neden === 'diger' ? 'başka kararla ayrılmış' : 'reddedilmiş'} malzemeden yapıldı, kırmızı ${son}.`;
  if (p.tur === 'sayim') return p.turetilen === undefined ? null : `sayımda bulunmuş malzemeden yapıldı, kırmızı ${son}.`;
  if (engel === null) return null;
  const s = sahipleri(engel.sahip), malzemesi = s.hal === 'silinmis' ? 'silinmiş bir uygunsuzluğun malzemesinden' : `${adiyla(s)} ile ayrılan malzemeden`;
  switch (engel.neden) {
    case 'hatali': return `${s.no} ile ayrılmış, kararı hatalı parça kaydında, kırmızı ${son}.`;
    case 'acik': return `${s.no} açık olduğu için kırmızı ${son}; o kapanırken sorulur.`;
    case 'karardan_sonra': return `${adiyla(s)} kararından sonra bu malzemeden yapıldı, kırmızı ${son}.`;
    case 'an_bilinmiyor': return `${malzemesi} yapıldı; karardan önce mi sonra mı bilinmiyor, kırmızı ${son}.`;
    case 'lota_uygunsuzluk': return p.turetilen === undefined ? `${adiyla(s)} ile ayrılmış, kırmızı ${son}. ${KONTROL_YOLU}` : `${malzemesi} yapıldı, kırmızı ${son}. ${LOTA_AC}`;
    case 'sayan': return `${adiyla(s)} ${p.turetilen === undefined ? 'kaydında da sayılı' : 'kaydının saydığı lottan yapıldı'}, kırmızı ${son}. ${LOTA_AC}`;
    case 'karar': return null;
  }
}
// Bırakılabilecek payın nereden geldiği.
export function kaynakCumlesi(p: RedPayi, sahipleri: PaySahipleri, lotAdi: (partiId: number) => string): string | null {
  const soy = (p.turetilen ?? []).filter((s) => s.partiId !== null);
  if (soy.length > 0) {
    return `${soy.map((s) => {
      const u = sahipleri(s.sahip);
      return u.hal === 'kapanan' ? `${lotAdi(s.partiId!)} malzemesinden` : u.hal === 'silinmis' ? 'silinmiş bir uygunsuzluğun malzemesinden' : `${adiyla(u)} ile ayrılan malzemeden`;
    }).join(' ve ')} yapıldı.`;
  }
  if (p.tur === 'sayim' && p.turetilen !== undefined) return 'sayımda bulunmuş malzemeden yapıldı.';
  const s = p.sahip === null ? null : sahipleri(p.sahip);
  return s?.hal === 'yeniden_isle' ? `${adiyla(s)} ile ayrılmış; kontrolü geçtiyse yazın.` : null;
}
export const ayrilmisCumlesi = (s: PaySahibi): string => `${adiyla(s)} ile ayrılmıştı.`;
// Lotta sağlam parça da kontrolü beklenen de varsa tek alana ikisinin toplamı yazılır.
// yenidenIslenen: "Yeniden işle" ile kapanmış kayıtlarda da sayılan, kontrolü beklenen adet.
export function toplamCumlesi(l: readonly BirakmaPayi[], sahipleri: PaySahipleri, enCok: bigint, metin: (m: bigint) => string, yenidenIslenen = 0n): string | null {
  const birakilan = l.filter((p) => p.hal !== 'reddedilmis');
  const saglam = birakilan.filter((p) => !adediYazilir(p, sahipleri)).reduce((t, p) => t + p.miktar, 0n) - yenidenIslenen;
  if (saglam <= 0n || saglam >= enCok) return null;
  return `${metin(saglam)} sağlam + kontrolü geçeni yazın; hepsi geçtiyse ${metin(enCok)}.`;
}
// Bırakmayan kararla kapanışta: bu malzemeden yapılmış ve kontrolünü bekleyen parça.
export const yapilmisKaldi = `bu malzemeden yapılmış, kırmızı kaldı. ${LOTA_AC}`;
// Aynı lotun öteki kaydının malzemesinden yapılmışsa o kaydın kararına göre: karardan sonra yapılanı ürünün kendi uygunsuzluğu da bırakmaz.
export function yapilmisKalanCumlesi(p: RedPayi, sahipleri: PaySahipleri): string {
  const engel = birakmaEngeli(p, true, sahipleri);
  return (engel === null ? null : kalanCumlesi(p, engel, sahipleri, 'kaldı')) ?? yapilmisKaldi;
}
export const kontrolBekler = (s: PaySahibi): string => `${adiyla(s)} ile ayrılmış, kırmızı kaldı. ${KONTROL_YOLU}`;
export const KONTROL_YOLU = `Kontrolü geçince bu lota yeni uygunsuzluk açıp "${YENIDEN_ISLE}" ile kapatın.`;
// Kapanışta bırakılmayan parçayı artık açık bir kayıt tutmaz; sonradan yalnız lotun yeni uygunsuzluğu sorar.
export const BIRAKMA_YOLU = 'Sonradan bırakmak için bu lota yeni uygunsuzluk açın.';
