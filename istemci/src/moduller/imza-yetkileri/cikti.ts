import {
  GOREVLI_ADLARI, degerYaz, hucreBul, hucreYazisi, sinirDegeri, sonrakiEsik, yetkiGruplari, type ImzaGorevlisi, type ImzaYolu, type YetkiSatiri,
} from '#paylasilan/imza-yetkisi-hesap.ts';
import { IMZA_ROLLERI } from '#paylasilan/imza-yetkisi-sabitleri.ts';
import type { ImzaIsi, ImzaRevizyonu } from '#paylasilan/sozlesme/imza-yetkileri.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';

// Ekranın ve PDF'in ortak yazısı (4674, T18): ikisi de buradan okur, aynı girdide farklı imzalayan yazamazlar.
export const gorevliler = (g: readonly ImzaGorevlisi[]): string => g.map((k) => GOREVLI_ADLARI[k]).join(' ve ');

export interface YolAdimi {
  tur: 'hazirlar' | 'gorus' | 'imza';
  baslik: string;
  kim: string;
  alt: string;
  // Yerinde olmayabilecek imzacı; kurulda ve dönmesi beklenen rolde null.
  gorevli: ImzaGorevlisi | null;
}

export function yolAdimlari(is: ImzaIsi, yol: ImzaYolu): YolAdimi[] {
  const eylemli = (eylem: 'hazirlar' | 'gorus') => IMZA_ROLLERI.filter((r) => hucreBul(is, r)?.eylem === eylem).map((r) => GOREVLI_ADLARI[r]);
  const gorusler = [...eylemli('gorus'), ...(is.gorus === null ? [] : [is.gorus])];
  return [
    { tur: 'hazirlar', baslik: 'Hazırlar', kim: eylemli('hazirlar').join(', ') || 'İşi hazırlayan kişi', alt: 'Hazırlayan imzalayamaz.', gorevli: null },
    ...(gorusler.length === 0 ? [] : [{ tur: 'gorus' as const, baslik: 'Önce görüşü alınır', kim: gorusler.join(', '), alt: '', gorevli: null }]),
    ...yol.imzalar.map((a, sira): YolAdimi => ({
      tur: 'imza', kim: GOREVLI_ADLARI[a.gorevli], gorevli: a.kurul || a.bekler ? null : a.gorevli,
      baslik: `${yol.imzalar.length > 1 ? `${String(sira + 1)}. imza` : 'İmza'}${a.yerine === null ? '' : ', vekil'}`,
      alt: `${a.neden}${a.yedek === null ? '' : ` Yerinde değilse ${GOREVLI_ADLARI[a.yedek]} imzalar.`}`.trim(),
    })),
  ];
}

export function sonrakiYazisi(is: ImzaIsi, deger: bigint | null): string | null {
  const sonraki = deger === null ? null : sonrakiEsik(is, deger);
  return sonraki === null ? null : `${degerYaz(is.olcu, sonraki.esik)} aşılırsa ${gorevliler(sonraki.imzalayanlar)} imzalar.`;
}

export interface YetkiGrubu { baslik: string; satirlar: YetkiSatiri<ImzaIsi>[] }
export function yetkiGrupListesi(isler: readonly ImzaIsi[], gorevli: ImzaGorevlisi): YetkiGrubu[] {
  const g = yetkiGruplari(isler, gorevli);
  const duz = (l: readonly ImzaIsi[]): YetkiSatiri<ImzaIsi>[] => l.map((is) => ({ is, sinir: '', aciklama: '' }));
  return [
    { baslik: 'Onaylar', satirlar: g.onaylar }, { baslik: 'İkinci imzayı atar', satirlar: g.ikinciImza }, { baslik: 'Asıl yokken vekil olarak', satirlar: g.vekil },
    { baslik: 'Hazırlar, onaylayamaz', satirlar: duz(g.hazirlar) }, { baslik: 'Görüş verir', satirlar: duz(g.gorus) },
  ].filter((x) => x.satirlar.length > 0);
}

export const esikYazisi = (is: ImzaIsi): string | null => {
  const esik = sinirDegeri(is.ciftImzaEsigi);
  return esik === null ? null : `${degerYaz(is.olcu, esik)} üstü çift imza`;
};
export const FINANS_DA = '+ Finans Müdürü';

/* ---------------- PDF ---------------- */

