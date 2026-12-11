import { useMemo } from 'react';
import { Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { KokpitModeli } from './kurallar.ts';
import type { EmirBilgisi } from './plan-sirasi.ts';
import type { SiraKarti } from './yerlestirme.ts';
import type { KarmaTuru, SeritTuru } from './is-gorunumu.ts';
import './is-gorunumu.css';

// 4395: Tezgâhlar ve Siparişler'in Tablo · Gantt ve Tablo · Kanban modu. Her satır ortak tablonun satırıdır (sıralanır, süzülür, sütun
// gizlenir); son sütun o satırın iş şerididir. D1 yalnız kabuktur: satırlar, şerit ve taşıma sonraki dilimlerde gelir.
export interface KarmaOzellikleri {
  tur: KarmaTuru;
  serit: SeritTuru;
  m: KokpitModeli;
  kartlar: readonly SiraKarti[];
  bilgiler?: ReadonlyMap<string, EmirBilgisi>;
  zaman: (t: number) => string;
  secIs: string | null;
  sec: (emir: string | null, isId: string | null) => void;
}

interface Satir { anahtar: string; baslik: string }

const SERIT_BASLIGI: Readonly<Record<KarmaTuru, Readonly<Record<SeritTuru, string>>>> = {
  tezgah: { kart: 'İşler (plan sırasıyla)', zaman: 'Zaman çizelgesi' },
  siparis: { kart: 'Adımlar (rota sırasıyla)', zaman: 'Zaman çizelgesi' },
};
const MOD_ADI: Readonly<Record<SeritTuru, string>> = { kart: 'tablo ve kanban', zaman: 'tablo ve Gantt' };

export function KarmaGorunum(o: KarmaOzellikleri) {
  const ad = o.tur === 'tezgah' ? 'Tezgâhlar' : 'Siparişler';
  const sutunlar = useMemo((): Sutun<Satir>[] => [
    { anahtar: o.tur === 'tezgah' ? 'ad' : 'emir', baslik: o.tur === 'tezgah' ? 'Tezgâh' : 'Emir', sabit: 'sol', hucre: (s) => s.baslik, csv: (s) => s.baslik },
    { anahtar: 'isler', baslik: SERIT_BASLIGI[o.tur][o.serit], kartTamSatir: true, csv: false, suzgecsiz: true, hucre: () => null },
  ], [o.tur, o.serit]);
  return (
    <section className="tc-pyq-bolum tc-pyq-km" aria-label={`${ad}: ${MOD_ADI[o.serit]}`} data-serit={o.serit}>
      <div className="tc-pyq-km-tablo">
        <Tablo etiket={o.tur === 'tezgah' ? 'Tezgâhlar' : 'Emirler'} kip="kayit" sutunlar={sutunlar} satirlar={[]} satirAnahtari={(s) => s.anahtar}
          bosMesaj="Bu mod hazırlanıyor; şimdilik Gantt'ı kullanın." />
      </div>
    </section>
  );
}
