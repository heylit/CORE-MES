import { ApiHatasi } from '../veri/api.ts';
import { yenidenDenenebilirMi } from '../veri/istek-kimligi.ts';
import { Bant } from './Bant.tsx';
import { Dugme } from './Dugme.tsx';

// Ekranın birkaç istekten topladığı liste ya da sayının tek kaynağı (sorgunun kendisi verilir).
export interface EkranKaynagi<A extends string = string> {
  anahtar: A;
  // Cümle içinde okunan çoğul ad: "Ön talepler".
  ad: string;
  sorgu: { data: unknown; isError: boolean; error: unknown; refetch: () => unknown };
}

// Verisi olmayan kaynak: henüz gelmedi ya da alınamadı. Sayısı bilinmez; ekran 0 ya da "yok" yazmaz.
export const gelmeyenKaynaklar = <A extends string>(kaynaklar: readonly EkranKaynagi<A>[]): ReadonlySet<A> =>
  new Set(kaynaklar.filter((k) => k.sorgu.data === undefined).map((k) => k.anahtar));

// İsteği düşmüş ve elde eski verisi de olmayan kaynaklar.
export const alinamayanKaynaklar = <A extends string>(kaynaklar: readonly EkranKaynagi<A>[]): EkranKaynagi<A>[] =>
  kaynaklar.filter((k) => k.sorgu.isError && k.sorgu.data === undefined);

const yetkisiz = (k: EkranKaynagi): boolean => k.sorgu.error instanceof ApiHatasi && k.sorgu.error.durum === 403;
const adlar = (l: readonly EkranKaynagi[]): string => l.map((k) => k.ad).join(', ');

// Alınamayan kaynakları adıyla söyler; hepsi geldiyse çizilmez. Yetki hatasında yeniden denemek sonucu değiştirmez, düğme çıkmaz.
export function EksikKaynaklar({ kaynaklar, etkisi }: { kaynaklar: readonly EkranKaynagi[]; etkisi?: string }) {
  const eksik = alinamayanKaynaklar(kaynaklar);
  if (eksik.length === 0) return null;
  const kapali = eksik.filter(yetkisiz);
  const dusen = eksik.filter((k) => !yetkisiz(k));
  const denenir = dusen.filter((k) => yenidenDenenebilirMi(k.sorgu.error));
  return (
    <Bant ton="uyari" rol="alert"
      {...(denenir.length > 0 ? { eylem: <Dugme simge="rotate" onClick={() => { for (const k of denenir) void k.sorgu.refetch(); }}>Yeniden dene</Dugme> } : {})}>
      {[dusen.length > 0 ? `Alınamadı: ${adlar(dusen)}.` : null, kapali.length > 0 ? `Görme yetkiniz yok: ${adlar(kapali)}.` : null, etkisi ?? null].filter(Boolean).join(' ')}
    </Bant>
  );
}
