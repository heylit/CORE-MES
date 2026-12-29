import { alan, liste, sayi } from '../senaryolar/uretim.ts';
import { PARCA_BASI_KG } from '../tiklama/hazirlik.ts';
import type { Istemci } from '../tiklama/istemci.ts';

export interface EmrinLotu { id: number; no: string; kaliteLotu: string | null; adet: number }

// Adet, lotun gözlerdeki kilogramından okunur (sipariş sonuna kadar parça hammadde kartında durur); lot satırının kendi adedi doğduğu andakidir.
export async function emrinLotlari(i: Istemci, emirId: number): Promise<EmrinLotu[]> {
  return liste(await i.oku('ornek.depo', '/stok/uretim-lotlari'), 'lotlar').filter((x) => alan(x, 'uretimEmriId') === emirId).map((x) => ({
    id: sayi(x, 'id'), no: String(alan(x, 'lotNo')), kaliteLotu: (alan(x, 'kaliteLotu') ?? null) as string | null,
    adet: liste(x, 'stok').reduce((n: number, b) => n + Number(alan(b, 'miktar')), 0) / PARCA_BASI_KG,
  })).sort((a, b) => a.no.localeCompare(b.no, 'tr'));
}
