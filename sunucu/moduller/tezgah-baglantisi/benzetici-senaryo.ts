import type { SahteAlan, SahteTezgah } from './sahte-mtconnect.ts';

// Tezgâh benzeticisinin senaryoları (kart 4347). Cihaz, program ve iş adları uydurmadır (ORN-). Bir senaryo tezgâhların ilk hâlini, zamana
// göre sıralı değişiklikleri ve bu değişikliklerden CORE'un çıkarması gereken sayımı taşır; kabul testi beklenen sayımı ölçer.

export type BenzeticiDegisikligi =
  | { tur: 'alan'; tezgah: number; alanlar: Partial<Record<SahteAlan, string | undefined>> }
  | { tur: 'kosul'; tezgah: number; kosullar: NonNullable<SahteTezgah['kosullar']> }
  // Servis yeniden başlar: instanceId değişir, sıra baştan.
  | { tur: 'yeniden-basla' };

export interface BenzeticiAdimi {
  // Senaryo başından saniye.
  saniye: number;
  degisiklik: BenzeticiDegisikligi;
}

export interface BeklenenSayim {
  tezgah: string;
  // Üretim sayılan artışların toplamı (çevrimde parça çarpılmadan) ve deneme/ayar sayılanlar.
  uretimArtisi: number;
  denemeArtisi: number;
  geriGitti: boolean;
}

export interface Senaryo {
  ad: string;
  baslik: string;
  aciklama: string;
  tezgahlar: SahteTezgah[];
  adimlar: BenzeticiAdimi[];
  beklenen: BeklenenSayim[];
}

export const ORN_PROGRAM = 'ORN-P-100-OP10.NC';

// Bir çevrim: tezgâh çalışır, süre dolunca bekler ve sayaç bir artar.
export function cevrimler(tezgah: number, basSaniye: number, adet: number, sureSaniye: number, ilkSayac: number): BenzeticiAdimi[] {
  return Array.from({ length: adet }, (_x, i) => {
    const bas = basSaniye + i * (sureSaniye + 10);
    return [
      { saniye: bas, degisiklik: { tur: 'alan', tezgah, alanlar: { calisma: 'ACTIVE' } } },
      { saniye: bas + sureSaniye, degisiklik: { tur: 'alan', tezgah, alanlar: { calisma: 'READY', sayac: String(ilkSayac + i + 1) } } },
    ] satisfies BenzeticiAdimi[];
  }).flat();
}

const tezgah = (ad: string, ek: Partial<SahteTezgah> = {}): SahteTezgah =>
  ({ ad, calisma: 'READY', mod: 'AUTOMATIC', program: ORN_PROGRAM, sayac: '100', ...ek });

const normal: Senaryo = {
  ad: 'normal',
  baslik: 'Normal üretim',
  aciklama: 'Otomatik kipte beş çevrim; her çevrim sonunda sayaç bir artar (M30).',
  tezgahlar: [tezgah('ORN-B01')],
  adimlar: cevrimler(0, 10, 5, 60, 100),
  beklenen: [{ tezgah: 'ORN-B01', uretimArtisi: 5, denemeArtisi: 0, geriGitti: false }],
};

export const SENARYOLAR: readonly Senaryo[] = [normal];

export const senaryoBul = (ad: string): Senaryo | undefined => SENARYOLAR.find((s) => s.ad === ad);
