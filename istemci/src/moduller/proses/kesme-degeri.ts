import {
  capliSinif, KESME_CAP_EN_COK, KESME_ILERLEME_EN_COK, KESME_KAYNAK_EN_AZ, KESME_KAYNAK_EN_COK, KESME_VC_EN_COK,
  type KesmeIslemesi, type KesmeMalzemeGrubu, type KesmeTakimSinifi, type TakimMalzemesi,
} from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import type { KesmeDegeri } from '#paylasilan/sozlesme/proses-kesme.ts';
import { sayiCoz, type DuzenSutunu } from '../../ortak/arayuz/index.ts';

export const MALZEME_GRUBU_ADI: Readonly<Record<KesmeMalzemeGrubu, string>> = {
  P: 'P · Çelik', M: 'M · Paslanmaz', K: 'K · Dökme demir', N: 'N · Alüminyum / demir dışı', S: 'S · Süper alaşım / titanyum', H: 'H · Sertleştirilmiş',
};
const TAKIM_SINIFI_ADI: Readonly<Record<KesmeTakimSinifi, string>> = { matkap: 'Matkap', rayba: 'Rayba', freze: 'Freze', 'kesici-uc': 'Kesici uç' };
export const TAKIM_MALZEMESI_ADI: Readonly<Record<TakimMalzemesi, string>> = {
  hss: 'HSS', karbur: 'Karbür', 'kaplamali-karbur': 'Kaplamalı karbür', seramik: 'Seramik', cbn: 'CBN', pcd: 'PCD',
};
export const ISLEME_ADI: Readonly<Record<KesmeIslemesi, string>> = { ayrimsiz: 'Ayrımsız', kaba: 'Kaba', finis: 'Finiş' };

// Hücrelerin metni; yazılan yanlış metin de satırda kalır ki kullanıcı düzeltebilsin.
export interface KesmeHucreleri {
  takimSinifi: string; capAlt: string; capUst: string; takimMalzemesi: string; isleme: string; vc: string; ilerleme: string; kaynak: string;
}
export type KesmeSutunu = keyof KesmeHucreleri;
export interface KesmeSatiri {
  anahtar: string;
  // Henüz sunucuda olmayan satırda null.
  kayit: { id: number; surum: number } | null;
  malzemeGrubu: KesmeMalzemeGrubu;
  aktif: boolean;
  hucreler: KesmeHucreleri;
  // Yalnız sunucudan gelen satırda; düzenlenirken karşılaştırılmaz ve gönderilmez.
  iz?: KayitIzi | undefined;
}

const secenekler = (ad: Readonly<Record<string, string>>) => Object.entries(ad).map(([deger, baslik]) => ({ deger, baslik }));
export const KESME_SUTUNLARI: readonly (DuzenSutunu & { anahtar: KesmeSutunu })[] = [
  { anahtar: 'takimSinifi', baslik: 'Takım', tur: 'secim', acilir: true, secenekler: secenekler(TAKIM_SINIFI_ADI) },
  { anahtar: 'capAlt', baslik: 'Çap en az', tur: 'sayi' },
  { anahtar: 'capUst', baslik: 'Çap en çok', tur: 'sayi' },
  { anahtar: 'takimMalzemesi', baslik: 'Takım malzemesi', tur: 'secim', acilir: true, secenekler: secenekler(TAKIM_MALZEMESI_ADI) },
  { anahtar: 'isleme', baslik: 'İşleme', tur: 'secim', acilir: true, secenekler: secenekler(ISLEME_ADI) },
  { anahtar: 'vc', baslik: 'Hız (m/dk)', tur: 'sayi' },
  { anahtar: 'ilerleme', baslik: 'İlerleme', tur: 'sayi' },
  { anahtar: 'kaynak', baslik: 'Kaynak', tur: 'metin' },
];

const sayiYaz = (x: number | null): string => (x === null ? '' : String(x).replace('.', ','));
// Takım seçilmeden birim belli değildir; frezede diş başına yazılır.
export const ilerlemeBirimi = ({ hucreler: h }: KesmeSatiri): string => (h.takimSinifi === '' ? '' : h.takimSinifi === 'freze' ? 'mm/diş' : 'mm/dev');
const capsiz = (sinif: string): boolean => sinif !== '' && !capliSinif(sinif as KesmeTakimSinifi);

export const satirYap = (d: KesmeDegeri, anahtar: string): KesmeSatiri => ({
  anahtar, kayit: { id: d.id, surum: d.surum }, malzemeGrubu: d.malzemeGrubu, aktif: d.aktif, iz: d.iz,
  hucreler: {
    takimSinifi: d.takimSinifi, capAlt: sayiYaz(d.capAlt), capUst: sayiYaz(d.capUst), takimMalzemesi: d.takimMalzemesi, isleme: d.isleme,
    vc: sayiYaz(d.vc), ilerleme: sayiYaz(d.ilerleme), kaynak: d.kaynak,
  },
});

