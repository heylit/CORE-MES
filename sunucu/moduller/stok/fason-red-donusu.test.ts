import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { kmEtkilenenSorusu, kmKarantinaSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { onayKarari } from '../../test-ortak.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { type EtkilenenSecim, ilkSatirlar } from './etkilenen-cevap-ortak.test.ts';
import { sartliFasonOrtami, type Cevap, type Emir, type EmirGirdisi } from './sartli-fason-ortak.test.ts';

// 4825: firmadaki parça kalitesine bakılmadan sayılır; red parça karantinaya red döner, yeni karar beklemez. GKK'lı fasonun iki düzeni:
// 'karantina' (karar fason adımının kendisinde) ve 'eski' (arkasında ayrı GKK adımı).
// Paketler ayrı veritabanında koşar; süre sınırı paket başınadır.
for (const paket of ['donus', 'ortak'] as const) for (const bolum of [0, 1]) describe(`stok: firmada red olan parçanın dönüşü, ${paket} (gerçek PostgreSQL), ${bolum + 1}. bölüm`, { timeout: 240_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { d, o, ekle, istek, kart, uretilen, cevir, firma, firmaKonumu, gonder, duzelt, olur, hizmetSiparisi, donus, muayene, yerde, istasyonda, denge, gorevMetni, oda, statu } = sartliFasonOrtami(`stok_fason_red_${paket}_${bolum}`);

  let sira = 0;
  type Adim = { durum: string; saglam: number | null; kabul: number | null };
  const ADIM_SECIMI = 'SELECT durum, saglam_adet AS saglam, gkk_kabul_adet AS kabul FROM uretim_emirleri_is_emri WHERE';
  const adimi = async (isEmriId: number): Promise<Adim> => (await o().vt.tek<Adim>(`${ADIM_SECIMI} id = $1`, [isEmriId]))!;
  const gkkAdimi = async (e: Emir): Promise<Adim> => (await o().vt.tek<Adim>(`${ADIM_SECIMI} uretim_emri_id = $1 AND ek_aciklama = 'Otomatik GKK'`, [e.id]))!;
  const donenler = async (e: Emir): Promise<number[]> => Object.values((await o().vt.tek<{ adet: number; hurda: number }>(
    "SELECT COALESCE(sum(adet), 0)::int AS adet, COALESCE(sum(hurda_adet), 0)::int AS hurda FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.op20]))!);
  const acikGorev = (e: Emir): Promise<number> => ekle(
    "SELECT count(*)::int AS id FROM bildirim_kaydi WHERE tur = 'stok.fason-gkk-bekliyor' AND yapildi IS NULL AND strpos(baslik, (SELECT emir_no FROM uretim_emri WHERE id = $1) || ' · OP') > 0", [e.id]);
  const tamamla = (e: Emir) => istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.op20)}/fason-tamamla`, {});
  const karar = (e: Emir, g: { serbest?: number; sartli?: number; red?: number }, isEmriId = e.op20) => istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(isEmriId)}/karar`, g);
  const ozet = async (e: Emir) => (await istek<{ bekleyenAdet: number; serbest: number; red: number; redDonen: number; ncrSerbest: number }>('kalite', 'GET', `/kalite-merkezi/giris/fason/${String(e.op20)}/ozet`)).govde;
  const donusUyarilari = async (c: ReturnType<typeof donus>): Promise<string[]> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); return (x.govde as { uyarilar?: string[] }).uyarilar ?? []; };
  const lotNo = async (e: Emir): Promise<string> => (await o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [e.parti]))!.no;
  const ncrAc = async (e: Emir, adet: number): Promise<(konumId?: number, serbestAdet?: number) => Promise<Cevap<{ uyari?: string | null }>>> => {
    const [kimlik, lot] = [`orn-sf-ncr-${String(sira += 1)}`, await lotNo(e)];
    const govde = { no: kimlik, durum: 'Açık', emir: '', lot, miktar: String(adet * e.birim) };
    const ac = (etkilenenParcalar?: EtkilenenSecim) => istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null, ...(etkilenenParcalar === undefined ? {} : { etkilenenParcalar }) });
    let c = await ac();
    const soru = kmEtkilenenSorusu.safeParse((c.govde as { ayrinti?: unknown }).ayrinti);
    if (soru.success) c = await ac(ilkSatirlar(soru.data.etkilenenParcalar));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const gonder = (konumId?: number, serbestMiktarlar?: { partiId: number; miktar: string }[]) => istek<{ uyari?: string | null }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
      govde: { ...govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan' }, surum: c.govde.surum, ...(konumId === undefined ? {} : { karantinaHedefKonumId: konumId }),
      ...(serbestMiktarlar === undefined ? {} : { serbestMiktarlar }),
    });
    // Adet verilmezse kişi penceredeki sayıya dokunmamıştır: sorulan her lotun redinin bütünü yazılır.
    return async (konumId, serbestAdet) => {
      if (serbestAdet !== undefined) return gonder(konumId, [{ partiId: e.parti, miktar: String(serbestAdet * e.birim) }]);
      const ilk = await gonder(konumId);
      const soru = kmKarantinaSorusu.safeParse((ilk.govde as { ayrinti?: unknown }).ayrinti);
      return soru.success ? gonder(konumId, soru.data.karantinaPartileri.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar }))) : ilk;
    };
  };
  if (paket === 'donus') {
  for (const rota of ['girdili', 'girdisiz'] as const) {
    const birim = rota === 'girdili' ? 2.5 : 1;
    const x = (l: Partial<Record<KaliteDurumu, number>>) => Object.fromEntries(Object.entries(l).map(([k, n]) => [k, n * birim]));
    // `adet` serbest gider (lotta başka parça kalmaz), sonra firmadayken verilen adetlerin kalitesi değişir.
    const giden = async (f: number, adet: number, firmada: Partial<Record<KaliteDurumu, number>>, g: Partial<EmirGirdisi> & { eski?: true } = {}): Promise<Emir> => {
      const { eski, ...ek } = g;
      const e = await uretilen({ rota, firma: f, lotAdedi: adet, ...(eski ? {} : { model: 'karantina' as const }), ...ek }, adet, 0);
      await gonder(e, adet);
      for (const [k, n] of Object.entries(firmada) as [KaliteDurumu, number][]) await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', k, n);
      return e;
    };
    const firmadaki = (e: Emir, f: number) => yerde(e, { firma: f }, e.parti);
    const karantinada = (e: Emir) => yerde(e, { tur: 'karantina' }, e.parti);

    test(`4825 T1, T7 (${rota}): firmadayken red olan parça karantinaya red döner, karar yalnız ötekileri bekler; kabul verilince adım kapanır`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 2 });
      assert.deepEqual(await donusUyarilari(donus(e, 5)), ["Dönen parçanın 2 adedi red: karantinaya red girdi. Kararı Kalite Merkezi'ndeki uygunsuzluk kaydındadır."]);
      assert.deepEqual([await donenler(e), await firmadaki(e, f), await karantinada(e)], [[5, 0], {}, x({ karar_bekliyor: 3, red: 2 })]);
      assert.equal(await gorevMetni(e), '3 adet karantinada, kalite kararı bekliyor.');
      const o1 = await ozet(e);
      assert.deepEqual([o1.bekleyenAdet, o1.red, o1.redDonen, o1.ncrSerbest], [3, 0, 2, 0], 'red dönen GKK reddi değildir');
      const bekleyenler = await istek<{ fason: { fasonIsEmriId: number; gelenAdet: number; bekleyenAdet: number; redDonenAdet: number }[] }>('kalite', 'GET', '/kalite-merkezi/giris/bekleyenler');
      assert.deepEqual(bekleyenler.govde.fason.filter((l) => l.fasonIsEmriId === e.op20).map((l) => [l.gelenAdet, l.bekleyenAdet, l.redDonenAdet]), [[3, 3, 2]]);
      assert.equal((await tamamla(e)).durum, 409);
      assert.equal((await karar(e, { serbest: 4 })).durum, 400, 'red dönen için karar verilmez');
      await olur(karar(e, { serbest: 3 }));
      assert.deepEqual([await adimi(e.op20), await acikGorev(e), await yerde(e, { tur: 'kabul' }, e.parti), await karantinada(e)], [{ durum: 'tamam', saglam: 3, kabul: 3 }, 0, x({ serbest: 3 }), x({ red: 2 })]);
      await denge();
    });

    test(`4825 T3, T6 (${rota}): hepsi red dönünce GKK görevi açılmaz, adım sağlamsız kapanır`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 5 });
      assert.equal((await donusUyarilari(donus(e, 5))).length, 1);
      assert.deepEqual([await donenler(e), await karantinada(e), await gorevMetni(e), await adimi(e.op20)], [[5, 0], x({ red: 5 }), '', { durum: 'tamam', saglam: 0, kabul: 0 }]);
      // Arkasında ayrı GKK adımı olan fason: karar bekleyen olmayınca fasonun tamamlanması GKK adımını da kapatır.
      const y = await giden(f, 5, { red: 5 }, { eski: true });
      await donusUyarilari(donus(y, 5));
      await olur(tamamla(y));
      assert.deepEqual([await adimi(y.op20).then((a) => a.durum), await gkkAdimi(y)], ['tamam', { durum: 'tamam', saglam: 0, kabul: null }]);
      await denge();
    });

    test(`4825 T4, T22 (${rota}): kısmi dönüşte en iyi kalite önce döner; kalan firmada görünür`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { sartli: 1, karar_bekliyor: 1, red: 2 });
      await donusUyarilari(donus(e, 2));
      assert.deepEqual([await firmadaki(e, f), await karantinada(e)], [x({ karar_bekliyor: 1, red: 2 }), x({ karar_bekliyor: 2 })]);
      await donusUyarilari(donus(e, 2));
      assert.deepEqual([await firmadaki(e, f), await karantinada(e)], [x({ red: 1 }), x({ karar_bekliyor: 3, red: 1 })]);
      await donusUyarilari(donus(e, 1));
      assert.deepEqual([await firmadaki(e, f), await karantinada(e), await donenler(e)], [{}, x({ karar_bekliyor: 3, red: 2 }), [5, 0]]);
      const c = await donus(e, 1);
      assert.deepEqual([c.durum, c.govde.mesaj], [400, 'Bu işin firmaya giden parçalarının hepsi döndü; firmada dönecek parça kalmadı.']);
      await denge();
    });

    for (const [kotu, kotuYer] of [['red', 'yolda'], ['red', 'fason'], ['sartli', 'fason']] as const) test(`4825 T5 (${rota}): bir konumdaki ${kotu} (${kotuYer}), öteki konumdaki serbestten önce dönmez`, async () => {
      const f = await firma();
      await ekle("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`ORN Nokta ${String(f)}`, f]);
      const e = await uretilen({ rota, firma: f, gkksiz: true }, 2, 0);
      await gonder(e, 1);
      const is = await ekle("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND is_id IS NOT NULL", [e.id]);
      const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
      await olur(istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'tamamlandi', tarih: bugun, not: null }));
      await gonder(e, 1);
      await cevir(e, await firmaKonumu(f, kotuYer), 'serbest', kotu, 1);
      await muayene(e, 2);
      assert.deepEqual([await yerde(e, { firma: f, tur: 'yolda' }, e.parti), await yerde(e, { firma: f, tur: 'fason' }, e.parti)], [x({ [kotuYer === 'yolda' ? kotu : 'serbest']: 1 }), x({ [kotuYer === 'fason' ? kotu : 'serbest']: 1 })]);
      await donusUyarilari(donus(e, 1));
      assert.deepEqual([await firmadaki(e, f), await yerde(e, { tur: 'kabul' }, e.parti)], [x({ [kotu]: 1 }), x({ serbest: 1 })]);
      await denge();
    });

    test(`4825 T8 (${rota}): döndükten sonra karantinada red olan parça da karar beklemez; sıra farkı sonucu değiştirmez`, async () => {
      for (const once of ['ncr', 'karar'] as const) {
        const f = await firma();
        const e = await giden(f, 5, {});
        await donusUyarilari(donus(e, 5));
        if (once === 'karar') await olur(karar(e, { serbest: 3 }));
        await ncrAc(e, 5);
        // Uygunsuzluk miktarı lotun ilk bulunan satırlarından düşer; karar önce verildiyse yalnız karar bekleyen 2 adet kalmıştır.
        const k = await karantinada(e);
        assert.deepEqual([k.karar_bekliyor ?? 0, await acikGorev(e)], [0, 0], once);
        assert.equal((await onayKarari(o().vt, 'stok.fason-gkk-bekliyor', `fason-gkk:${String(e.id)}:20`))?.[0], 'kapandi', once);
        assert.deepEqual(await adimi(e.op20), once === 'ncr' ? { durum: 'tamam', saglam: 0, kabul: 0 } : { durum: 'tamam', saglam: 3, kabul: 3 }, once);
      }
      await denge();
    });

    test(`4825 T9 (${rota}): GKK'sız dönüşte red parça kabule değil karantinaya girer; karantina yoksa hiçbir şey yazılmaz`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 2 }, { eski: true, gkksiz: true });
      await muayene(e, 5);
      const kutular = (await o().sahip.sorgu<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina'")).map((k) => k.id);
      await o().sahip.sorgu("UPDATE stok_konum SET tur = 'depo_zemini' WHERE id = ANY($1::int[])", [kutular]);
      try {
        const c = await donus(e, 5);
        assert.deepEqual([c.durum === 200, await donenler(e), await firmadaki(e, f)], [false, [0, 0], x({ serbest: 3, red: 2 })], JSON.stringify(c.govde));
        assert.match(c.govde.mesaj ?? '', /arantina/);
      } finally { await o().sahip.sorgu("UPDATE stok_konum SET tur = 'karantina' WHERE id = ANY($1::int[])", [kutular]); }
      assert.deepEqual(await donusUyarilari(donus(e, 2)), ['Firmada 2 adet red parça daha var; gelenlerin içindeyse ayırın.']);
      assert.equal((await donusUyarilari(donus(e, 3))).length, 1);
      assert.deepEqual([await yerde(e, { tur: 'kabul' }, e.parti), await karantinada(e), await adimi(e.op20).then((a) => a.kabul), await acikGorev(e)], [x({ serbest: 3 }), x({ red: 2 }), 3, 0]);
      await olur(tamamla(e));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 3, kabul: 3 });
      await denge();
    });

    test(`4825 T10 (${rota}): kaynağında muayenede hasar ve red ayrı sayılır`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 2 }, { eski: true, gkksiz: true });
      await muayene(e, 5);
      const c = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: e.malzeme, miktar: '4', siparisSatirId: await hizmetSiparisi(), fasonIsi: { isEmriId: e.op20, hasarAdet: 1 } }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await donenler(e), await firmadaki(e, f), await yerde(e, { tur: 'kabul' }, e.parti), await karantinada(e)], [[4, 1], {}, x({ serbest: 2 }), x({ red: 2 })]);
      await olur(tamamla(e));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 2, kabul: 2 });
      await denge();
    });

    test(`4825 T12, T23 (${rota}): red dönen parça uygunsuzluk "kullan" diye kapanınca kabulde serbesttir ve adımın sağlamına sayılır; kapanmış adıma eklenmez`, async () => {
      const f = await firma();
      const e = await giden(f, 5, {});
      const kapat = await ncrAc(e, 2);
      assert.deepEqual(await firmadaki(e, f), x({ serbest: 3, red: 2 }));
      await donusUyarilari(donus(e, 5));
      const c = await kapat();
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.match(JSON.stringify(c.govde), /giriş kontrolü \(GKK\) yapılmamıştı/);
      assert.deepEqual([await firmadaki(e, f), await karantinada(e), await yerde(e, { tur: 'kabul' }, e.parti)], [{}, x({ karar_bekliyor: 3 }), x({ serbest: 2 })]);
      const oz = await ozet(e);
      assert.deepEqual([oz.bekleyenAdet, oz.serbest, oz.ncrSerbest, (await adimi(e.op20)).kabul], [3, 0, 2, 2], 'uygunsuzluk kararı GKK kabulü sayılmaz');
      await olur(karar(e, { serbest: 2, red: 1 }));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 4, kabul: 4 });

      // Adım kapandıktan sonra serbest kalan parça stokta serbesttir, adımın sağlamı değişmez.
      const y = await giden(f, 3, {});
      const kapatY = await ncrAc(y, 1);
      await donusUyarilari(donus(y, 3));
      await olur(karar(y, { serbest: 2 }));
      assert.deepEqual(await adimi(y.op20), { durum: 'tamam', saglam: 2, kabul: 2 });
      await olur(kapatY());
      assert.deepEqual([await adimi(y.op20), await karantinada(y), await yerde(y, { tur: 'kabul' }, y.parti)], [{ durum: 'tamam', saglam: 2, kabul: 2 }, {}, x({ serbest: 3 })]);
      await denge();
    });

    test(`4825 T12b (${rota}): miktarla kapanışta yalnız yazılan adet çıkar; seçilen konum geçer`, async () => {
      const f = await firma();
      const e = await giden(f, 4, {});
      const kapat = await ncrAc(e, 3);
      await donusUyarilari(donus(e, 4));
      const raf = await oda();
      await olur(kapat(raf, 2));
      assert.deepEqual([await yerde(e, { konum: raf }, e.parti), await karantinada(e), (await adimi(e.op20)).kabul], [x({ serbest: 2 }), x({ karar_bekliyor: 1, red: 1 }), 2]);
      await olur(karar(e, { serbest: 1 }));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 3, kabul: 3 });
      await denge();
    });

    test(`4825 T13 (${rota}): uygunsuzluk parça firmadayken kapanınca dönüş olağan karar bekler`, async () => {
      const f = await firma();
      const e = await giden(f, 3, {});
      const kapat = await ncrAc(e, 2);
      await olur(kapat());
      assert.deepEqual(await firmadaki(e, f), x({ serbest: 3 }));
      assert.deepEqual(await donusUyarilari(donus(e, 3)), []);
      assert.deepEqual([await karantinada(e), (await ozet(e)).ncrSerbest], [x({ karar_bekliyor: 3 }), 0]);
      await denge();
    });

    test(`4825 T17, T19 (${rota}): aktarımda kalite korunur, hurda en iyi kaliteden düşer; ikinci firmadan red döner`, async () => {
      const [f, f2] = [await firma(), await firma()];
      const e = await giden(f, 5, { sartli: 1, karar_bekliyor: 1, red: 2 }, { eski: true, gkksiz: true, ikinciFirma: f2 });
      const aktar = (saglamAdet: number, hurdaAdet: number) => olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: e.op20, saglamAdet, hurdaAdet }));
      await aktar(1, 2);
      assert.deepEqual([await firmadaki(e, f), await firmadaki(e, f2)], [x({ red: 2 }), x({ serbest: 1 })]);
      await aktar(2, 0);
      assert.deepEqual([await firmadaki(e, f), await firmadaki(e, f2)], [{}, x({ serbest: 1, red: 2 })]);
      if (rota === 'girdisiz') {
        await olur(tamamla(e));
        await muayene(e, 3, 2);
        await gonder(e, 3, {}, e.op30);
        assert.deepEqual(await firmadaki(e, f2), x({ serbest: 1, red: 2 }), 'gidiş kaydı parçayı ikinci kez taşımaz');
        await donusUyarilari(donus(e, 3, e.malzeme, e.op30));
        assert.deepEqual([await firmadaki(e, f2), await karantinada(e)], [{}, x({ karar_bekliyor: 1, red: 2 })]);
      }
      await denge();
    });

    test(`4825 T20 (${rota}): eşzamanlı iki dönüş firmadakinden fazlasını almaz, red parça bir kez döner`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 2 });
      const l = await Promise.all([donus(e, 4), donus(e, 4)]);
      assert.ok(l.every((c) => [200, 400, 409].includes(c.durum)) && l.some((c) => c.durum === 200), JSON.stringify(l.map((c) => c.govde)));
      if ((await donenler(e))[0]! < 5) await donusUyarilari(donus(e, 1));
      assert.deepEqual([await donenler(e), await firmadaki(e, f), await karantinada(e)], [[5, 0], {}, x({ karar_bekliyor: 3, red: 2 })]);
      await denge();
    });

    test(`4825 T24 (${rota}): firmadayken red ve karar bekleyen olan parçanın gidişi düzeltilince bugünkü kalitesiyle istasyona döner`, async () => {
      const f = await firma();
      const e = await uretilen({ rota, firma: f, lotAdedi: 5 }, 5, 0);
      const [, g] = await gonder(e, 5);
      for (const k of ['red', 'karar_bekliyor'] as const) await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', k, 1, true);
      await olur(duzelt(e, g, 3));
      assert.deepEqual([await istasyonda(e), await firmadaki(e, f)], [x({ serbest: 2 }), x({ serbest: 1, karar_bekliyor: 1, red: 1 })]);
      await olur(duzelt(e, g, 0));
      assert.deepEqual([await istasyonda(e), await firmadaki(e, f)], [x({ serbest: 3, karar_bekliyor: 1, red: 1 }), {}]);
      await denge();
    });
  }
  }

  if (paket === 'ortak') {
  for (const emirsiz of [false, true]) {
    test(`4825 T21: aynı lottan iki emir aynı firmadayken biri ötekinin red parçasını alamaz (${emirsiz ? 'uygunsuzluk lota' : 'karar emre'} yazılmış)`, async () => {
      const f = await firma();
      const a = await uretilen({ firma: f, model: 'karantina' }, 3, 0);
      const b = await uretilen({ firma: f, model: 'karantina', ist: a.ist, parti: a.parti }, 3, 0);
      await gonder(a, 3);
      await gonder(b, 3);
      await cevir(b, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 2, emirsiz);
      assert.deepEqual(await donusUyarilari(donus(a, 3)), []);
      assert.deepEqual(await yerde(b, { firma: f }), { serbest: 2.5, red: 5 });
      assert.equal((await donus(a, 1)).durum, 400, 'kendi gideni bitti');
      await donusUyarilari(donus(b, 3));
      assert.deepEqual([await yerde(b, { firma: f }), await yerde(b, { tur: 'karantina' }), await donenler(a), await donenler(b)], [{}, { karar_bekliyor: 10, red: 5 }, [3, 0], [3, 0]]);
      await denge();
    });
  }

  test('4825 T21b: ortak lotta uygunsuzluk kapanınca serbest kalan parça, bekleyeni olan öteki emre değil red dönen emre yazılır', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f, model: 'karantina', lotAdedi: 6 }, 3, 0);
    const b = await uretilen({ firma: f, model: 'karantina', ist: a.ist, parti: a.parti }, 3, 0);
    await gonder(a, 3);
    await gonder(b, 3);
    const kapat = await ncrAc(b, 2);
    assert.deepEqual(await donusUyarilari(donus(a, 3)), []);
    assert.equal((await donusUyarilari(donus(b, 3))).length, 1);
    assert.deepEqual(await yerde(b, { tur: 'karantina' }), { karar_bekliyor: 10, red: 5 });
    await olur(kapat());
    assert.deepEqual([(await ozet(a)).ncrSerbest, (await ozet(b)).ncrSerbest], [0, 2]);
    await olur(karar(a, { serbest: 3 }));
    await olur(karar(b, { serbest: 1 }));
    assert.deepEqual([await adimi(a.op20), await adimi(b.op20)], [{ durum: 'tamam', saglam: 3, kabul: 3 }, { durum: 'tamam', saglam: 3, kabul: 3 }]);
    await denge();
  });

  for (const serbestAdet of [1, undefined]) {
    test(`4825 T25: önceki fason adımının red parçası, sonraki fason adımı karar beklerken serbest kalınca o adımın sağlamına girmez (${serbestAdet === undefined ? 'bütünü' : 'miktarla'})`, async () => {
      const [f, f2] = [await firma(), await firma()];
      const e = await uretilen({ rota: 'girdisiz', firma: f, ikinciFirma: f2, model: 'karantina' }, 5, 0);
      await gonder(e, 5);
      await donusUyarilari(donus(e, 5));
      const kapat = await ncrAc(e, 1);
      await olur(karar(e, { serbest: 4 }));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 4, kabul: 4 });
      await gonder(e, 4, {}, e.op30);
      await donusUyarilari(donus(e, 4, e.malzeme, e.op30));
      assert.deepEqual(await yerde(e, { tur: 'karantina' }, e.parti), { karar_bekliyor: 4, red: 1 });
      await olur(kapat(undefined, serbestAdet));
      assert.deepEqual([await yerde(e, { tur: 'karantina' }, e.parti), await yerde(e, { tur: 'kabul' }, e.parti), (await adimi(e.op30)).kabul], [{ karar_bekliyor: 4 }, { serbest: 1 }, 0]);
      await olur(karar(e, { serbest: 4 }, e.op30));
      assert.deepEqual([await adimi(e.op30), await yerde(e, { tur: 'kabul' }, e.parti)], [{ durum: 'tamam', saglam: 4, kabul: 4 }, { serbest: 5 }]);
      await denge();
    });
  }

  test('4825 T26: uygunsuzluk açma, kapama ve GKK kararı fason dönüşüyle aynı anda gelince hepsi yazılır', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      const f = await firma();
      const e = await uretilen({ firma: f, model: 'karantina', lotAdedi: 6 }, 6, 0);
      await gonder(e, 6);
      await donusUyarilari(donus(e, 2));
      const [kapat] = await Promise.all([ncrAc(e, 1), olur(donus(e, 2))]);
      await Promise.all([olur(kapat()), olur(donus(e, 1))]);
      await Promise.all([olur(karar(e, { serbest: 1 })), olur(donus(e, 1))]);
      const [k, r] = [await yerde(e, { tur: 'karantina' }, e.parti), await yerde(e, { tur: 'kabul' }, e.parti)];
      assert.deepEqual([(k.karar_bekliyor ?? 0) + (r.serbest ?? 0), k.red ?? 0, await yerde(e, { firma: f })], [15, 0, {}]);
    }
    await denge();
  });

  test('4825 T14: statü çeviren adımda red parça da işlenmiş statüye geçer; çıktı kartı olan adımda red girdi ürüne çevrilmez', async () => {
    const karantinadaki = async (malzemeler: number[]) => (await o().vt.sorgu<{ m: number; s: number | null; k: string; n: number }>(
      "SELECT b.malzeme_id AS m, b.statu_id AS s, b.kalite_durumu AS k, sum(b.miktar)::float8 AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.tur = 'karantina' AND b.malzeme_id = ANY($1::int[]) AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 3", [malzemeler]))
      .map((r) => [r.m, r.s, r.k, r.n]);
    const kur = async (red: number): Promise<Emir> => {
      const f = await firma();
      const e = await uretilen({ firma: f, model: 'karantina' }, 5, 0);
      await gonder(e, 5);
      await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'red', red);
      return e;
    };
    await donusUyarilari(donus(await kur(2), 5));
    assert.deepEqual(await karantinadaki([d.hm]), [[d.hm, statu.get(20), 'karar_bekliyor', 7.5], [d.hm, statu.get(20), 'red', 5]]);
    d.cevrim = 'cikti';
    [d.hm, d.ym] = [await kart('hammadde'), await kart('yarimamul')];
    const c = await kur(2);
    await donusUyarilari(donus(c, 5, d.ym));
    assert.deepEqual([await karantinadaki([d.hm, d.ym]), await donenler(c)], [[[d.hm, statu.get(10), 'red', 5], [d.ym, null, 'karar_bekliyor', 3]], [5, 0]]);
    await olur(karar(c, { serbest: 3 }));
    assert.deepEqual(await adimi(c.op20), { durum: 'tamam', saglam: 3, kabul: 3 });
    // Önce gelen lot red, sonraki sağlam: ürüne yalnız sağlam lot sarf edilir.
    [d.hm, d.ym] = [await kart('hammadde'), await kart('yarimamul')];
    const f = await firma();
    const iki = await uretilen({ firma: f, model: 'karantina', ikiLot: true }, 3, 0);
    await gonder(iki, 3);
    await cevir(iki, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 2, true);
    await donusUyarilari(donus(iki, 3, d.ym));
    assert.deepEqual((await karantinadaki([d.hm, d.ym])).map((r) => r.slice(2)), [['red', 5], ['karar_bekliyor', 1]]);
    [d.hm, d.ym] = [await kart('hammadde'), await kart('yarimamul')];
    const h = await kur(5);
    await donusUyarilari(donus(h, 5, d.ym));
    assert.deepEqual([(await karantinadaki([d.hm, d.ym])).map((r) => r.slice(2)), await adimi(h.op20)], [[['red', 12.5]], { durum: 'tamam', saglam: 0, kabul: 0 }]);
    await denge();
  });

  test('4825 T18: red parçalı dönüşün mal kabul belgesi düzeltilemez; stok ve dönen adet değişmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, model: 'karantina' }, 3, 0);
    await gonder(e, 3);
    await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 1);
    const c = await donus(e, 3);
    const d = await istek('yonetici', 'POST', `/stok/mal-kabuller/${String((c.govde as { belge?: { id: number } }).belge?.id)}/duzelt`, { satirlar: [] });
    assert.deepEqual([d.durum, await donenler(e), await yerde(e, { tur: 'karantina' })], [409, [3, 0], { karar_bekliyor: 5, red: 2.5 }], JSON.stringify(d.govde));
    await denge();
  });
  }
});
