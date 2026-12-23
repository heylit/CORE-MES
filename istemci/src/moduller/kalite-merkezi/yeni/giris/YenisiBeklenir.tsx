import { iadeMiktarMetni, iadeNedeni, iadeSonucu, type IadeLotu } from '#paylasilan/iade-beklentisi.ts';
import { GrupluSecim } from '../../../../ortak/arayuz/index.ts';

// 4829: iade edilen adet siparişte yeniden beklensin mi. Yalnız siparişe bağlı lotun Red kararında sorulur; sorulmuyorsa nedeni yazar.
export function YenisiBeklenir({ lot, hatali, secili, sec }: { lot: IadeLotu | null | undefined; hatali: string; secili: boolean; sec: (d: boolean) => void }) {
  if (!lot) return null;
  const s = iadeSonucu(lot, hatali);
  if (s.hal !== 'sorulur') return <p className="tc-km-gkk-soluk">{iadeNedeni(lot, s)}</p>;
  return (
    <div>
      <GrupluSecim
        etiket="Yenisi beklenir mi?" secili={secili ? 'evet' : 'hayir'} sec={(d) => { sec(d === 'evet'); }}
        gruplar={[{ anahtar: 'yenisi', baslik: 'Yenisi beklenir mi?', secenekler: [
          { deger: 'evet', baslik: 'Evet, yenisi beklenir', alt: `Siparişte ${iadeMiktarMetni(s.beklenen, lot.birim)} yeniden beklenir`, simge: 'truck' },
          { deger: 'hayir', baslik: 'Hayır', alt: 'Yeniden beklenmez; sonra gelen fazla sayılır', simge: 'x' },
        ] }]}
      />
      <p className="tc-km-gkk-soluk">Bu seçim karar yazıldıktan sonra değişmez.</p>
    </div>
  );
}
// Gövdeye yalnız sorulduysa girer; sorulmayan soruya cevap uydurulmaz.
export const yenisiAlani = (lot: IadeLotu | null | undefined, hatali: string, secim: boolean): { yenisiBeklenir?: boolean } =>
  (lot && iadeSonucu(lot, hatali).hal === 'sorulur' ? { yenisiBeklenir: secim } : {});
