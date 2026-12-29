import type { SMARTES_ESKI_ACIK_DURUMLARI, SMARTES_ESKI_ACIK_NEDENLERI } from '#paylasilan/sozlesme/smartes-eski-acik.ts';
import { kendiligindenKapanirMi } from '../elle-gonderim/kurallar.ts';

type Adim = { durum: string; emirDurumu: string } | undefined;
// Kapanışı bekleyen iş neden kapanacak; null: iş yürüyor ya da elle kipte SmartES'te olduğu gibi kalır.
export function eskiAcikNedeni(a: Adim, o: { elle: boolean; listede: boolean }): (typeof SMARTES_ESKI_ACIK_NEDENLERI)[number] | null {
  if (a === undefined) return 'silindi';
  if (kendiligindenKapanirMi(a)) return a.durum === 'tamam' ? 'bitti' : a.durum === 'iptal' || a.emirDurumu === 'iptal' ? 'iptal' : 'bitti';
  return o.elle || o.listede ? null : 'liste-disi';
}

// İstenmiş işin kapanışı sırada mı, olmadı mı. Yeniden denenecek an geçtiyse sıradadır; kesin rette an yoktur.
export function eskiAcikDurumu(g: { durum: string; sonrakiDeneme: Date | null }, istendi: Date | null, simdi: Date): (typeof SMARTES_ESKI_ACIK_DURUMLARI)[number] {
  if (istendi === null) return 'bekliyor';
  return g.durum === 'hata' && (g.sonrakiDeneme === null || g.sonrakiDeneme > simdi) ? 'olmadi' : 'sirada';
}
