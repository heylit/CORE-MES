import type { FasonIsi, OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { birimliMiktar } from './gorunum.ts';

// 5417, 5415 D10: okutulan parçanın sıradaki fason işi. Satır Depo işlerindekinin aynısıdır; burada yalnız düğmeleri ve yazısı türer.
export interface FasonEylemi { tur: 'fason'; ne: 'teslim-al' | 'alana-al' | 'gonder'; is: FasonIsi; kalemId: number | null }

export const okutulanFasonIsleri = (c: OkutCozCevabi): readonly FasonIsi[] => (c.tur === 'malzeme' || c.tur === 'teslim' ? c.fasonIsleri ?? [] : []);

export function fasonEylemleri(is: FasonIsi): FasonEylemi[] {
  return is.eylemler.flatMap(({ anahtar, kayitId }): FasonEylemi[] => {
    if (anahtar === 'fason-teslim-al') return [{ tur: 'fason', ne: 'teslim-al', is, kalemId: null }];
    if (anahtar === 'alana-al') return [{ tur: 'fason', ne: 'alana-al', is, kalemId: null }];
    if (anahtar === 'fasona-gonder' && is.birak != null) return [{ tur: 'fason', ne: 'gonder', is, kalemId: null }];
    if (anahtar === 'sevk-et' && kayitId !== null) return [{ tur: 'fason', ne: 'gonder', is, kalemId: kayitId }];
    return [];
  });
}

const SIMGE = { 'teslim-al': 'check', 'alana-al': 'pallet', gonder: 'upload' } as const;
const AD = { 'teslim-al': 'Teslim al', 'alana-al': 'Sevkiyat alanına al', gonder: 'Gönder' } as const;
export const birakilanAdet = (is: FasonIsi, konumId?: number): number => (konumId === undefined ? is.birakilan?.adet : is.birakilan?.yerler.find((y) => y.konumId === konumId)?.adet) ?? 0;
export const fasonMiktari = (is: FasonIsi): string | null => (is.miktar === null ? null : birimliMiktar(is.miktar, is.birim));
// Gönderilen, okutulan parçanın değil işin bekleyen adedidir; adet bu yüzden düğmede yazar.
// konumId: okutulan parçanın yeri; "Teslim al" yalnız o yerdeki adedi söyler.
export function fasonDugmesi({ ne, is }: FasonEylemi, konumId?: number): { ad: string; alt: string; simge: (typeof SIMGE)[FasonEylemi['ne']] } {
  const alt = ne === 'teslim-al' ? (is.birakilan ? birimliMiktar(String(birakilanAdet(is, konumId)), 'adet') : '')
    : ne === 'alana-al' ? 'Adet açılan pencerede' : [fasonMiktari(is), is.nereye].filter(Boolean).join(' · ');
  return { ad: AD[ne], alt, simge: SIMGE[ne] };
}

// Tek satırlık düğme: işin adedi yalnız "Gönder"de yazar, ötekilerde pencerede seçilir.
export const fasonDugmeYazisi = (e: FasonEylemi): string => [AD[e.ne], e.ne === 'gonder' ? fasonMiktari(e.is) : null].filter(Boolean).join(' · ');
export const fasonBekledigi = (is: FasonIsi): string | null => [is.neden, is.birakilan?.bilgi].filter(Boolean).join(' ') || null;

// Tek satırda: kaç, nerede, hangi operasyon için nereye gidecek, neyi bekliyor.
export function fasonIsiMetni(is: FasonIsi): string {
  const op = is.emir?.opNo == null ? '' : `OP ${String(is.emir.opNo)} için `;
  return `${[fasonMiktari(is), is.nereden].filter(Boolean).join(', ') || 'Parça'}. ${op}fasona gidecek${is.nereye === null ? '' : `: ${is.nereye}`.replace(/\.$/, '')}.${fasonBekledigi(is) === null ? '' : ` ${fasonBekledigi(is)!}`}`;
}
// "İsteyen yok" ya da "açık teslim değil" depocuya parçanın işi yokmuş gibi görünürdü. Fason işi yoksa null.
export function fasonaGidecekIletisi(ad: string, c: OkutCozCevabi): string | null {
  const isler = okutulanFasonIsleri(c);
  return isler.length === 0 ? null : `${ad}: ${isler.map(fasonIsiMetni).join(' ')} İşi yapmak için Diğer'de okut.`;
}
