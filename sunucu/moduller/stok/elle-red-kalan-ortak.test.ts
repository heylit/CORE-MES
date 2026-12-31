import { type Ayrilan, hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5735: 9 parçalık işin (parça başına 5 kg) malzemesinin bir kısmı elle verilmiştir. Reddedilen parçanın adedi işe geri döner, malzemesi hatalı
// lotunda kalır; elle verilen onun yerine saklanmaz, kalanın sayımı durmaz. Gerçek eksik yine söylenir. Veriler uydurmadır.
type Karar = 'kabul' | 'hurda' | 'red' | 'rework';
export type Adim = { say: number } | { ayir: number } | { karar: Karar; kacinci: number } | { elle: string };
export const IKI: Adim[] = [{ ayir: 1 }, { ayir: 1 }];
export function elleRedOrtami(sema: string) {
  const t = hataliElleOrtami(sema, { lotlu: true });
  type Dizi = Awaited<ReturnType<typeof t.kur>>;
  const eksikler = (): number[] => t.uyarilar.splice(0).flatMap((u) => { const m = /istasyonda (\S+) eksik/.exec(u); return m === null ? [] : [Number(m[1])]; });
  const hali = async (x: Dizi): Promise<Record<string, number>> => Object.fromEntries((await t.o().sahip.sorgu<{ k: string; m: number }>(
    `SELECT CASE WHEN miktar < 0 THEN 'eksi' WHEN statu_id IS NULL AND kalite_durumu = 'serbest' THEN 'ham' WHEN statu_id IS NULL THEN kalite_durumu ELSE 'islenen' END AS k, sum(miktar)::float8 AS m
       FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1 ORDER BY 1`, [x.ham])).map((s) => [s.k, s.m]));
  const is = async (elle: string, stok = '45'): Promise<Dizi> => {
    t.kanalSec('ret');
    const x = await t.kur({ stok });
    if (elle !== '0') await t.verildi(x, elle);
    t.uyarilar.splice(0);
    return x;
  };
  const uygula = async (x: Dizi, adimlar: readonly Adim[], emir = x.id, ayrilan: Ayrilan[] = []): Promise<Ayrilan[]> => {
    for (const a of adimlar) {
      if ('say' in a) await t.sayimYaz(emir, a.say);
      else if ('ayir' in a) ayrilan.push(await t.hatali(emir, a.ayir));
      else if ('elle' in a) await t.verildi(x, a.elle);
      else await t.karar(ayrilan[a.kacinci]!, a.karar);
    }
    return ayrilan;
  };
  return { t, eksikler, hali, is, uygula };
}
