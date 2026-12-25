import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isEmriKaynagiYaz } from '../uretim-emirleri/disari.ts';
import { lotReddiOrtami } from './lot-reddi-ortak.test.ts';

// 5109, 5116: bölünmüş işte reddedilen parça ailenindir. Reddin adına yazıldığı kol payını sağlamdan aldıysa red kalan üyenindir; payından fazla
// sayan üye ise ötekinin parçasını alıp onu eksik bırakmaz. ÜST 4, KOL 4, KARDEŞ 2; aynı lotta B'nin 5 parçası vardır. Veriler uydurmadır (ORN-).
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
for (const [paket, durumlar] of Object.entries(PAKETLER)) describe(`stok: bölünmüş işin reddedilen parçası, ${paket} (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const { basla, ekle, hatali, hm, ikiEmir, istek, karar, kisi, o, op20, ret, reworkSay, say, statu } = lotReddiOrtami(`stok_bolunmus_red_${paket}`);
  const alinan = async (emirId: number): Promise<number> => (await o().vt.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND kaynak_statu_id = $3 AND parti_id IS NOT NULL AND hedef_statu_id IS DISTINCT FROM kaynak_statu_id',
    [emirId, hm(), statu.get(10)]))!.m;

  for (const d of durumlar) test(`ret kolda; ${d.ayiran} hatalı ayırır (${d.once ? 'retten önce' : 'retten sonra'}, ${d.karar ?? 'karar bekler'}), sayım ${d.sira.join(', ')}${d.fazla === undefined ? '' : `; ${d.fazla} 1 fazla sayar`}`, async () => {
    const [ust, b] = await ikiEmir(true, [10, 5]);
    const bol = async (adet: number) => {
      const c = await istek('planlama_proje', 'POST', `/adimli-emirler/${String(ust.id)}/bol`, { adimSira: 2, adet, surum: await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [ust.id]), birlesmeOpNo: 90 });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return { ...ust, id: (c.govde as { altEmirId: number }).altEmirId };
    };
    const e = { ust, b, kol: await bol(4), kardes: await bol(2) };
    const yonetici = await kisi('yonetici');
    for (const x of Object.values(e)) {
      const makine = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`ORNM${String(x.id)}`, ust.kal.id]);
      const adim = await op20(x);
      await o().vt.tx((db) => isEmriKaynagiYaz(db, yonetici, adim, { tur: 'makine', id: makine }));
      await basla(x);
    }
    const kalan = { ust: 4, kol: 4, kardes: 2, b: 5 };
    kalan[d.ayiran] -= 2;
    let kararKolu: number | undefined;
    const ayir = async (): Promise<void> => {
      const kayit = await hatali(e[d.ayiran], 2);
      if (d.karar !== null) kararKolu = (await karar(kayit, d.karar)).kayit.hedefEmir?.id;
    };
    if (d.once) await ayir();
    assert.equal(await ret(e.kol, 4), '4');
    if (!d.once) await ayir();
    for (const [i, ad] of d.sira.entries()) {
      await say(e[ad], kalan[ad]);
      if (d.fazla === ad) await assert.rejects(say(e[ad], 1), /yetmiyor|ayrılı/, 'boşta parça yokken fazla sayım yazılmaz');
      if (i === 1 && d.karar === 'rework') await reworkSay(e[d.ayiran], kararKolu!, 2);
    }
    for (const ad of d.sira) assert.equal(await alinan(e[ad].id), kalan[ad], `${ad} yalnız kendi payını alır`);
  });
});
