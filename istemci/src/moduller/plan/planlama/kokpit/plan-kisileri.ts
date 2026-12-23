import { useEffect, useMemo, useState } from 'react';
import type { MakineKisileriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { mesaiTakvimi, vardiyaAdi } from './kurallar.ts';
import type { PlanKisisi } from './plan-sirasi-bakis.ts';

// Makine ve kişi bakışının kişileri: ad, vardiya ve izin çalışmadan; makineye kimin baktığı Tesis'teki makine atamasından. Çalışmadaki
// makine listesi yetkinliktir, atama yerine kullanılmaz. Atama okunamazsa boş sayılmaz, ekranda yazar.
export interface PlanKisileri { kisiler: PlanKisisi[]; atamaOkunamadi: boolean }
type Atama = ReadonlyMap<string, readonly string[]>;
const BOS: Atama = new Map();

export function makineAtamalari(y: Pick<MakineKisileriCevabi, 'kisiler'>): Atama {
  const h = new Map<string, string[]>();
  for (const a of y.kisiler) if (!a.baslayacak) h.set(String(a.kisiId), [...(h.get(String(a.kisiId)) ?? []), String(a.makineId)]);
  return h;
}

export function usePlanKisileri(c: PlanlamaCalismasi, etkin: boolean): PlanKisileri {
  const [atama, setAtama] = useState<Atama | 'hata'>(BOS);
  useEffect(() => {
    if (!etkin) return undefined;
    let iptal = false;
    void api.get<MakineKisileriCevabi>('/makine-kisileri').then((y) => { if (!iptal) setAtama(makineAtamalari(y)); }, () => { if (!iptal) setAtama('hata'); });
    return () => { iptal = true; };
  }, [etkin]);
  return useMemo(() => {
    if (!etkin) return { kisiler: [], atamaOkunamadi: false };
    const { devamsiz } = mesaiTakvimi(c), h = atama === 'hata' ? BOS : atama;
    return {
      atamaOkunamadi: atama === 'hata',
      kisiler: (c.D.personel ?? []).map((k) => ({
        id: String(k.id), ad: k.ad ?? String(k.id), vardiya: k.vardiya ? vardiyaAdi(c, String(k.vardiya)) : null,
        makineler: h.get(String(k.id)) ?? [], izinli: (g) => devamsiz.has(`${String(k.id)}@${String(g)}`),
      })),
    };
  }, [c, atama, etkin]);
}
