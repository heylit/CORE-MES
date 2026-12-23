import type { TiklamaSenaryosu } from './sahne.ts';

export function senaryoSec(hepsi: readonly TiklamaSenaryosu[], suzgec: string | undefined): readonly TiklamaSenaryosu[] {
  const adlar = (suzgec ?? '').split(',').map((a) => a.trim().toLowerCase()).filter((a) => a !== '');
  if (adlar.length === 0) return hepsi;
  const bilinmeyen = adlar.filter((a) => !hepsi.some((s) => s.ad.toLowerCase() === a));
  if (bilinmeyen.length > 0) throw new Error(`Bilinmeyen senaryo: ${bilinmeyen.join(', ')} (${hepsi.map((s) => s.ad).join(', ')})`);
  return hepsi.filter((s) => adlar.includes(s.ad.toLowerCase()));
}

// Süre dolarsa false; bekleyen iş kendi sonunu bulur.
export async function sinirli(is: Promise<unknown>, sureMs: number): Promise<boolean> {
  let zaman: NodeJS.Timeout | undefined;
  const doldu = new Promise<false>((c) => { zaman = setTimeout(() => { c(false); }, sureMs); });
  try {
    return await Promise.race([is.then(() => true as const), doldu]);
  } finally { clearTimeout(zaman); }
}
