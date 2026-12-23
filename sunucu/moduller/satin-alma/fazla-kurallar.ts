import { olcekle } from '#paylasilan/ondalik.ts';
import { FAZLA_BASAMAGI, yuvarlamaPayi, type FazlaDurumu } from '#paylasilan/sozlesme/fazla.ts';
import { fazlaTeslim, ondalikTopla } from './kurallar.ts';

// 4827: siparişten fazla teslimin tek hesabı; satın alma, mal kabul ve depo işleri aynı sonucu okur.
export interface TeslimNeti { net: string; stokNet: string; stoksuz: boolean }
export interface FazlaHesabi { gerceklesen: string | null; fazla: string | null; karsilastirilamadi: boolean }
const kucuk = (b: string | null | undefined): string => (b ?? '').trim().toLocaleLowerCase('tr-TR');

// islenenBirimi: fason satırında dönen parçanın stok birimi. Sipariş başka birimdeyse ve stok karşılığı ayrı yazılmamış teslim varsa o teslim
// stok birimiyle yazılmış eski kayıttır (100 adet "100 kg"); fark gerçek değildir, sayı uydurulmaz.
export function fazlaHesabi(s: { miktar: string; birim: string; islenenBirimi: string | null }, teslimler: readonly TeslimNeti[]): FazlaHesabi {
  if (teslimler.length === 0) return { gerceklesen: null, fazla: null, karsilastirilamadi: false };
  const gerceklesen = ondalikTopla(teslimler.map((t) => t.net));
  const ham = fazlaTeslim(s.miktar, gerceklesen);
  if (ham === null) return { gerceklesen, fazla: null, karsilastirilamadi: false };
  if (s.islenenBirimi !== null && kucuk(s.islenenBirimi) !== kucuk(s.birim) && teslimler.some((t) => t.stoksuz)) return { gerceklesen, fazla: null, karsilastirilamadi: true };
  const pay = teslimler.reduce((n, t) => { const p = t.stoksuz ? 0n : yuvarlamaPayi(t.net, t.stokNet); return p > n ? p : n; }, 0n);
  return { gerceklesen, fazla: olcekle(ham, FAZLA_BASAMAGI) > pay ? ham : null, karsilastirilamadi: false };
}

// Kabul, kişinin gördüğü fazla içindir. Sipariş miktarı değiştiyse, kabulden sonra bir işlem teslimi artırdıysa (düzeltme değil yeni mal) ya
// da fazla arada kapandıysa geçmez. Düzeltmeyle azalan fazlada geçerliliğini korur.
export function fazlaKabuluGecerliMi(kabul: { siparisMiktari: string; fazla: string; sonraki: readonly string[] }, simdi: { miktar: string; fazla: string }): boolean {
  const n = (x: string): bigint => olcekle(x, FAZLA_BASAMAGI);
  if (n(kabul.siparisMiktari) !== n(simdi.miktar) || n(simdi.fazla) > n(kabul.fazla)) return false;
  let kalan = n(kabul.fazla);
  for (const x of kabul.sonraki) {
    kalan += n(x);
    if (n(x) > 0n || kalan <= 0n) return false;
  }
  return true;
}

export const fazlaDurumu = (f: { fazla: string | null; fazlaKabul: boolean; karsilastirilamadi: boolean; acikBildirim: boolean }): FazlaDurumu =>
  ((f.fazla !== null && !f.fazlaKabul) || f.acikBildirim ? 'acik' : f.karsilastirilamadi ? 'karsilastirilamadi' : 'kabul');

export const FAZLA_DEGISTI = 'Fazla bu arada değişti; güncel sayıya bakıp yeniden onaylayın.';
export const FAZLA_YOK = 'Bu kalemde açık fazla yok.';
