import type { HataliKarari, HataliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import type { CagriSatiri } from '../../../../../../arkon/web/src/data/acik-cagri.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';

// Operatörün bildirdiği hatalı parça ve çağrıların sonucu; yalnız sunucu kaydından okunur. `haber`: karşı taraftan gelen sonucun kimliği
// (kalitenin kararı, çağrıyı alan); sonuç yoksa null. `ileti`: gelince bir kez söylenen cümle; çağrının üstlenilmesini çağrı çipi söyler. Kişi sayılmaz, karşılaştırılmaz.
export interface Bildirilen { anahtar: string; ne: string; an: number; sonuc: string; ton: RozetTonu; ayrinti: string | null; haber: string | null; haberAni: number | null; ileti: string | null }

const KARAR: Record<HataliKarari, { ad: string; ton: RozetTonu }> = {
  rework: { ad: 'Rework', ton: 'uyari' }, hurda: { ad: 'Hurda', ton: 'hata' }, red: { ad: 'Red', ton: 'hata' }, kabul: { ad: 'Kabul', ton: 'tamam' }, sartli_kabul: { ad: 'Şartlı kabul', ton: 'tamam' },
};
const metin = (d: unknown): string | null => (typeof d === 'string' && d !== '' ? d : null);
const birlestir = (...l: (string | null)[]): string | null => l.filter(Boolean).join(' · ') || null;

// Kısmi karar ayrı kayıttır; her kayıt kendi adediyle yazılır.
export function hataliSonuclari(kayitlar: HataliListeCevabi['kayitlar'], isEmriId: number): Bildirilen[] {
  return kayitlar.filter((k) => k.isEmri.id === isEmriId).map((k) => ({
    anahtar: `h${String(k.id)}`, ne: `${String(k.adet)} hatalı · ${k.hurdaNedeni.ad}`, an: Date.parse(k.zaman),
    ...(k.karar === null ? { sonuc: 'Kalitede, karar bekliyor', ton: 'uyari' as const, ayrinti: null, haber: null, haberAni: null, ileti: null }
      : { sonuc: KARAR[k.karar].ad, ton: KARAR[k.karar].ton, ayrinti: birlestir(k.kararKisi?.ad ?? null, k.kararNotu), haber: `h${String(k.id)}:${k.karar}`, haberAni: k.kararZamani === null ? null : Date.parse(k.kararZamani),
        ileti: `Kalite: ${String(k.adet)} hatalı parça ${KARAR[k.karar].ad.toLocaleLowerCase('tr')} (${k.hurdaNedeni.ad})` }),
  }));
}

// Bu istasyondan vardiya başından beri açılan çağrılar. Çağrı kimliği açılış anıdır; ekibi ya da adımı tanınmayan kayıt yazılmaz.
export function cagriSonuclari(satirlar: readonly CagriSatiri[], istasyon: string, vardiyaBasi: number): Bildirilen[] {
  const cagrilar = new Map<string, { ekip: string | null; not: string | null; alan: string | null; alindi: number | null; yukseldi: boolean; bitti: boolean }>();
  for (const s of satirlar) {
    const id = metin(s.callId);
    if (id === null || s.machine !== istasyon) continue;
    const c = cagrilar.get(id) ?? { ekip: null, not: null, alan: null, alindi: null, yukseldi: false, bitti: false };
    cagrilar.set(id, c);
    if (s.phase === 'open') { c.ekip = metin(s.team); c.not = metin(s.note); }
    else if (s.phase === 'ack') { if (typeof s.at === 'number' && (c.alindi === null || s.at < c.alindi)) { c.alindi = s.at; c.alan = metin(s.userName); } }
    else if (s.phase === 'esc') c.yukseldi = true;
    else if (s.phase === 'done') c.bitti = true;
  }
  return [...cagrilar].flatMap(([id, c]): Bildirilen[] => {
    const an = Number(id), ekip = CAGRI_EKIPLERI.find((e) => e.k === c.ekip);
    if (!ekip || !Number.isSafeInteger(an) || an < vardiyaBasi) return [];
    const aldi = c.alindi === null ? null : `${c.alan ?? 'Ekip'} aldı`;
    const hal: Pick<Bildirilen, 'sonuc' | 'ton'> = c.bitti ? { sonuc: 'Kapandı', ton: 'tamam' } : aldi !== null ? { sonuc: aldi, ton: 'bilgi' } : c.yukseldi ? { sonuc: 'Amire yükseldi', ton: 'uyari' } : { sonuc: 'İletildi', ton: 'bilgi' };
    return [{ anahtar: `c${id}`, ne: `${ekip.l} çağrısı${c.not === null ? '' : ` · ${c.not}`}`, an, ...hal, ayrinti: c.bitti ? aldi : null, haber: c.alindi === null ? null : `c${id}:aldi`, haberAni: c.alindi, ileti: null }];
  });
}

export const yenidenEskiye = (l: readonly Bildirilen[]): Bildirilen[] => [...l].sort((a, b) => b.an - a.an);
// Yeni sonuç: bu vardiyada gelmiş ve cihazda daha okunmamış olan. Eski vardiyanın kararı rozeti doldurmaz.
export const okunmamis = (l: readonly Bildirilen[], okunan: ReadonlySet<string>, vardiyaBasi: number): Bildirilen[] =>
  l.filter((x) => x.haber !== null && x.haberAni !== null && x.haberAni >= vardiyaBasi && !okunan.has(x.haber));
