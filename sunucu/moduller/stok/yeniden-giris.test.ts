import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, beforeEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { KmGirisBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { kaliteDegistir, malKabulDuzelt } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// Reddedilen parçanın kabulü iptal edilip parça yeniden girilince Kalite bakana kadar karantinada bekler. Veriler uydurmadır (ORN-).
describe('stok: reddedilip kabulü kalkan parça yeniden girilir (gerçek PostgreSQL)', { timeout: 480_000 }, () => {
  const { ekle, istek, kart, kisi: kisiOku, kisiler, o, olur, yer, yeniFreze } = yoldakiLotsuzOrtami('stok_yeniden_giris');
  interface C { mesaj?: string; kod?: string; alan?: string; uyarilar?: string[]; belge: { id: number; no: string } }
  interface Satir { miktar: string; malzemeId?: number; konumId?: number; partiId?: number; siparisSatirId?: number; hedefKonumId?: number; iade?: object; fason?: object; parti?: { tedarikciPartiNo?: string; dokumNo?: string } }
  interface Yazilan { id: number; parti: number; konum: number; hedef: number | null }
  type Kabul = { belge: number; no: string; satirlar: Yazilan[]; parti: number; uyarilar: string[] };
  let sira = 0, karantina = 0, irs = '';
  before(async () => { karantina = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id"); });
  beforeEach(async () => { await yeniFreze(); irs = `ORN-IRS-${String(sira += 1)}`; });
  const yap = (yol: string, govde: object = {}) => istek<C>('yonetici', 'POST', `/stok${yol}`, govde);
  const yazilan = async (r: C): Promise<Kabul> => {
    const satirlar = await o().sahip.sorgu<Yazilan>(
      'SELECT id::int AS id, parti_id::int AS parti, konum_id AS konum, hedef_konum_id AS hedef FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1 ORDER BY sira', [r.belge.id]);
    return { belge: r.belge.id, no: r.belge.no, satirlar, parti: satirlar[0]?.parti ?? 0, uyarilar: r.uyarilar ?? [] };
  };
  const govde = (satirlar: Satir[], ek: object = {}) => ({ tur: 'diger', irsaliyeNo: irs, satirlar: satirlar.map((s) => ({ malzemeId: yer.hm, ...s })), ...ek });
  const kabul = async (satirlar: Satir[], ek: object = {}): Promise<Kabul> => yazilan(await olur(yap('/mal-kabul', govde(satirlar, ek))));
  const irsaliyesiz = { irsaliyeNo: undefined }, alim = { tur: 'satin_alma', ...irsaliyesiz };
  const duzelt = async (belge: number, satirlar: Satir[] = [], ek: object = {}): Promise<Kabul> =>
    yazilan(await olur(yap(`/mal-kabuller/${String(belge)}/duzelt`, { satirlar: satirlar.map((s) => ({ malzemeId: yer.hm, ...s })), ...ek })));
  const cevirTx = (db: Db, partiId: number, kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: number, konumId: number) =>
    kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId, partiId, statuId: null, kaynak, hedef, miktar: BigInt(miktar) * 1000n, uretimEmriId: null, aciklama: 'ORN kalite' });
  const yeri = async (partiId: number): Promise<number> => ekle('SELECT konum_id AS id FROM stok_mal_kabul_satiri WHERE parti_id = $1 ORDER BY id LIMIT 1', [partiId]);
  const cevir = async (partiId: number, kaynak: KaliteDurumu, hedef: KaliteDurumu, miktar: number): Promise<void> => {
    const konumId = await yeri(partiId);
    await o().vt.tx((db) => cevirTx(db, partiId, kaynak, hedef, miktar, konumId));
  };
  const stok = async (partiId: number): Promise<string> => (await o().sahip.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1 DESC', [partiId])).map((x) => `${x.q} ${String(x.m)}`).join(', ');
  // Malzemenin bütün stoğu.
  const hepsi = async (): Promise<string> => (await o().sahip.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1 DESC', [yer.hm])).map((x) => `${x.q} ${String(x.m)}`).join(', ');
  const gorevler = (satirId: number): Promise<{ metin: string; acik: boolean }[]> => o().sahip.sorgu(
    "SELECT DISTINCT metin, yapildi IS NULL AS acik FROM bildirim_kaydi WHERE tur = 'stok.gkk-bekliyor' AND tekil_anahtar = $1", [`stok.gkk-bekliyor:mal-kabul-satiri:${String(satirId)}`]);
  const listede = async (satirId: number): Promise<string | null | undefined> =>
    (await olur(istek<KmGirisBekleyenCevabi>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler'))).kayitlar.find((k) => k.malKabulSatirId === satirId)?.yenidenGiris;
  const bekler = async (k: Kabul, no: string, sayi: string): Promise<void> => {
    for (const s of k.satirlar) {
      assert.match(await stok(s.parti), /^karar_bekliyor \d+$/);
      assert.equal(s.konum, karantina);
      const [g, ...baska] = await gorevler(s.id);
      assert.deepEqual([g?.acik, baska.length], [true, 0]);
      const metin = `Bu parça ${no} ile ${sayi} reddedilmiş, karar bekliyor ya da şartlıydı ve o kabul kalktı.`;
      assert.ok(g!.metin.includes(metin), g!.metin);
      assert.ok((await listede(s.id))?.startsWith(metin), String(await listede(s.id)));
    }
    assert.equal(k.uyarilar.filter((u) => u.startsWith('Kalite bakana kadar karantinada bekler: ') && u.includes(`. Bu parça ${no} ile ${sayi}`) && !u.includes('hâlâ duruyor')).length, k.satirlar.length, k.uyarilar.join('\n'));
  };
  const beklemez = async (k: Kabul): Promise<void> => {
    for (const s of k.satirlar) {
      assert.match(await stok(s.parti), /^serbest \d+$/);
      assert.deepEqual(await gorevler(s.id), []);
    }
    assert.ok(!k.uyarilar.join().includes('girmişti'));
  };
  const tutar = async (): Promise<void> => { assert.deepEqual(await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db)), []); };
  // 10 girer, 3'ü karar alır; belge iptal edilir.
  const kararli = async (hedef: KaliteDurumu = 'red', ek: Partial<Satir> = {}, belge: object = {}): Promise<Kabul> => {
    const k = await kabul([{ miktar: '10', ...ek }], belge);
    await cevir(k.parti, 'serbest', hedef, 3);
    return k;
  };
  const kalkan = async (...g: Parameters<typeof kararli>): Promise<Kabul> => { const k = await kararli(...g); await duzelt(k.belge); return k; };
  // Belgenin gününü geriye alır.
  const eskit = async (belge: number, gun: string): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE stok_mal_kabul DISABLE TRIGGER stok_mal_kabul_degismez');
    await o().sahip.sorgu(`UPDATE stok_mal_kabul SET zaman = ${gun} WHERE id = $1`, [belge]);
    await o().sahip.sorgu('ALTER TABLE stok_mal_kabul ENABLE TRIGGER stok_mal_kabul_degismez');
  };
  let talepSira = 0;
  async function siparis(malzemeNo: number, miktar: string): Promise<number> {
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()], s = o().sahip, kisi = kisiler.get('yonetici');
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 97000 + (talepSira += 1), kisi]);
    const kat = await s.tek<{ id: string }>('SELECT id FROM satin_alma_katalog WHERE malzeme_no = $1', [malzemeNo]);
    if (kat === null) await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, malzemeNo]);
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme ORN-sac', $3)", [t, kl, kat?.id ?? katalog]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', current_date, 'ORN Celik')", [t, tk]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return (await s.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, 'adet') RETURNING id", [t, tk, kl, miktar]))!.id;
  }
  const gkkVer = (satirId: number, kabulEdilen: string, hatali: string) => olur(istek('yonetici', 'POST', `/kalite-merkezi/giris/${String(satirId)}/gkk`, { kabul: kabulEdilen, hatali }));

  // Karantinada daha stok yokken: konum pasife alınabilsin.
  test('karantina konumu yoksa giriş kontrolünün iletisi çıkar, hiçbir şey yazılmaz', async () => {
    await kalkan();
    await o().sahip.sorgu("UPDATE stok_konum SET aktif = false WHERE tur = 'karantina'");
    try {
      const r = await yap('/mal-kabul', govde([{ miktar: '10' }]));
      assert.equal(r.durum, 400, JSON.stringify(r.govde));
      assert.match(r.govde.mesaj!, /karantina/i);
      assert.equal(await hepsi(), '');
    } finally { await o().sahip.sorgu("UPDATE stok_konum SET aktif = true WHERE tur = 'karantina'"); }
  });
  // Kabul 1, 3
  for (const hedef of ['red', 'karar_bekliyor', 'sartli'] as const) {
    test(`10 parçanın 3'ü ${hedef}, belge iptal, aynı irsaliyeyle yeniden: 10'u karantinada bekler, Kalite önceki kabulü görür`, async () => {
      const a = await kalkan(hedef);
      irs = ` ${irs.toLowerCase()} `;
      const b = await kabul([{ miktar: '10' }]);
      await bekler(b, a.no, '10 adet girmişti; 3 adet');
      assert.equal(await hepsi(), 'karar_bekliyor 10');
      assert.ok(!b.uyarilar.join().includes('hâlâ duruyor'));
      if (hedef === 'red') {
        await gkkVer(b.satirlar[0]!.id, '7', '3');
        assert.equal((await gorevler(b.satirlar[0]!.id)).some((g) => g.acik), false);
        assert.match(await hepsi(), /serbest 7/);
        assert.equal((await listede(b.satirlar[0]!.id)) ?? null, null);
      }
      await tutar();
    });
  }
  // Kabul 2
  for (const [ad, no] of [['tedarikçi parti no', { tedarikciPartiNo: 'ORN-TP' }], ['döküm no', { dokumNo: 'ORN-DK' }]] as const) {
    test(`yalnız ${ad} aynıysa eşleşir; farklıysa eşleşmez`, async () => {
      const parti = Object.fromEntries(Object.entries(no).map(([k, v]) => [k, `${v}-${String(sira)}`])), a = await kalkan('red', { parti }, irsaliyesiz);
      await beklemez(await kabul([{ miktar: '10', parti: { tedarikciPartiNo: 'ORN-BASKA' } }], { irsaliyeNo: 'ORN-BASKA' }));
      await bekler(await kabul([{ miktar: '10', parti }], irsaliyesiz), a.no, '10 adet girmişti; 3 adet');
    });
  }
  test('yalnız sipariş satırı aynıysa eşleşir; kalkan miktar girildikten sonra aynı siparişin yeni gelen partisi beklemez', async () => {
    const siparisSatirId = await siparis(yer.hm, '30');
    const a = await kalkan('red', { siparisSatirId }, alim);
    await bekler(await kabul([{ miktar: '4', siparisSatirId }], alim), a.no, '10 adet girmişti; 3 adet');
    await bekler(await kabul([{ miktar: '6', siparisSatirId }], alim), a.no, '10 adet girmişti; 3 adet');
    await beklemez(await kabul([{ miktar: '5', siparisSatirId }], alim));
    await tutar();
  });
  test('hiçbir bilgi yazılmazsa eşleşmez; numaralar boşken birbirine eşit sayılmaz', async () => {
    await kalkan('red', {}, irsaliyesiz);
    await beklemez(await kabul([{ miktar: '10' }], irsaliyesiz));
    await kalkan('red', { parti: { dokumNo: `ORN-D-${String(sira)}` } }, irsaliyesiz);
    await beklemez(await kabul([{ miktar: '10', parti: { tedarikciPartiNo: `ORN-D-${String(sira)}` } }], irsaliyesiz));
  });
  // Kabul 4
  test('eşleşmez: başka malzeme, kararsız iptal, Kalite nin iptalden önce bıraktığı, yerinde düzeltilmiş ve iptal edilmemiş belge', async () => {
    const baska = await kart('hammadde');
    await kalkan();
    await beklemez(await kabul([{ miktar: '10', malzemeId: baska }]));
    await yeniFreze();
    await duzelt((await kabul([{ miktar: '10' }])).belge);
    await beklemez(await kabul([{ miktar: '10' }]));
    await yeniFreze();
    const birakilan = await kararli();
    await cevir(birakilan.parti, 'red', 'serbest', 3);
    await duzelt(birakilan.belge);
    await beklemez(await kabul([{ miktar: '10' }]));
    await yeniFreze();
    const yasayan = await kararli();
    await beklemez(await kabul([{ miktar: '5' }]));
    const d = await duzelt(yasayan.belge, [{ miktar: '8' }]);
    assert.deepEqual([d.parti, await stok(d.parti)], [yasayan.parti, 'serbest 5, red 3']);
    await beklemez(await kabul([{ miktar: '2' }]));
  });
  test('30 gün tesis gününe göre sayılır: 30 gün önceki eşleşir, 31 gün önceki eşleşmez', async () => {
    const bas = (n: number, saat: string) => `((now() AT TIME ZONE 'Europe/Istanbul')::date - ${String(n)} + time '${saat}') AT TIME ZONE 'Europe/Istanbul'`;
    for (const [gun, bulunur] of [[bas(29, '12:00'), true], [bas(30, '00:01'), true], [bas(31, '23:59'), false]] as const) {
      await yeniFreze();
      const a = await kalkan();
      await eskit(a.belge, gun);
      const b = await kabul([{ miktar: '10' }]);
      if (bulunur) await bekler(b, a.no, '10 adet girmişti; 3 adet'); else await beklemez(b);
    }
  });
  // Kabul 5
  test('listede eski ve yeni kayıt birlikteyken eskisinin bilgisi de okunur', async () => {
    const gunOnce = (n: number) => `now() - interval '${String(n)} days'`;
    const a = await kalkan(), eski = await kabul([{ miktar: '10' }]);
    await eskit(a.belge, gunOnce(60));
    await eskit(eski.belge, gunOnce(55));
    irs = `${irs}-B`;
    const b = await kalkan(), yeni = await kabul([{ miktar: '10' }]);
    assert.ok((await listede(eski.satirlar[0]!.id))?.includes(a.no));
    assert.ok((await listede(yeni.satirlar[0]!.id))?.includes(b.no));
  });
  test('parça parça girişte kalkan miktar dolana kadar bekler; kalanı aşan satırın tümü bekler', async () => {
    const a = await kalkan();
    await bekler(await kabul([{ miktar: '4' }]), a.no, '10 adet girmişti; 3 adet');
    await bekler(await kabul([{ miktar: '8' }]), a.no, '10 adet girmişti; 3 adet');
    await beklemez(await kabul([{ miktar: '5' }]));
  });
  // Kabul 6, E4
  test('aynı belgede ikiye bölünen giriş, aynı parti no ile de bekler; ikisi ayrı lottur', async () => {
    const parti = { tedarikciPartiNo: `ORN-TP-${String(sira)}` }, a = await kalkan('red', { parti });
    const b = await kabul([{ miktar: '6', parti }, { miktar: '4', parti }]);
    await bekler(b, a.no, '10 adet girmişti; 3 adet');
    assert.equal(new Set(b.satirlar.map((s) => s.parti)).size, 2);
    await beklemez(await kabul([{ miktar: '1', parti }]));
  });
  test('sağlam 6 ve redli 4 satırlı belge iptal edilip yeniden girilince ikisi de bekler; ikisi de redliyse sayı toplamdır', async () => {
    for (const ikisi of [false, true]) {
      await yeniFreze();
      const a = await kabul([{ miktar: '6' }, { miktar: '4' }]);
      await cevir(a.satirlar[1]!.parti, 'serbest', 'red', 2);
      if (ikisi) await cevir(a.satirlar[0]!.parti, 'serbest', 'red', 1);
      await duzelt(a.belge);
      await bekler(await kabul([{ miktar: '6' }, { miktar: '4' }]), a.no, ikisi ? '10 adet girmişti; 3 adet' : '4 adet girmişti; 2 adet');
      await beklemez(await kabul([{ miktar: '1' }]));
    }
  });
  // Kabul 7, E3
  test('yeniden girilen belge karardan önce düzeltilince yeni satır da bekler, görev yenilenir; iptal edilince görev kalkar, üçüncü giriş bekler', async () => {
    const a = await kalkan(), b = await kabul([{ miktar: '10' }]);
    const c = await duzelt(b.belge, [{ miktar: '9' }]);
    await bekler(c, a.no, '10 adet girmişti; 3 adet');
    assert.equal((await gorevler(b.satirlar[0]!.id)).some((g) => g.acik), false);
    await duzelt(c.belge);
    assert.equal((await gorevler(c.satirlar[0]!.id)).some((g) => g.acik), false);
    assert.equal(await hepsi(), '');
    await bekler(await kabul([{ miktar: '10' }]), a.no, '10 adet girmişti; 3 adet');
    await beklemez(await kabul([{ miktar: '1' }]));
    await tutar();
  });
  test('giriş kontrolündeyken iptal edilen satır, aynı belgeden reddedilen öbür satırın kalkan miktarını büyütmez', async () => {
    const [eski, yeni] = [{ dokumNo: `ORN-DE-${irs}` }, { dokumNo: `ORN-DY-${irs}` }];
    await kalkan('red', { parti: eski }, irsaliyesiz);
    const karisik = await kabul([{ miktar: '10', parti: eski }, { miktar: '5', parti: yeni }], irsaliyesiz);
    assert.deepEqual(await Promise.all(karisik.satirlar.map((s) => stok(s.parti))), ['karar_bekliyor 10', 'serbest 5']);
    await cevir(karisik.satirlar[1]!.parti, 'serbest', 'red', 2);
    await duzelt(karisik.belge);
    await bekler(await kabul([{ miktar: '5', parti: yeni }], irsaliyesiz), karisik.no, '5 adet girmişti; 2 adet');
    await beklemez(await kabul([{ miktar: '5', parti: yeni }], irsaliyesiz));
  });
  test('bekleyen belge, parti no değiştirilip 30 gün geçtikten sonra düzeltilse de bekler; bilgi iki düzeltme sonra da okunur', async () => {
    const parti = { tedarikciPartiNo: `ORN-TP-${String(sira)}` }, a = await kalkan('red', { parti }, irsaliyesiz), b = await kabul([{ miktar: '10', parti }], irsaliyesiz);
    await eskit(a.belge, "now() - interval '40 days'");
    await eskit(b.belge, "now() - interval '20 days'");
    const c = await duzelt(b.belge, [{ miktar: '9' }]);
    await bekler(c, a.no, '10 adet girmişti; 3 adet');
    await bekler(await duzelt(c.belge, [{ miktar: '8', parti: { dokumNo: 'ORN-YENI' } }]), a.no, '10 adet girmişti; 3 adet');
  });
  // Kabul 9
  test('seçilen raf kabulü durdurmaz: parça karantinadadır, raf hedef olarak yazılır; raf olmayan yer söylenir; karantina seçilebilir', async () => {
    const depo = "SELECT id FROM stok_depo WHERE kod = 'ANA'", raf = await ekle(`INSERT INTO stok_konum (depo_id, kod, tur) VALUES ((${depo}), 'ORN-ZM-1', 'depo_zemini') RETURNING id`);
    const alan = await ekle(`INSERT INTO stok_konum (depo_id, kod, tur) VALUES ((${depo}), 'ORN-ARA-1', 'ara_alan') RETURNING id`), krn2 = await ekle(`INSERT INTO stok_konum (depo_id, kod, tur) VALUES ((${depo}), 'ORN-KRN-2', 'karantina') RETURNING id`);
    const a = await kalkan(), hurda = await ekle(`INSERT INTO stok_konum (depo_id, kod, tur) VALUES ((${depo}), 'ORN-HRD-1', 'hurda') RETURNING id`);
    const gecersiz = await yap('/mal-kabul', govde([{ miktar: '4', konumId: hurda }]));
    assert.deepEqual([gecersiz.durum, gecersiz.govde.alan], [400, 'satirlar.0.konumId']);
    const b = await kabul([{ miktar: '4', konumId: raf }]);
    await bekler(b, a.no, '10 adet girmişti; 3 adet');
    assert.equal(b.satirlar[0]!.hedef, raf);
    assert.match(b.uyarilar.join(), /ORN-ZM-1, kabulden sonra gideceği raf olarak yazıldı\.$/);
    const c = await kabul([{ miktar: '3', konumId: alan, hedefKonumId: raf }]);
    await bekler(c, a.no, '10 adet girmişti; 3 adet');
    assert.deepEqual([c.satirlar[0]!.hedef, /Seçilen yer \(ORN-ARA-1\) kullanılmadı\.$/.test(c.uyarilar.join())], [raf, true]);
    const d = await kabul([{ miktar: '3', konumId: krn2 }]);
    assert.deepEqual([d.satirlar[0]!.konum, d.satirlar[0]!.hedef, await stok(d.parti)], [krn2, null, 'karar_bekliyor 3']);
    assert.match(d.uyarilar.join(), /kabul kalktı\.$/);
  });
  // Kabul 9a, 9b
  test('lotun başka kabulü yaşıyorsa Kalite\'ye giden cümle orada duranı söyler, kabulü yazana giden söylemez; eski lot sonradan bırakılsa da ölçü iptalden önceki hâldir', async () => {
    const a = await kabul([{ miktar: '10' }]), ortak = await kabul([{ miktar: '5', partiId: a.parti }]);
    await cevir(a.parti, 'serbest', 'red', 3);
    await duzelt(ortak.belge);
    assert.equal(await stok(a.parti), 'serbest 7, red 3');
    const ilk = await kabul([{ miktar: '2' }]), durur = /Eski lotta \(\S+\) 3 adet hâlâ duruyor; aynı parçaysa önce orada serbest bırakın, sonra burada karar verin\./;
    await bekler(ilk, ortak.no, '5 adet girmişti; 3 adet');
    assert.match((await gorevler(ilk.satirlar[0]!.id))[0]!.metin, durur);
    assert.match((await listede(ilk.satirlar[0]!.id))!, durur);
    await cevir(a.parti, 'red', 'serbest', 3);
    const sonraki = await kabul([{ miktar: '3' }]);
    await bekler(sonraki, ortak.no, '5 adet girmişti; 3 adet');
    assert.ok(!(await listede(ilk.satirlar[0]!.id))!.includes('hâlâ duruyor'));
  });
  test('eski lotun kendisi seçilirse öbür bilgiler boşken de eşleşir; başka lot seçilirse numarası o lottan okunur', async () => {
    const parti = { tedarikciPartiNo: `ORN-TP-${String(sira)}` }, a = await kalkan('red', { parti }, irsaliyesiz);
    const baska = await kabul([{ miktar: '1', parti: { dokumNo: 'ORN-X' } }], irsaliyesiz), ayniNolu = await kabul([{ miktar: '2', partiId: a.parti }], irsaliyesiz);
    assert.equal(ayniNolu.parti, a.parti);
    await bekler(ayniNolu, a.no, '10 adet girmişti; 3 adet');
    assert.ok(!(await listede(ayniNolu.satirlar[0]!.id))!.includes('hâlâ duruyor'));
    const c = await kabul([{ miktar: '2', partiId: baska.parti }], irsaliyesiz);
    assert.equal(await stok(c.parti), 'serbest 3');
    const d = await kabul([{ miktar: '3', parti }], irsaliyesiz);
    await bekler(d, a.no, '10 adet girmişti; 3 adet');
    const e = await kabul([{ miktar: '1', partiId: d.parti }], irsaliyesiz);
    assert.equal(await stok(e.parti), 'karar_bekliyor 4');
  });
  // E1, E2
  test('belgedeki öbür satıra aktarılan redli parça da bekler; yalnız redli satırı çıkarılan belgenin parçası yeniden girilince bekler', async () => {
    const a = await kabul([{ miktar: '10' }, { miktar: '5' }]);
    await cevir(a.parti, 'serbest', 'red', 3);
    await bekler(await duzelt(a.belge, [{ miktar: '0' }, { miktar: '15' }]), a.no, '10 adet girmişti; 3 adet');
    const baska = await kart('hammadde');
    await yeniFreze();
    const b = await kabul([{ miktar: '10' }, { miktar: '5', malzemeId: baska }]);
    await cevir(b.parti, 'serbest', 'red', 3);
    await beklemez(await duzelt(b.belge, [{ miktar: '5', malzemeId: baska }]));
    await bekler(await kabul([{ miktar: '10' }]), b.no, '10 adet girmişti; 3 adet');
    await beklemez(await kabul([{ miktar: '5', malzemeId: baska }]));
  });
  test('aynı lota yazılan düzeltme beklemeye alınmaz; yerinde düzeltilip iptal edilen zincirde miktar bir kez sayılır', async () => {
    const a = await kararli(), d = await duzelt(a.belge, [{ miktar: '9' }]);
    assert.equal(await stok(d.parti), 'serbest 6, red 3');
    await duzelt(d.belge);
    await bekler(await kabul([{ miktar: '9' }]), d.no, '9 adet girmişti; 3 adet');
    const sonraki = await kabul([{ miktar: '9' }]);
    await beklemez(sonraki);
    await cevir(sonraki.parti, 'serbest', 'red', 2);
    const bekleyen = await ekle('SELECT max(mal_kabul_id)::int AS id FROM stok_mal_kabul_satiri s WHERE malzeme_id = $1 AND mal_kabul_id < $2', [yer.hm, sonraki.belge]);
    await duzelt(bekleyen);
    const yerinde = await duzelt(sonraki.belge, [{ miktar: '8' }]);
    assert.deepEqual([yerinde.parti, await stok(yerinde.parti)], [sonraki.parti, 'serbest 6, red 2']);
    await tutar();
  });
  test('aynı siparişin önceki kabulü aynı lotunda düzeltilince yeni gelmiş sayılmaz, kalkan miktarı karşılamaz', async () => {
    const siparisSatirId = await siparis(yer.hm, '40');
    const onceki = await kararli('red', { siparisSatirId }, alim), eski = await kalkan('red', { siparisSatirId }, alim);
    assert.equal((await duzelt(onceki.belge, [{ miktar: '10', siparisSatirId }], { irsaliyeNo: `${irs}-Y` })).parti, onceki.parti);
    await bekler(await kabul([{ miktar: '10', siparisSatirId }], alim), eski.no, '10 adet girmişti; 3 adet');
  });
  // Düzeltme yeni gelen mal değildir; ne bekler ne kalkan miktarı doldurur.
  test('aynı siparişin sağlam kabulü düzeltilince beklemez, reddedilen parçanın yerini doldurmaz', async () => {
    const siparisSatirId = await siparis(yer.hm, '60'), b = await kabul([{ miktar: '10', siparisSatirId }], alim), a = await kalkan('red', { siparisSatirId }, alim);
    await beklemez(await duzelt(b.belge, [{ miktar: '10', siparisSatirId }], { irsaliyeNo: `${irs}-D` }));
    await bekler(await kabul([{ miktar: '10', siparisSatirId }], alim), a.no, '10 adet girmişti; 3 adet');
  });
  test('parça parça yeniden girişin arasında sağlam kabul düzeltilirse kalan parça yine bekler', async () => {
    const siparisSatirId = await siparis(yer.hm, '60'), b = await kabul([{ miktar: '10', siparisSatirId }], alim), a = await kalkan('red', { siparisSatirId }, alim);
    await bekler(await kabul([{ miktar: '4', siparisSatirId }], alim), a.no, '10 adet girmişti; 3 adet');
    await beklemez(await duzelt(b.belge, [{ miktar: '9', siparisSatirId }]));
    await bekler(await kabul([{ miktar: '6', siparisSatirId }], alim), a.no, '10 adet girmişti; 3 adet');
  });
  test('aynı irsaliyeli iki belgeden sağlamı düzeltilince beklemez', async () => {
    const b = await kabul([{ miktar: '10' }]), a = await kalkan();
    await beklemez(await duzelt(b.belge, [{ miktar: '8' }]));
    await bekler(await kabul([{ miktar: '10' }]), a.no, '10 adet girmişti; 3 adet');
  });
  test('sağlam kabul düzeltmede büyütülürse satırın hepsi yeniden giriş sayılır', async () => {
    const siparisSatirId = await siparis(yer.hm, '60'), b = await kabul([{ miktar: '10', siparisSatirId }], alim), a = await kalkan('red', { siparisSatirId }, alim);
    await bekler(await duzelt(b.belge, [{ miktar: '20', siparisSatirId }]), a.no, '10 adet girmişti; 3 adet');
  });
  test('bekleyen yeniden giriş geri alınınca arada gelen yeni mal yerini doldurmaz', async () => {
    const siparisSatirId = await siparis(yer.hm, '60'), a = await kalkan('red', { siparisSatirId }, alim);
    const bekleyen = await kabul([{ miktar: '10', siparisSatirId }], alim);
    await bekler(bekleyen, a.no, '10 adet girmişti; 3 adet');
    await beklemez(await kabul([{ miktar: '10', siparisSatirId }], alim));
    await duzelt(bekleyen.belge);
    const son = await kabul([{ miktar: '10', siparisSatirId }], alim);
    assert.match(await stok(son.parti), /^karar_bekliyor 10$/);
  });
  // Kabul 11
  test('kartı giriş kontrolü isteyen malzemede metin değişmez', async () => {
    await kalkan();
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [yer.hm]);
    const b = await kabul([{ miktar: '10' }]);
    assert.equal(await stok(b.parti), 'karar_bekliyor 10');
    assert.ok(!(await gorevler(b.satirlar[0]!.id))[0]!.metin.includes('girmişti'));
    assert.deepEqual([b.uyarilar, await listede(b.satirlar[0]!.id)], [[], null]);
  });
  test('aynı irsaliyeyle gelen müşteri iadesi ve fason dönüşü yeniden giriş sayılmaz; iptal edilen fason dönüşü aranmaz', async () => {
    await kalkan();
    const firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Deneme Firma', 'musteri', $1) RETURNING id", [kisiler.get('yonetici')]);
    const iade = await kabul([{ miktar: '10', iade: { neden: 'yanlis_fazla', sevkHareketId: null, aciklama: 'ORN etiketsiz geldi' } }], { tur: 'iade', musteriFirmaId: firma });
    assert.deepEqual([iade.uyarilar.filter((u) => u.includes('girmişti')), await listede(iade.satirlar[0]!.id)], [[], null]);
    assert.ok(!(await gorevler(iade.satirlar[0]!.id)).some((g) => g.metin.includes('girmişti')));
    const firmada = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, 'ORN-FSN', 'fason', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [firma]);
    const hizmet = await ekle(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, hizmet_yonu, acan_kisi_id, guncelleyen_kisi_id)
      VALUES ('orn-yg-hizmet', 'hizmet', 'ORN-KE-', 9001, 'aktif', '{"id":"orn-yg-hizmet","com":{"ad":"ORN kaplama","birim":"adet"}}', 'alinan', $1, $1) RETURNING no AS id`, [kisiler.get('yonetici')]);
    await beklemez(await kabul([{ miktar: '10', siparisSatirId: await siparis(hizmet, '10'), fason: { malzemeId: yer.hm, konumId: firmada } }], { tur: 'satin_alma', eksiOnay: true }));
    const fasonlu = { irsaliyeNo: `${irs}-F` };
    const donus = await kabul([{ miktar: '10', siparisSatirId: await siparis(hizmet, '10'), fason: { malzemeId: yer.hm, konumId: firmada } }], { tur: 'satin_alma', eksiOnay: true, ...fasonlu });
    await cevir(donus.parti, 'serbest', 'red', 3);
    await duzelt(donus.belge);
    await beklemez(await kabul([{ miktar: '10' }], fasonlu));
  });
  // Kabul 12. Belge numarası kabul ile iptali sıraya koyar; sıra kilitle kurulur, süreye bakılmaz.
  test('iptal sürerken gelen giriş onu bekler ve eşleşir; giriş önce bittiyse serbesttir', async () => {
    const a = await kararli(), kisi = await kisiOku('yonetici');
    let gelen: Promise<Kabul> | undefined, bitti = false;
    await o().vt.tx(async (db) => {
      await malKabulDuzelt(db, kisi, a.belge, { satirlar: [] }, () => undefined);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      gelen = kabul([{ miktar: '10' }]).finally(() => { bitti = true; });
      gelen.catch(() => undefined);
      for (let i = 0; i < 200 && !bitti; i += 1) {
        if ((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0) return;
        await new Promise((r) => { setTimeout(r, 25); });
      }
      assert.fail('Giriş iptali beklemedi.');
    });
    await bekler(await gelen!, a.no, '10 adet girmişti; 3 adet');
    await yeniFreze();
    const b = await kararli(), once = await kabul([{ miktar: '10' }]);
    await duzelt(b.belge);
    await beklemez(once);
    await tutar();
  });
  test('aynı anda iki kişi yeniden girerse kalkan miktar bir kez karşılanır: biri bekler, öbürü serbesttir', async () => {
    const a = await kalkan(), l = await Promise.all([kabul([{ miktar: '10' }]), kabul([{ miktar: '10' }])]);
    const [ilk, sonraki] = l.sort((x, y) => x.belge - y.belge);
    await bekler(ilk!, a.no, '10 adet girmişti; 3 adet');
    await beklemez(sonraki!);
  });
});
