import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { emirBaslat, emirBitir, emirSayim } from '../uretim-emirleri/disari.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5458: kalite kararı bekleyen parçanın adımı karardan önce işlenmez (karar-bekleyen-*.test.ts ortak kurulumu). Üç adımlı iş, 9 adet, adet başına
// 5 kg; hatalı parça OP 20'dedir. Kurulumdan önce başlamış iş `eskiden` ile kurulur: karar satırı başlatma süresince kararlı görünür.
export interface Adim { id: number; op: number; sira: number; ad: string; durum: string }
export function kararBekleyenOrtami(ad: string) {
  const t = hataliElleOrtami(ad);
  t.kanalSec('terminal');
  const { o, kim, tx, yolla } = t;
  const adimlar = (e: number): Promise<Adim[]> => o().sahip.sorgu<Adim>('SELECT id, op_no AS op, sira, ad, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e]);
  const adim = async (e: number, bul: (a: Adim) => boolean): Promise<Adim> => {
    const a = (await adimlar(e)).find(bul);
    assert.ok(a !== undefined, JSON.stringify(await adimlar(e)));
    return a;
  };
  const rework = (h: Ayrilan) => adim(h.kol, (a) => a.ad.startsWith('Rework'));
  const tekrar = async (h: Ayrilan) => { const r = await rework(h); return adim(h.kol, (a) => a.sira === r.sira + 1); };
  const kismi = async (saglam = 7, hatali = 2) => {
    const k = await t.kur();
    await t.say(k.id, 9);
    const h = (await t.hataliylaBitir(k.id, saglam, hatali))[0]!;
    assert.equal(h.kolAcildi, true);
    await t.makineVer(h.kol);
    return { k, h, tekrar: await tekrar(h) };
  };
  const hepsi = async () => {
    const k = await t.kur();
    await t.say(k.id, 9);
    const h = await t.hataliylaKolsuz(k.id, 9);
    assert.equal(h.kolAcildi, false);
    await t.makineVer(k.id);
    return { k, h, tekrar: await tekrar(h), sonraki: await adim(k.id, (a) => a.op === 30) };
  };
  // Adım kendi makinesine geçer: aynı makinede açık öteki iş başlatmayı durdurmasın.
  const makineliBaslat = async (e: number, id: number) => {
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = NULL WHERE id = $1 AND durum = 'bekliyor'", [id]);
    await t.makineVer(e);
    return baslat(e, id);
  };
  const baslat = (e: number, id: number) => yolla((db) => emirBaslat(db, kim('operator'), e, undefined, undefined, id));
  const hurdaNedeni = async (): Promise<number> => (await o().sahip.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'EP-H'"))!.id;
  const sayAdim = (e: number, id: number, adet: number, tur: 'saglam' | 'hurda' = 'saglam') => yolla(async (db) => emirSayim(db, kim(adet < 0 ? 'yonetici' : 'operator'), e, {
    tur, adet, ...(tur === 'hurda' ? { hurdaNedeniId: await hurdaNedeni() } : {}),
  }, { isEmriId: id, ilkParca: 'gerekmez' }));
  // İlk parça onayı bekleyen sayım.
  const sayBekler = (db: Db, e: number, id: number, adet: number) => emirSayim(db, kim('operator'), e, { tur: 'saglam', adet }, { isEmriId: id, kararBekliyor: true });
  const bitirAdim = (e: number, id: number) => yolla((db) => emirBitir(db, kim('operator'), e, undefined, undefined, id));
  // Karar kilidi kurulmadan önce olmuş iş: kayıt o sırada iptal görünür, bitince eski hâline döner.
  const eskiden = async <T>(h: Ayrilan, is: () => Promise<T>): Promise<T> => {
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi DISABLE TRIGGER USER');
    try {
      await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = kisi_id WHERE id = $1', [h.kayit]);
      return await is();
    } finally {
      await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = NULL, iptal_kisi_id = NULL WHERE id = $1', [h.kayit]);
      await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi ENABLE TRIGGER USER');
    }
  };
  // Terminalin ekranı işi HTTP'den başlatır; paket yayınlı olmalıdır.
  const terminaldenBaslat = async (isEmriId: number, an = Date.now()) => {
    const ist = (await o().sahip.tek<{ kod: string }>('SELECT s.kod FROM istasyon s JOIN uretim_emirleri_is_emri i ON i.istasyon_id = s.id WHERE i.id = $1', [isEmriId]))!.kod;
    const paket = `tmi-ie-${String(isEmriId)}`;
    if ((await o().sahip.sorgu('SELECT 1 FROM arkon_belge WHERE depo = $1 AND kimlik = $2', ['pkgs', paket])).length === 0) {
      await o().sahip.sorgu("INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ('pkgs', $1, $2::jsonb, 1, $3)",
        [paket, JSON.stringify({ id: paket, status: 'published', version: 1, publishedAt: 1764500000000 }), kim('operator').id]);
    }
    return t.istek<{ mesaj?: string }>('operator', 'POST', '/arkon/kayitlar/events/ekle', { satirlar: [{ cid: randomUUID(), at: an, pkgId: paket, state: 'running', machine: ist }], kaynak: 'orn' });
  };
  // Reddedilen komut hiçbir satır yazmamalı: işin olay, kullanım, katılım, sayım, hareket ve bölünen iş sayıları.
  const izler = async (k: { ham: number }): Promise<string> => JSON.stringify([
    await o().sahip.tek(`SELECT (SELECT count(*) FROM uretim_olayi)::int AS olay, (SELECT count(*) FROM uretim_emirleri_makine_kullanimi)::int AS kullanim, (SELECT count(*) FROM uretim_emirleri_katilim)::int AS katilim,
      (SELECT count(*) FROM uretim_sayimi)::int AS sayim, (SELECT count(*) FROM uretim_emirleri_hatali_kaydi WHERE karar IS NULL AND iptal_zamani IS NULL)::int AS karar,
      (SELECT count(*) FROM uretim_emri)::int AS emir, (SELECT count(*) FROM uretim_emirleri_fason_hareketi)::int AS fason, (SELECT count(*) FROM stok_hareketi)::int AS stok`), await t.stok(k.ham)]);
  const reddeder = async (k: { ham: number }, is: () => Promise<unknown>, metin: RegExp): Promise<void> => {
    const once = await izler(k);
    let hata: unknown = null;
    try {
      const c = await is() as { durum?: unknown; govde?: { mesaj?: string } } | undefined;
      if (typeof c?.durum === 'number' && c.durum >= 400) hata = new Error(JSON.stringify(c.govde));
    } catch (h) { hata = h; }
    assert.ok(hata !== null, `reddedilmedi: ${String(metin)}`);
    assert.match((hata as Error).message, metin);
    assert.equal(await izler(k), once);
  };
  const urun = async (k: { id: number }): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri u ON u.malzeme_no = b.malzeme_id WHERE u.id = $1', [k.id]))!.m;
  const fire = async (k: { ham: number }): Promise<number> => (await o().sahip.tek<{ m: number }>(
    "SELECT COALESCE(sum(CASE WHEN tur = 'cikis' THEN miktar ELSE 0 END), 0)::float8 AS m FROM stok_hareketi WHERE malzeme_id = $1 AND cikis_nedeni = 'fire'", [k.ham]))!.m;
  const durum = async (e: number): Promise<string> => (await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [e]))!.d;
  // Açık adımlar sırayla başlar (başlamamışsa), gelen kadar sayılır ve biter.
  const sonunaKadar = async (e: number, adet: number): Promise<void> => {
    for (let i = 0; i < 9; i += 1) {
      const a = (await adimlar(e)).find((x) => x.durum !== 'tamam');
      if (a === undefined || (await durum(e)) === 'iptal') return;
      if (a.durum === 'bekliyor') { await makineliBaslat(e, a.id); if (adet > 0) await sayAdim(e, a.id, adet); }
      await bitirAdim(e, a.id);
    }
  };
  const bitti = async (k: { id: number; ham: number }, saglam: number): Promise<void> => {
    t.uyarilar.splice(0);
    await t.denkMi({ id: k.id, ham: k.ham, ikinci: 0, konum: 0, statuler: [] });
    assert.equal(await urun(k), saglam);
    assert.equal(await fire(k), (9 - saglam) * 5);
    assert.equal(await durum(k.id), 'bitti');
  };
  return { ...t, tx, adimlar, adim, rework, tekrar, kismi, hepsi, baslat, makineliBaslat, terminaldenBaslat, sayAdim, sayBekler, bitirAdim, eskiden, izler, reddeder, urun, fire, durum, sonunaKadar, bitti };
}
