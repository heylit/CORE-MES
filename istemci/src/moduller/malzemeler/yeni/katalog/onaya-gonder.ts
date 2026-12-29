import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { KatalogOnayaGonderCevabi, KatalogOnayaGonderGovdesi } from '#paylasilan/sozlesme/malzemeler.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KatalogKarti } from '../tipler.ts';
import { kayitHatasi, MALZEMELER_YENI } from '../veri.ts';

type Sonuc = KatalogOnayaGonderCevabi['kartlar'][number];
const ZAMAN_ASIMI_MS = 30_000;
const NEDENDE_KOD = 3;
// Sunucunun bir istekte aldığı en çok kart (`KATALOG_TOPLU_ONAY_EN_COK`).
export const ISTEKTE_KART = 200;

// Onay akışı kapalıyken taslak onaya gitmez: düğme de çıkmaz.
export const gonderilebilir = (kartlar: readonly KatalogKarti[], b: KuralBaglami): KatalogKarti[] =>
  (b.genel.onayAkisi ? kartlar.filter((k) => K.onayDurum(k.kayit, b) === 'taslak') : []);

// Aynı nedenle kalanlar tek cümlede toplanır: "HM-1, HM-2: Birimi boş kart ...".
export function gitmeyenMetni(l: readonly Sonuc[]): string {
  const nedenler = new Map<string, string[]>();
  for (const x of l) if (x.neden !== null) nedenler.set(x.neden, [...(nedenler.get(x.neden) ?? []), x.stok_kodu ?? 'Silinmiş kart']);
  const cumleler = [...nedenler].map(([neden, kodlar]) =>
    `${kodlar.slice(0, NEDENDE_KOD).join(', ')}${kodlar.length > NEDENDE_KOD ? ` ve ${String(kodlar.length - NEDENDE_KOD)} kart` : ''}: ${neden}`);
  return `${String(l.length)} kart gönderilemedi. ${cumleler.join(' ')}`;
}

// Kart içeriği gitmez, sunucu kaydından okur. Bir istek yarıda kalırsa sonrakiler gönderilmez; gidenler geri dönmez, hata metni döner.
export function useOnayaGonder(b: KuralBaglami) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: async (kartlar: readonly KatalogKarti[]): Promise<{ giden: number; gitmeyen: Sonuc[]; hata: string | null }> => {
      const sonuclar: Sonuc[] = [];
      let hata: string | null = null;
      for (let i = 0; i < kartlar.length && hata === null; i += ISTEKTE_KART) {
        const govde: KatalogOnayaGonderGovdesi = {
          kartlar: kartlar.slice(i, i + ISTEKTE_KART).map((k) => ({ kimlik: k.kimlik, surum: k.surum, uygulanmayan_zorunlu: K.kartOzeti(k.kayit, b).uygulanmayan_zorunlu })),
        };
        try {
          sonuclar.push(...(await tekrarKorumaliGonder((d) => api.post<KatalogOnayaGonderCevabi>('/malzeme-katalogu-kartlari/onaya-gonder', govde, d), { zamanAsimiMs: ZAMAN_ASIMI_MS })).kartlar);
        } catch (e) { hata = kayitHatasi(e).ileti; }
      }
      // Sunucu alanın anahtarını yazar ("rev"); kullanıcı ekrandaki adını görür.
      const adli = (x: Sonuc): Sonuc => {
        const kart = kartlar.find((k) => k.kimlik === x.kimlik);
        const eksik = kart && x.neden?.startsWith('Zorunlu alan boş') ? K.onayEksikleri(kart.kayit, b) : [];
        return eksik.length > 0 ? { ...x, neden: `Zorunlu alan boş: ${eksik.map((e) => e.ad).join(', ')}.` } : x;
      };
      return { giden: sonuclar.filter((x) => x.gonderildi).length, gitmeyen: sonuclar.filter((x) => !x.gonderildi).map(adli), hata };
    },
    onSettled: () => istemci.invalidateQueries({ queryKey: [...MALZEMELER_YENI, 'kartlar'] }),
  });
}