// Takım ve takım malzemesi boş gelir: hazır seçili gelen değer fark edilmeden kaydedilir, HSS takıma karbür değeri takımı kırar.
export const bosSatir = (anahtar: string, malzemeGrubu: KesmeMalzemeGrubu): KesmeSatiri => ({
  anahtar, kayit: null, malzemeGrubu, aktif: true,
  hucreler: { takimSinifi: '', capAlt: '', capUst: '', takimMalzemesi: '', isleme: 'ayrimsiz', vc: '', ilerleme: '', kaynak: '' },
});

export const ayniMi = (a: KesmeSatiri, b: KesmeSatiri): boolean =>
  a.aktif === b.aktif && KESME_SUTUNLARI.every((s) => a.hucreler[s.anahtar] === b.hucreler[s.anahtar]);

// Kesici uçta çap parçanındır, takımın değil.
export const hucreKapali = (s: KesmeSatiri, sutun: string): boolean => (sutun === 'capAlt' || sutun === 'capUst') && capsiz(s.hucreler.takimSinifi);

export function hucreYaz(s: KesmeSatiri, sutun: KesmeSutunu, deger: string): KesmeSatiri {
  const hucreler = { ...s.hucreler, [sutun]: deger.trim() };
  if (capsiz(hucreler.takimSinifi)) { hucreler.capAlt = ''; hucreler.capUst = ''; }
  // Değer ve kaynağı yazıldığı takımındır: matkabın mm/dev'i frezede mm/diş sayılır, karbürün hızı HSS'yi yakar.
  if ((sutun === 'takimSinifi' || sutun === 'takimMalzemesi') && s.hucreler[sutun] !== '') { hucreler.vc = ''; hucreler.ilerleme = ''; hucreler.kaynak = ''; }
  return { ...s, hucreler };
}

function sayiHatasi(metin: string, enCok: number, bos: string): string | null {
  const x = sayiCoz(metin);
  if (x === null) return bos;
  if (Number.isNaN(x)) return 'Sayı okunamadı';
  return x > 0 && x <= enCok ? null : `0 ile ${String(enCok)} arası`;
}

export type KesmeHatalari = Partial<Record<KesmeSutunu, string>>;

export function satirHatalari({ hucreler: h }: KesmeSatiri): KesmeHatalari {
  const capAlt = capsiz(h.takimSinifi) ? null : sayiHatasi(h.capAlt, KESME_CAP_EN_COK, 'Çap girin');
  const capUst = capsiz(h.takimSinifi) ? null
    : sayiHatasi(h.capUst, KESME_CAP_EN_COK, 'Çap girin') ?? (capAlt === null && sayiCoz(h.capUst)! < sayiCoz(h.capAlt)! ? 'En azdan küçük' : null);
  const hatalar: Record<KesmeSutunu, string | null> = {
    takimSinifi: h.takimSinifi in TAKIM_SINIFI_ADI ? null : 'Seçin',
    capAlt, capUst,
    takimMalzemesi: h.takimMalzemesi in TAKIM_MALZEMESI_ADI ? null : 'Seçin',
    isleme: h.isleme in ISLEME_ADI ? null : 'Seçin',
    vc: sayiHatasi(h.vc, KESME_VC_EN_COK, 'Hız girin'),
    ilerleme: sayiHatasi(h.ilerleme, KESME_ILERLEME_EN_COK, 'İlerleme girin'),
    kaynak: h.kaynak.length < KESME_KAYNAK_EN_AZ ? 'Kaynağı yazın' : h.kaynak.length > KESME_KAYNAK_EN_COK ? `En çok ${String(KESME_KAYNAK_EN_COK)} harf` : null,
  };
  return Object.fromEntries(Object.entries(hatalar).filter(([, e]) => e !== null)) as KesmeHatalari;
}

// Yalnız hatasız satır için çağrılır.
export function satirGovdesi({ malzemeGrubu, hucreler: h }: KesmeSatiri) {
  return {
    malzemeGrubu, takimSinifi: h.takimSinifi, capAlt: sayiCoz(h.capAlt), capUst: sayiCoz(h.capUst), takimMalzemesi: h.takimMalzemesi, isleme: h.isleme,
    vc: sayiCoz(h.vc), ilerleme: sayiCoz(h.ilerleme), kaynak: h.kaynak,
  };
}

// "Matkap Ø5-10 Kaba", "Kesici uç Ayrımsız"; takımı seçilmemiş satırda "Yeni satır".
export function satirAdi({ hucreler: h }: KesmeSatiri): string {
  if (!(h.takimSinifi in TAKIM_SINIFI_ADI)) return 'Yeni satır';
  const cap = h.capAlt === '' || h.capUst === '' ? '' : ` Ø${h.capAlt === h.capUst ? h.capAlt : `${h.capAlt}-${h.capUst}`}`;
  return `${TAKIM_SINIFI_ADI[h.takimSinifi as KesmeTakimSinifi]}${cap} ${ISLEME_ADI[h.isleme as KesmeIslemesi] ?? ''}`.trim();
}
