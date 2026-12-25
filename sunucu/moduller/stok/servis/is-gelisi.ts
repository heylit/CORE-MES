import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { siparisVerilisleri } from '../../satin-alma/disari.ts';
import { sevkKalemiGonderenleri } from '../../sevkiyat/disari.ts';
import { adimaGelenSonUretim, emirlerinSonUretimi, sonFasonGidisleri } from '../../uretim-emirleri/disari.ts';
import { gelisSec, type IsGelisi, type IsGelisIzi } from '../kurallar.ts';
import { bakiyeGetirenleri } from '../sorgular.ts';

type Kayit = { zaman: string | null; kisiId: number | null };
// 5136: satırların "ne zaman, kimden" bilgisi tek seferde, kaydın sahibi modülden. Okunamazsa satır bildiği anla, kişisiz gelir (iş listesi
// düşmez); kişi uydurulmaz.
export async function gelisleriOku(db: Db, l: readonly { zaman: string | null; gelis?: readonly IsGelisIzi[] }[], gunluk?: Gunluk): Promise<IsGelisi[]> {
  const izler = l.flatMap((s) => s.gelis ?? []).filter((i) => i.tur !== 'ad');
  const idler = (tur: (typeof izler)[number]['tur']): number[] => izler.flatMap((i) => (i.tur === tur ? [i.id] : []));
  try {
    const kisili = (m: ReadonlyMap<number, number | null>): Map<number, Kayit> => new Map([...m].map(([id, kisiId]) => [id, { zaman: null, kisiId }]));
    const kayitlar: Record<(typeof izler)[number]['tur'], ReadonlyMap<number, Kayit>> = {
      siparis: await siparisVerilisleri(db, idler('siparis')),
      sevk: kisili(await sevkKalemiGonderenleri(db, idler('sevk'))),
      fasona: await adimaGelenSonUretim(db, izler.flatMap((i) => (i.tur === 'fasona' && i.emirId !== undefined ? [{ isEmriId: i.id, uretimEmriId: i.emirId }] : []))),
      fasonda: await sonFasonGidisleri(db, idler('fasonda')),
      emir: await emirlerinSonUretimi(db, idler('emir')),
      bakiye: kisili(new Map(idler('bakiye').length === 0 ? [] : (await bakiyeGetirenleri(db, idler('bakiye'))).map((b) => [b.id, b.kisiId]))),
    };
    const adlar = await kisiAdlari(db, Object.values(kayitlar).flatMap((m) => [...m.values()].flatMap((k) => (k.kisiId === null ? [] : [k.kisiId]))));
    return l.map((s) => gelisSec(s.zaman, (s.gelis ?? []).map((i): IsGelisi => {
      if (i.tur === 'ad') return { zaman: null, kimden: i.ad };
      const k = kayitlar[i.tur].get(i.id);
      return { zaman: k?.zaman ?? null, kimden: k?.kisiId == null ? null : adlar.get(k.kisiId) ?? null };
    })));
  } catch (hata) {
    gunluk?.uyar('stok işleri: kimden, ne zaman okunamadı', hata);
    return l.map((s) => ({ zaman: s.zaman, kimden: null }));
  }
}
