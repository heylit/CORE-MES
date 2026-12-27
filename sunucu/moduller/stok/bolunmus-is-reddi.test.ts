import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, isEmriKaynagiYaz, operatorTerminaliyle, sayimKanaliyla } from '../uretim-emirleri/disari.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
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
  const lotsuzSatir = async (): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL AND miktar <> 0', [hm()]))!.n;
  return { ...t, alinan, isiKur, lotsuzSatir };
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

// 5137, 5144: ana emrin adıyla kolların parçası da durur; yine de başka istasyona kendi adıyla getirdiği sağlam onundur ve lotuyla sayılır.
for (const bolum of [0, 1]) describe(`stok: parçası taşınmış ana emir, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { alinan, hm, isiKur, istasyon, kisi, lotsuzSatir, o, ret, say, statu, tasi } = ortam(`stok_bolunmus_red_ana_tasima_${bolum}`);
  for (const d of [
    { tasima: 2, red: 4, sira: ['ust', 'kol', 'kardes', 'b'] }, { tasima: 4, red: 1, sira: ['ust', 'kol', 'kardes', 'b'] }, { tasima: 4, red: 4, sira: ['ust', 'b', 'kardes', 'kol'] },
    { tasima: 4, red: 2, sira: ['b', 'ust', 'kol', 'kardes'], fazla: true }, { tasima: 4, red: 0, sira: ['ust', 'kol', 'b', 'kardes'] }, { tasima: 2, red: 0, sira: ['kardes', 'ust', 'b', 'kol'] },
  ] as const) test(`ana emrin ${d.tasima} parçası taşınır, eski istasyonda adına ${d.red} ret; sayım ${d.sira.join(', ')}${'fazla' in d ? '; ana emir 1 fazla sayar' : ''}`, async () => {
    const yeni = await istasyon('talasli');
    const e = await isiKur({ ust: yeni });
    const kalan: Record<Ad, number> = { ...PAY, ust: d.tasima };
    await tasi(e.ust, d.tasima, e.b.kal, yeni);
    if (d.red > 0) assert.equal(await ret({ ...e.ust, kal: e.b.kal }, d.red), String(d.red));
    for (const ad of d.sira) {
      await say(e[ad], kalan[ad]);
      if ('fazla' in d && ad === 'ust') await assert.rejects(say(e.ust, 1), /yetmiyor|ayrılı/);
    }
    for (const ad of d.sira) assert.equal(await alinan(e[ad].id), kalan[ad], `${ad} yalnız kendi payını, lotuyla alır`);
    assert.equal(await lotsuzSatir(), 0, 'lotsuz satır kalmaz');
  });

  test('kollar önce sayar, ana emir parçasını iki teslimde taşır; azaltılan sayım aynı lota döner', async () => {
    const yeni = await istasyon('talasli');
    const e = await isiKur({ ust: yeni });
    await tasi(e.ust, 2, e.b.kal, yeni);
    await tasi(e.ust, 2, e.b.kal, yeni);
    for (const ad of ['kol', 'kardes', 'b', 'ust'] as const) await say(e[ad], PAY[ad]);
    const yonetici = await kisi('yonetici');
    await o().vt.tx((db) => emirSayim(db, yonetici, e.ust.id, sayimGovdesi.parse({ tur: 'saglam', adet: -1 }), { ilkParca: 'gerekmez' }));
    const lotta = async (op: number) => (await o().vt.tek<{ m: number }>(
      'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND parti_id IS NOT NULL', [hm(), yeni.konum, statu.get(op)]))!.m;
    assert.deepEqual([await lotta(10), await lotta(20), await lotsuzSatir()], [1, 3, 0]);
  });

  for (const d of [{ kol: 'aynı', red: 0 }, { kol: 'aynı', red: 1 }, { kol: 'üçüncü', red: 0 }, { kol: 'üçüncü', red: 1 }] as const) test(`kolun adımı ${d.kol} yeni istasyonda, parçası eskide, ${d.red} ret; ana emir önce sayar`, async () => {
    const yeni = await istasyon('talasli');
    const kolunYeri = d.kol === 'aynı' ? yeni : await istasyon('talasli');
    const e = await isiKur({ ust: yeni, kol: kolunYeri });
    await tasi(e.ust, 4, e.b.kal, yeni);
    if (d.red > 0) assert.equal(await ret({ ...e.ust, kal: e.b.kal }, d.red), String(d.red));
    await say(e.ust, 4);
    const kalan = PAY.kol - d.red;
    await tasi(e.kol, kalan, e.b.kal, kolunYeri);
    for (const [ad, adet] of [['kol', kalan], ['kardes', 2], ['b', 5]] as const) await say(e[ad], adet);
    for (const [ad, adet] of [['ust', 4], ['kol', kalan], ['kardes', 2], ['b', 5]] as const) assert.equal(await alinan(e[ad].id), adet, `${ad} yalnız kendi payını, lotuyla alır`);
    assert.equal(await lotsuzSatir(), 0, 'lotsuz satır kalmaz');
  });
});

describe('stok: parçası taşınmış ana emir, kolun yeni istasyonu ve geri taşıma (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { alinan, ekle, gonder, isiKur, istasyon, kisi, lotsuzSatir, o, ret, say, tasi } = ortam('stok_bolunmus_red_ana_yeni_istasyon');
  for (const { kol, tasima } of [{ kol: 'kardes', tasima: 1 }, { kol: 'kol', tasima: 2 }] as const) test(`ana emir ${tasima} parçasını, ${kol} bütün parçasını aynı yeni istasyona taşır; öteki kol eskide kalır`, async () => {
    const yeni = await istasyon('talasli');
    const e = await isiKur({ ust: yeni, [kol]: yeni });
    await tasi(e.ust, tasima, e.b.kal, yeni);
    await tasi(e[kol], PAY[kol], e.b.kal, yeni);
    for (const [ad, adet] of [[kol, PAY[kol]], ['ust', tasima], [kol === 'kol' ? 'kardes' : 'kol', PAY[kol === 'kol' ? 'kardes' : 'kol']], ['b', 5]] as const) {
      await say(e[ad], adet);
      assert.equal(await alinan(e[ad].id), adet, `${ad} yalnız kendi payını, lotuyla alır`);
    }
    assert.equal(await lotsuzSatir(), 0, 'lotsuz satır kalmaz');
  });

  test('kolun sonraki adımı ana emrin parçasını taşıdığı istasyondadır; ana emir yine kendi parçasını lotuyla sayar', async () => {
    const yeni = await istasyon('talasli');
    const e = await isiKur({ ust: yeni });
    const op90 = await ekle(`INSERT INTO uretim_emirleri_is_emri OVERRIDING SYSTEM VALUE SELECT (jsonb_populate_record(i, jsonb_build_object('id', nextval(pg_get_serial_sequence('uretim_emirleri_is_emri', 'id')), 'sira', i.sira + 1, 'op_no', 80, 'durum', 'bekliyor', 'baslama', null, 'bitis', null))).*
      FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 AND i.op_no = 20 RETURNING id`, [e.kol.id]);
    await o().vt.tx(async (db) => isEmriKaynagiYaz(db, await kisi('yonetici'), op90, { tur: 'makine', id: yeni.makine }));
    await tasi(e.ust, 4, e.b.kal, yeni);
    for (const ad of ['ust', 'kol', 'b', 'kardes'] as const) await say(e[ad], PAY[ad]);
    for (const ad of ['ust', 'kol', 'b', 'kardes'] as const) assert.equal(await alinan(e[ad].id), PAY[ad], `${ad} yalnız kendi payını, lotuyla alır`);
    assert.equal(await lotsuzSatir(), 0, 'lotsuz satır kalmaz');
  });

  for (const sira of [['kol', 'ust', 'b', 'kardes'], ['ust', 'kol', 'b', 'kardes']] as const) for (const red of [0, 1] as const) {
    test(`ana emir, kolun yeni istasyonuna kendi adıyla parça götürür (${red} ret); sayım ${sira.join(', ')}`, async () => {
      const yeni = await istasyon('talasli');
      const e = await isiKur({ kol: yeni });
      await tasi(e.ust, 4, e.b.kal, yeni);
      if (red === 1) await ret(e.ust, 1);
      const kalan = { ...PAY, ust: PAY.ust - red };
      for (const ad of sira) await say(e[ad], kalan[ad]);
      for (const ad of sira) assert.equal(await alinan(e[ad].id), kalan[ad], `${ad} yalnız kendi payını, lotuyla alır`);
      assert.equal(await lotsuzSatir(), 0, 'lotsuz satır kalmaz');
    });
  }
  test('ana emir kendi parçasını götürür, eskide kolun 1 reddi var; fazlası gitmez, kollar lotuyla sayar', async () => {
    const yeni = await istasyon('talasli');
    const e = await isiKur();
    await tasi(e.ust, 4, e.b.kal, yeni);
    await ret(e.kol, 1);
    assert.equal((await gonder(e.ust, 1, e.b.kal, yeni)).durum, 400);
    for (const [ad, adet] of [['kol', 3], ['kardes', 2], ['b', 5]] as const) {
      await say(e[ad], adet);
      assert.equal(await alinan(e[ad].id), adet, `${ad} yalnız kendi payını, lotuyla alır`);
    }
    assert.equal(await lotsuzSatir(), 0, 'lotsuz satır kalmaz');
  });
  test('terminalde "Malzeme istasyonda yok" Durdurur iken ana emir taşıdığı parçayı uyarısız sayar', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-malzeme-yok', '\"durdur\"', $1)", [(await kisi('yonetici')).id]);
    const yeni = await istasyon('talasli');
    const e = await isiKur({ ust: yeni });
    await tasi(e.ust, 4, e.b.kal, yeni);
    const operator = await kisi('operator');
    const c = await o().vt.tx((db) => operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal', () => emirSayim(db, operator, e.ust.id, sayimGovdesi.parse({ tur: 'saglam', adet: 4 }), { ilkParca: 'gerekmez' }))));
    assert.equal(c.uyari, null);
    assert.equal(await alinan(e.ust.id), 4);
  });

  test('ana emir taşıdığı parçayı geri getirir ve üçüncü istasyona götürür', async () => {
    const [yeni, uc] = [await istasyon('talasli'), await istasyon('talasli')];
    const e = await isiKur({ ust: uc });
    await tasi(e.ust, 4, e.b.kal, yeni);
    await tasi(e.ust, 1, yeni, e.b.kal);
    await tasi(e.ust, 3, yeni, uc);
    for (const [ad, adet] of [['ust', 3], ['kol', 4], ['b', 5], ['kardes', 2]] as const) {
      await say(e[ad], adet);
      assert.equal(await alinan(e[ad].id), adet, `${ad} yalnız kendi payını, lotuyla alır`);
    }
    assert.equal(await lotsuzSatir(), 0, 'lotsuz satır kalmaz');
  });
});

// 5137: ret, ana emrin taşındığı yerdedir; eski istasyondaki sağlam kollarındır (hepsi oraya ana emrin adıyla gelmiştir), kol durmaz.
describe('stok: ana emrin taşındığı yerde ret (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { alinan, isiKur, istasyon, ret, say, tasi } = ortam('stok_bolunmus_red_yeni_yer');
  for (const d of [
    { tasima: 2, red: 2, sira: ['ust', 'kol', 'kardes', 'b'] }, { tasima: 4, red: 2, sira: ['kol', 'kardes', 'ust', 'b'] }, { tasima: 4, red: 1, sira: ['b', 'kardes', 'kol', 'ust'] },
  ] as const) test(`ana emrin ${d.tasima} parçası taşınır, yeni istasyonda ${d.red} ret; sayım ${d.sira.join(', ')}`, async () => {
    const yeni = await istasyon('talasli');
    const e = await isiKur({ ust: yeni });
    const kalan: Record<Ad, number> = { ...PAY, ust: d.tasima - d.red };
    await tasi(e.ust, d.tasima, e.b.kal, yeni);
    assert.equal(await ret(e.ust, d.red), String(d.red));
    for (const ad of d.sira) if (kalan[ad] > 0) await say(e[ad], kalan[ad]);
    for (const ad of d.sira) assert.equal(await alinan(e[ad].id), kalan[ad], `${ad} yalnız kendi payını alır`);
  });
});
