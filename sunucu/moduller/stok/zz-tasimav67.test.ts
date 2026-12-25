import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { lotReddiOrtami } from './lot-reddi-ortak.test.ts';

// 5109, 5116: bölünmüş işte reddedilen parça ailenindir. Reddin adına yazıldığı kol payını sağlamdan aldıysa red kalan üyenindir; payından fazla
// sayan üye ise ötekinin parçasını alıp onu eksik bırakmaz. Aynı lotta B'nin parçası vardır. Veriler uydurmadır (ORN-).
type Ad = 'ust' | 'kol' | 'kardes' | 'b';
interface Durum { ayiran: 'ust' | 'kol'; once: boolean; karar: 'hurda' | 'rework' | null; sira: readonly Ad[]; fazla?: Ad }
const SONDAN = ['b', 'kardes', 'kol', 'ust'] as const;
const KOLDAN = ['kol', 'b', 'ust', 'kardes'] as const;
const PAKETLER: Record<string, readonly Durum[]> = {
  payi: [
    { ayiran: 'kol', once: true, karar: 'rework', sira: KOLDAN }, { ayiran: 'kol', once: false, karar: null, sira: SONDAN }, { ayiran: 'kol', once: false, karar: 'rework', sira: SONDAN },
    { ayiran: 'ust', once: false, karar: null, sira: SONDAN }, { ayiran: 'ust', once: false, karar: 'rework', sira: SONDAN },
  ],
  fazla: [
    { ayiran: 'ust', once: true, karar: 'hurda', sira: KOLDAN, fazla: 'kol' }, { ayiran: 'kol', once: false, karar: 'hurda', sira: SONDAN, fazla: 'kol' }, { ayiran: 'ust', once: true, karar: 'hurda', sira: KOLDAN, fazla: 'ust' },
    { ayiran: 'ust', once: false, karar: 'hurda', sira: SONDAN, fazla: 'kardes' }, { ayiran: 'kol', once: true, karar: 'rework', sira: SONDAN, fazla: 'kardes' },
  ],
};
const PAY = { ust: 4, kol: 4, kardes: 2, b: 5 } as const;
function ortam(ad: string) {
  const t = lotReddiOrtami(ad);
  const { basla, ekle, hm, ikiEmir, istek, kisi, o, op20, statu } = t;
  const alinan = async (emirId: number): Promise<number> => (await o().vt.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND kaynak_statu_id = $3 AND parti_id IS NOT NULL AND hedef_statu_id IS DISTINCT FROM kaynak_statu_id',
    [emirId, hm(), statu.get(10)]))!.m;
  type Emir = Awaited<ReturnType<typeof ikiEmir>>[number];
  // Bölünmüş iş ve aynı lottaki B; yer: OP 20'si başka istasyonda olan iş.
  const isiKur = async (yer: Partial<Record<Ad, Emir['kal']>> = {}): Promise<Record<Ad, Emir>> => {
    const [ust, b] = await ikiEmir(true, [10, 5]);
    const bol = async (adet: number): Promise<Emir> => {
      const c = await istek('planlama_proje', 'POST', `/adimli-emirler/${String(ust.id)}/bol`, { adimSira: 2, adet, surum: await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [ust.id]), birlesmeOpNo: 90 });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return { ...ust, id: (c.govde as { altEmirId: number }).altEmirId };
    };
    const e = { ust, b, kol: await bol(PAY.kol), kardes: await bol(PAY.kardes) };
    const yonetici = await kisi('yonetici');
    for (const ad of Object.keys(e) as Ad[]) {
      e[ad] = { ...e[ad], kal: yer[ad] ?? ust.kal };
      const makine = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`ORNM${String(e[ad].id)}`, e[ad].kal.id]);
      const adim = await op20(e[ad]);
      await o().vt.tx((db) => isEmriKaynagiYaz(db, yonetici, adim, { tur: 'makine', id: makine }));
      await basla(e[ad]);
    }
    return e;
  };
  return { ...t, alinan, isiKur };
}

const P = Number(process.env.PARCA ?? '0');
describe('zzt', () => { const { alinan, isiKur, istasyon, ret, say, tasi } = ortam('stok_zzt' + P); let n = 0;
  for (const [tasinan, tasima] of [['kardes', 1], ['kardes', 2], ['kol', 1], ['kol', 2], ['kol', 4], ['ust', 2], ['ust', 4]] as const)
  for (const red of [1, 2, 4]) for (const once of [true, false]) for (const sira of [['ust', 'kol', 'kardes', 'b'], ['b', 'kardes', 'kol', 'ust'], ['kol', 'b', 'ust', 'kardes']] as const) for (const fazla of [null, 'ilk', 'son'] as const) {
    if (red > PAY[tasinan]) continue;
    if (n++ % 9 !== P || (process.env.SEC && !new RegExp(process.env.SEC).test(`${tasinan} ${tasima} ${red} ${once}`))) continue;
    const ad = `${tasinan} ${tasima} tasinir, red ${red} ${once ? 'once' : 'sonra'}, ${sira.join()} fazla ${fazla}`;
    test(ad, async () => { let y = 'kur'; const iz: string[] = [];
      try {
        const yeni = await istasyon('talasli'); const e = await isiKur({ [tasinan]: yeni }); const eski = (tasinan === 'ust' ? e.b : e.ust).kal;
        const redle = async () => { y = 'ret'; iz.push('red=' + await ret({ ...e[tasinan], kal: eski }, red)); };
        if (once) await redle(); y = 'tasi'; await tasi(e[tasinan], tasima, eski, yeni); if (!once) await redle();
        const kalan: Record<Ad, number> = { ...PAY }; kalan[tasinan] = Math.min(kalan[tasinan], tasima);
        for (const [i, a] of sira.entries()) { y = 'say ' + a; await say(e[a], kalan[a]);
          if ((fazla === 'ilk' && i === 0) || (fazla === 'son' && i === 2)) { try { await say(e[a], 1); iz.push(a + '+1 yazildi'); } catch { iz.push(a + '+1 ret'); } } }
        for (const a of sira) iz.push(`${a}=${await alinan(e[a].id)}/${kalan[a]}`);
      } catch (h) { iz.push(`DURDU ${y}: ${String((h as Error).message).replace(/\s+/g, ' ').slice(0, 130)}`); }
      console.log('TT', iz.some((x) => /DURDU/.test(x)) ? 'KOTU' : 'IYI', ad, '|', iz.join(' '));
    }); } });