export interface PdfKunyesi { alanlar: { etiket: string; deger: string }[]; yururlukte: boolean; kurallar: string[] }
interface Ortak { baslik: string; dosyaAdi: string; kunye: PdfKunyesi }
export interface MatrisHucresi {
  // onay: tek imza; cift: Finans Müdürü ile birlikte; yazi: hazırlar ya da görüş verir.
  ton: 'onay' | 'cift' | 'yazi';
  ust: string;
  alt: string[];
  // Çift imza eşiğinin üstünde kalan kısım.
  esikUstu: string | null;
}
export interface MatrisSatiri { ad: string; alt: string[]; hucreler: (MatrisHucresi | null)[]; gorus: string }
export type ImzaPdfi =
  | Ortak & { tur: 'yol'; is: string; altYazi: string; adimlar: Omit<YolAdimi, 'gorevli'>[]; notlar: string[] }
  | Ortak & { tur: 'rol'; gruplar: { baslik: string; satirlar: { is: string; sinir: string; aciklama: string }[] }[] }
  | Ortak & { tur: 'matris'; roller: string[]; bolumler: { ad: string; satirlar: MatrisSatiri[] }[] };

export interface PdfKaynagi { r: ImzaRevizyonu; bekliyor: boolean }

const kunyesi = ({ r, bekliyor }: PdfKaynagi): PdfKunyesi => ({
  alanlar: [
    ...(r.belgeNo === null ? [] : [{ etiket: 'Doküman no', deger: r.belgeNo }]), { etiket: 'Revizyon', deger: String(r.no) },
    ...(r.yururluk === null ? [] : [{ etiket: 'Yürürlük', deger: tarihMetni(r.yururluk) }]), ...(r.kurulKararNo === null ? [] : [{ etiket: 'Kurul kararı', deger: r.kurulKararNo }]),
    { etiket: 'Durum', deger: bekliyor ? 'Yürürlükte değil' : 'Yürürlükte' },
  ],
  yururlukte: !bekliyor, kurallar: r.kurallar,
});
const dosya = (ad: string, k: PdfKaynagi): string => `${ad} rev ${String(k.r.no)}${k.bekliyor ? ' yürürlükte değil' : ''}`;

export const yolPdfi = (k: PdfKaynagi, is: ImzaIsi, altYazi: string, yol: ImzaYolu, deger: bigint | null): ImzaPdfi => ({
  tur: 'yol', baslik: 'İmza Yolu', dosyaAdi: dosya(`İmza yolu ${is.ad}`, k), kunye: kunyesi(k), is: is.ad, altYazi,
  adimlar: yolAdimlari(is, yol).map(({ gorevli: _gorevli, ...a }) => a), notlar: [...yol.notlar, sonrakiYazisi(is, deger)].filter((n) => n !== null),
});

// Yetkili olduğu iş olmayan görevin kartı basılmaz.
export function rolPdfi(k: PdfKaynagi, gorevli: ImzaGorevlisi): ImzaPdfi | null {
  const gruplar = yetkiGrupListesi(k.r.isler, gorevli);
  if (gruplar.length === 0) return null;
  const ad = GOREVLI_ADLARI[gorevli];
  return {
    tur: 'rol', baslik: `Yetki Kartı: ${ad}`, dosyaAdi: dosya(`Yetki kartı ${ad}`, k), kunye: kunyesi(k),
    gruplar: gruplar.map((g) => ({ baslik: g.baslik, satirlar: g.satirlar.map((s) => ({ is: s.is.ad, sinir: s.sinir, aciklama: s.aciklama })) })),
  };
}

function matrisHucresi(is: ImzaIsi, rol: (typeof IMZA_ROLLERI)[number]): MatrisHucresi | null {
  const y = hucreYazisi(is, rol);
  if (y === null) return null;
  const eylem = hucreBul(is, rol)?.eylem;
  // Her zaman çift imzalı işte sıra hücrede yazar; yazıyla anlatılan iş kimin birlikte imzaladığını kendi söyler.
  const finans = y.ikiImza && is.tur === 'standart' ? [FINANS_DA] : [];
  return { ton: eylem === 'hazirlar' || eylem === 'gorus' ? 'yazi' : y.ikiImza ? 'cift' : 'onay', ust: y.ust, alt: [...finans, ...(y.alt === null ? [] : [y.alt])], esikUstu: y.esikUstu };
}

export function matrisPdfi(k: PdfKaynagi): ImzaPdfi | null {
  const { isler } = k.r;
  if (isler.length === 0) return null;
  return {
    tur: 'matris', baslik: 'İmza ve Onay Yetkileri', dosyaAdi: dosya('İmza yetkileri', k), kunye: kunyesi(k), roller: IMZA_ROLLERI.map((r) => GOREVLI_ADLARI[r]),
    bolumler: [...new Set(isler.map((i) => i.bolum))].map((ad) => ({
      ad,
      satirlar: isler.filter((i) => i.bolum === ad).map((is) => ({
        ad: is.ad, alt: [is.aciklama, esikYazisi(is)].filter((m) => m !== null), hucreler: IMZA_ROLLERI.map((r) => matrisHucresi(is, r)), gorus: is.gorus ?? '',
      })),
    })),
  };
}
