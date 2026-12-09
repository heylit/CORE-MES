import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';

// 4248 E2: Üretim akışının "Emre göre" görünümü (emir > operasyon > kayıt) ve grup toplamları. Saf; ekran UretimAkisi.tsx'te.
// Toplamlar ekrandaki satırlardandır (süzülmüş ve sayfalı listede görünen kadar).

export const EMIRSIZ = 'Emirsiz';
export const EMIR_KAYDI = 'Emir kaydı';

export const emirAnahtari = (s: UretimAkisiSatiri): string => s.emir?.no ?? EMIRSIZ;
export const operasyonAnahtari = (s: UretimAkisiSatiri): string => (s.adim === null ? EMIR_KAYDI : `OP ${String(s.adim.opNo)} ${s.adim.ad}`);
export const grupYolu = (s: UretimAkisiSatiri): readonly string[] => [emirAnahtari(s), operasyonAnahtari(s)];

// Yalnız yazılmış adetler toplanır: reddedilen, bekleyen, eşlenemeyen ve geri alınan satırın adedi üretime girmemiştir.
const sayilir = (s: UretimAkisiSatiri): boolean => s.sonuc === 'yazildi' || s.sonuc === 'engel_asildi';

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
  const topla = (l: readonly UretimAkisiSatiri[], k: 'saglam' | 'hurda') => l.reduce((t, s) => t + (s[k] ?? 0), 0);
  const hurda = topla(icinde, 'hurda');
  if (yol.length >= 2) return { saglam: topla(icinde, 'saglam'), hurda, biten: null, kayit };
  const ops = icinde.filter((s) => s.adim !== null && s.saglam !== null).map((s) => s.adim!.opNo);
  const son = ops.length === 0 ? null : Math.max(...ops);
  return { saglam: topla(icinde, 'saglam'), hurda, biten: son === null ? null : topla(icinde.filter((s) => s.adim?.opNo === son), 'saglam'), kayit };
}
