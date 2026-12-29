import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';

// 4248 E2: Üretim akışının "Emre göre" görünümü (emir > operasyon > kayıt) ve grup toplamları. Saf; ekran UretimAkisi.tsx'te.
// Toplamlar ekrandaki satırlardandır (süzülmüş ve sayfalı listede görünen kadar).

export const EMIRSIZ = 'Emirsiz';
export const EMIR_KAYDI = 'Emir kaydı';

export const emirAnahtari = (s: UretimAkisiSatiri): string => s.emir?.no ?? EMIRSIZ;
export const operasyonAnahtari = (s: UretimAkisiSatiri): string => (s.adim === null ? EMIR_KAYDI : `OP ${String(s.adim.opNo)} ${s.adim.ad}`);
export const grupYolu = (s: UretimAkisiSatiri): readonly string[] => [emirAnahtari(s), operasyonAnahtari(s)];

// Yalnız yazılmış adetler toplanır: reddedilen, bekleyen, eşlenemeyen satırın ve geri alınan bitişin adedi üretime girmemiştir. Nötrlenen
// sayım toplanır: eksi adetli ters kaydı ayrı satırdır, ikisi birbirini götürür.
export const sayilir = (s: UretimAkisiSatiri): boolean =>
  s.sonuc === 'yazildi' || s.sonuc === 'engel_asildi' || (s.sonuc === 'geri_alindi' && s.asama === 'uretim' && s.bitis === null);

// Bitirme satırının sağlamı operasyonun sayımlarının toplamıdır, onlarla bir daha toplanmaz. Sayımı olmayan operasyonda tek adet odur.
export function saglamToplami(satirlar: readonly UretimAkisiSatiri[]): number {
  const sayimli = new Set(satirlar.filter((s) => s.bitis === null && s.saglam !== null).map(operasyonKimligi));
  return satirlar.reduce((t, s) => t + (s.bitis !== null && sayimli.has(operasyonKimligi(s)) ? 0 : s.saglam ?? 0), 0);
}
const operasyonKimligi = (s: UretimAkisiSatiri): string => `${emirAnahtari(s)}/${String(s.adim?.id ?? '')}`;

// Emirler emir numarasına, operasyonlar operasyon sırasına göre; emirsiz satırlar sonda; grup içinde gelen sıra (yeniden eskiye) korunur.
export function emreGoreSirala(satirlar: readonly UretimAkisiSatiri[]): UretimAkisiSatiri[] {
  const opSira = (s: UretimAkisiSatiri) => s.adim?.opNo ?? -1;
  return satirlar.map((s, i) => ({ s, i })).sort((a, b) => {
    const ea = a.s.emir === null, eb = b.s.emir === null;
    if (ea !== eb) return ea ? 1 : -1;
    return emirAnahtari(a.s).localeCompare(emirAnahtari(b.s), 'tr', { numeric: true }) || opSira(a.s) - opSira(b.s) || a.i - b.i;
  }).map((x) => x.s);
}

export interface GrupToplami {
  saglam: number;
  hurda: number;
  // Yalnız emir düzeyinde: son operasyonun sağlamı. Emirde operasyonların sağlamı toplanmaz (aynı parça her operasyonda yeniden sayılır).
  biten: number | null;
  // Gruptaki bütün satırlar (reddedilen ve bekleyen dahil); başlıkta "n kayıt".
  kayit: number;
}

export function grupToplami(satirlar: readonly UretimAkisiSatiri[], yol: readonly string[]): GrupToplami {
  const grupta = satirlar.filter((s) => emirAnahtari(s) === yol[0] && (yol.length < 2 || operasyonAnahtari(s) === yol[1]));
  const icinde = grupta.filter(sayilir);
  const kayit = grupta.length;
  const saglam = saglamToplami(icinde);
  const hurda = icinde.reduce((t, s) => t + (s.hurda ?? 0), 0);
  if (yol.length >= 2) return { saglam, hurda, biten: null, kayit };
  const ops = icinde.filter((s) => s.adim !== null && s.saglam !== null).map((s) => s.adim!.opNo);
  const son = ops.length === 0 ? null : Math.max(...ops);
  return { saglam, hurda, biten: son === null ? null : saglamToplami(icinde.filter((s) => s.adim?.opNo === son)), kayit };
}
