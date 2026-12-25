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
for (const [paket, durumlar] of Object.entries(PAKETLER)) describe(`stok: bölünmüş işin reddedilen parçası, ${paket} (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const { alinan, hatali, isiKur, karar, ret, reworkSay, say } = ortam(`stok_bolunmus_red_${paket}`);

  for (const d of durumlar) test(`ret kolda; ${d.ayiran} hatalı ayırır (${d.once ? 'retten önce' : 'retten sonra'}, ${d.karar ?? 'karar bekler'}), sayım ${d.sira.join(', ')}${d.fazla === undefined ? '' : `; ${d.fazla} 1 fazla sayar`}`, async () => {
    const e = await isiKur();
    const kalan: Record<Ad, number> = { ...PAY };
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

// Üyenin ayrılanı bütün istasyonlardadır: sağlamı başka istasyona taşındıysa eski istasyonda adına yazılan red onun beklediği parça değildir.
describe('stok: parçası taşınmış kolun reddi (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { alinan, isiKur, istasyon, ret, say, tasi } = ortam('stok_bolunmus_red_tasima');
  for (const d of [
    { tasinan: 'kardes', red: 1, sira: ['kardes', 'b', 'kol', 'ust'] }, { tasinan: 'kardes', red: 1, sira: ['b', 'kardes', 'kol', 'ust'] }, { tasinan: 'kardes', red: 1, sira: ['kol', 'ust', 'b', 'kardes'] },
    { tasinan: 'kardes', red: 1, ustRed: 2, sira: ['b', 'kol', 'kardes', 'ust'] },
    { tasinan: 'kol', red: 4, sira: ['kol', 'b', 'kardes', 'ust'] }, { tasinan: 'kol', red: 4, sira: ['b', 'kardes', 'kol', 'ust'] }, { tasinan: 'kol', red: 4, sira: ['b', 'ust', 'kardes', 'kol'] },
    { tasinan: 'kol', tasima: 2, red: 4, sira: ['b', 'kardes', 'kol', 'ust'] },
    { tasinan: 'kardes', red: 1, sira: ['b', 'ust', 'kol', 'kardes'], fazla: 'kol' }, { tasinan: 'kardes', red: 2, sira: ['ust', 'b', 'kol', 'kardes'], fazla: 'ust' },
  ] as const) test(`${d.tasinan} ${d.tasima ?? PAY[d.tasinan]} taşınır, adına ${d.red} ret${'ustRed' in d ? `, üste ${d.ustRed}` : ''}; sayım ${d.sira.join(', ')}${'fazla' in d ? `; ${d.fazla} 1 fazla sayar` : ''}`, async () => {
    const yeni = await istasyon('talasli');
    const e = await isiKur({ [d.tasinan]: yeni });
    const kalan: Record<Ad, number> = { ...PAY, [d.tasinan]: d.tasima ?? PAY[d.tasinan] };
    await tasi(e[d.tasinan], kalan[d.tasinan], e.ust.kal, yeni);
    assert.equal(await ret({ ...e[d.tasinan], kal: e.ust.kal }, d.red), String(d.red));
    const { ustRed } = d;
    if (ustRed !== undefined) assert.equal(await ret(e.ust, ustRed), String(ustRed));
    for (const ad of d.sira) {
      await say(e[ad], kalan[ad]);
      if ('fazla' in d && d.fazla === ad) await assert.rejects(say(e[ad], 1), /yetmiyor|ayrılı/);
    }
    for (const ad of d.sira) assert.equal(await alinan(e[ad].id), kalan[ad], `${ad} yalnız kendi payını alır`);
  });
});

// 5137: ana emrin adıyla kolların parçası da durur; yine de red bulunmayan yere kendi adıyla getirdiği sağlamı sayabilir.
describe('stok: parçası taşınmış ana emir (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { alinan, hm, isiKur, istasyon, o, ret, say, statu, tasi } = ortam('stok_bolunmus_red_ana_tasima');
  const uretilen = async (emirId: number): Promise<number> => (await o().vt.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND hedef_statu_id = $3 AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id',
    [emirId, hm(), statu.get(20)]))!.m;
  for (const d of [
    { tasima: 2, red: 4, sira: ['ust', 'kol', 'kardes', 'b'] }, { tasima: 4, red: 1, sira: ['ust', 'kol', 'kardes', 'b'] }, { tasima: 4, red: 4, sira: ['ust', 'b', 'kardes', 'kol'] },
    { tasima: 4, red: 2, sira: ['b', 'ust', 'kol', 'kardes'], fazla: true },
  ] as const) test(`ana emrin ${d.tasima} parçası taşınır, eski istasyonda adına ${d.red} ret; sayım ${d.sira.join(', ')}${'fazla' in d ? '; ana emir 1 fazla sayar' : ''}`, async () => {
    const yeni = await istasyon('talasli');
    const e = await isiKur({ ust: yeni });
    const kalan: Record<Ad, number> = { ...PAY, ust: d.tasima };
    await tasi(e.ust, d.tasima, e.b.kal, yeni);
    assert.equal(await ret({ ...e.ust, kal: e.b.kal }, d.red), String(d.red));
    for (const ad of d.sira) {
      await say(e[ad], kalan[ad]);
      if ('fazla' in d && ad === 'ust') await assert.rejects(say(e.ust, 1), /yetmiyor|ayrılı/);
    }
    for (const ad of d.sira) assert.equal(await uretilen(e[ad].id), kalan[ad], `${ad} adedini sayar`);
    for (const ad of ['kol', 'kardes', 'b'] as const) assert.equal(await alinan(e[ad].id), kalan[ad], `${ad} yalnız kendi payını alır`);
  });
});
