import type { KosuKaydi } from '../kayit.ts';
import type { Denetci } from './denetci.ts';
import type { An, KuralSonucu } from './kural.ts';
import type { AdimSatiri, Sonuc } from '../sozlesme.ts';

export const DENETCI_SENARYOSU = 'denetci';
export const KOSMADI = 'denetçi koşmadı';
const AZAMI_BULGU = 10;

// Koşamayan kural "düştü" değildir: uygulamada hata bulunmadı, denetçi bozuk. Yine de koşu yeşil olmaz.
export const robotSonucu = (s: KuralSonucu): Sonuc => (s.sonuc === 'ihlal' ? 'dustu' : s.sonuc === 'gecti' ? 'gecti' : 'denenmedi');

const ileti = (s: KuralSonucu): string => [
  ...s.bulgular.slice(0, AZAMI_BULGU).map((b) => `${b.yer}: beklenen ${b.beklenen}, gelen ${b.gelen}`),
  ...(s.bulgular.length > AZAMI_BULGU ? [`... ${String(s.bulgular.length - AZAMI_BULGU)} bulgu daha`] : []),
  s.sonuc === 'kosmadi' ? `${KOSMADI}: ${s.ileti ?? ''}` : [`${String(s.denetlenen)} ${s.birim}`, s.ileti].filter((x) => x !== null).join('; '),
].join('\n');

export const bosKuralMi = (a: Pick<AdimSatiri, 'senaryo' | 'sonuc' | 'ileti'>): boolean => a.senaryo === DENETCI_SENARYOSU && a.sonuc === 'denenmedi' && a.ileti?.startsWith(KOSMADI) !== true;

// Senaryo sonunda, gün sonunda ya da rastgele dizinin her adımında aynı satır biçimi yazılır. İhlal sayısı döner.
export async function denetle(a: { kayit: KosuKaydi; denetci: Denetci; gun: number; an: An; kurallar?: readonly string[] }): Promise<number> {
  const bas = Date.now();
  const sonuclar = await a.denetci.kos({ an: a.an, ...(a.kurallar === undefined ? {} : { kurallar: a.kurallar }) });
  const sure = Math.round((Date.now() - bas) / Math.max(1, sonuclar.length));
  for (const s of sonuclar) {
    a.kayit.adim({
      gun: a.gun, rol: DENETCI_SENARYOSU, senaryo: DENETCI_SENARYOSU, adim: `${s.no} ${s.ad}`, tur: 'degismez', sonuc: robotSonucu(s), sureMs: sure,
      yontem: null, yol: null, beklenen: '0 ihlal', gelen: `${String(s.bulgular.length)} ihlal`, ileti: ileti(s), ek: [],
    });
  }
  return sonuclar.filter((s) => s.sonuc === 'ihlal').length;
}
