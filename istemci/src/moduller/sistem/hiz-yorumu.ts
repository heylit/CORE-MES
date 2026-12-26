import { ekranAdi, ekranKalibi } from '#paylasilan/ekran-yollari.ts';
import type { HizFarki, HizSatiri, PerformansCevabi, PerformansTuru } from '#paylasilan/sozlesme/performans.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { surumAdi } from './sorun-yorumu.ts';

const SN = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const KATSAYI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });
const TAM = new Intl.NumberFormat('tr-TR');

export const sureYaz = (ms: number | null | undefined): string => (ms === null || ms === undefined ? '—' : ms < 1000 ? `${TAM.format(ms)} ms` : `${SN.format(ms / 1000)} sn`);

export const FARK_TONU: Record<HizFarki, RozetTonu> = { yavas: 'uyari', hizli: 'tamam', ayni: 'pasif', az: 'pasif', yeni: 'pasif' };

export function farkMetni(s: Pick<HizSatiri, 'fark' | 'bu' | 'onceki'>): string {
  const [bu, onceki] = [s.bu.sureMs, s.onceki?.sureMs ?? null];
  switch (s.fark) {
    // Sıfırdan yavaşlayanın katı yoktur.
    case 'yavas': return bu === null || onceki === null || onceki === 0 ? 'Yavaşladı' : `${KATSAYI.format(bu / onceki)} kat yavaş`;
    case 'hizli': return bu === null || onceki === null || onceki === 0 ? 'Hızlandı' : `%${TAM.format(Math.round((1 - bu / onceki) * 100))} hızlandı`;
    case 'ayni': return 'Aynı';
    case 'az': return 'Örnek az';
    case 'yeni': return 'Yeni ölçülüyor';
  }
}

export const satirAdi = (s: Pick<HizSatiri, 'yontem' | 'yol'>): string => (s.yontem === null ? ekranAdi(ekranKalibi(s.yol)) : `${s.yontem} ${s.yol}`);
export const satirKimligi = (s: Pick<HizSatiri, 'yontem' | 'yol'>): string => `${s.yontem ?? ''} ${s.yol}`;

export const surumYaz = (s: { commit: string | null; yayin: string | null }): string => (s.commit === null ? 'Sürüm bilinmiyor' : surumAdi({ commit: s.commit, yayin: s.yayin }));

export const HIZ_ACIKLAMASI: Record<PerformansTuru, string> = {
  ekran: 'Ekranın açılma süresi (ortanca): kişinin gördüğü bekleme. Önbellekten hemen çizilen açılış girmez.',
  uc: 'İsteklerin %95\'inin yanıtlandığı yaklaşık süre. Uç, ekranın ya da düğmenin sunucudan istediği tek iştir.',
};

export interface HizKaynagi { ekran: PerformansCevabi; uc: PerformansCevabi }
export interface HizOzeti { baslik: string; ne: string; yol: '/sistem/performans' | '/sistem/performans/uclar' }

// Yavaşlayan yoksa null. Satırlar sunucudan en çok bekleten üstte gelir.
export function yavaslamaOzeti(k: HizKaynagi): HizOzeti | null {
  const [ekran, uc] = [k.ekran, k.uc].map((c) => c.satirlar.filter((s) => s.fark === 'yavas')) as [HizSatiri[], HizSatiri[]];
  const ilk = ekran[0] ?? uc[0];
  if (ilk === undefined) return null;
  const sayilar = [ekran.length > 0 ? `${String(ekran.length)} ekran` : null, uc.length > 0 ? `${String(uc.length)} uç` : null].filter((x) => x !== null).join(', ');
  return {
    baslik: `Bu sürümde ${sayilar} yavaşladı`,
    ne: `En çok bekleten: ${satirAdi(ilk)}, önceki sürümde ${sureYaz(ilk.onceki?.sureMs)}, şimdi ${sureYaz(ilk.bu.sureMs)}.`,
    yol: ekran.length > 0 ? '/sistem/performans' : '/sistem/performans/uclar',
  };
}

// Kaç ekranın yavaşladığı ya da hızlandığı, ilkinin adıyla. Karşılaştırılabilen ekran yoksa sıfır yazılmaz.
export function ekranFarkiMetni(c: PerformansCevabi, fark: 'yavas' | 'hizli'): string {
  if (!c.satirlar.some((s) => s.fark === 'yavas' || s.fark === 'hizli' || s.fark === 'ayni')) return 'Ölçü birikiyor';
  const uyan = c.satirlar.filter((s) => s.fark === fark);
  const ilk = uyan[0];
  return ilk === undefined ? '0' : `${String(uyan.length)} (${satirAdi(ilk)}${uyan.length > 1 ? ' ve ötekiler' : ''})`;
}
