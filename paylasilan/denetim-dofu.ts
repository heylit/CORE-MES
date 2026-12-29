// Denetim bulgusunun DÖF'ü ayrı izinle kapanır; sunucu ve ekran aynı eksikleri söylesin diye kural ortaktır.
export const DENETIM_DOFU_KAYNAGI = 'denetim-hazirlik';
export interface DenetimDofuAlanlari {
  kaynak?: unknown; kaynakAnahtari?: unknown; adim?: unknown; kokNeden?: unknown; aksiyon?: unknown; etkinlik?: unknown; etkinlikKanit?: unknown;
}
const dolu = (d: unknown): boolean => typeof d === 'string' && d.trim() !== '';

export const denetimDofuMu = (g: DenetimDofuAlanlari | null): boolean => g?.kaynak === DENETIM_DOFU_KAYNAGI;

// Anahtar `<denetim no>|<soru kimliği>`; eski denetim kaydından açılan DÖF'ün anahtarı başka biçimdedir, denetim numarası yoktur.
export const dofunDenetimNosu = (g: DenetimDofuAlanlari): string | null => /^([^|]+)\|[1-9]\d*$/.exec(String(g.kaynakAnahtari ?? ''))?.[1] ?? null;

export const denetimDofuEksikleri = (g: DenetimDofuAlanlari, ekVar: boolean): string[] => [
  ...((Number(g.adim ?? 0) || 0) < 8 ? ['8 adımın tamamı'] : []), ...(dolu(g.kokNeden) ? [] : ['kök neden']), ...(dolu(g.aksiyon) ? [] : ['yapılan faaliyet']),
  ...(g.etkinlik === 'Etkin' ? [] : ['etkinlik doğrulaması "Etkin"']), ...(dolu(g.etkinlikKanit) || ekVar ? [] : ['doğrulama kanıtı (yazı ya da ek)']),
];
