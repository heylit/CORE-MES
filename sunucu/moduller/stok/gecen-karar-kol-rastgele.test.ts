import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { adimGecisi } from '../uretim-emirleri/disari.ts';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5386 K24: iş ile kolu OP 20 ve 30'da yan yana sayar (kendi elindekinden fazlasını da), azaltır, hurdaya ayırır, kararlarını alır; kol işe katılır, iş OP 40'ı sayar.
// Sıra rastgeledir, tohumu sabittir. Adetler [serbest, bekleyen, red].
type Hal = readonly [number, number, number];
type Sayan = readonly [kim: 'e' | 'k', op: 20 | 30 | 40];
const OPLER = [20, 30, 40] as const;
const toplam = (l: readonly (readonly number[])[]): number => l.flat().reduce((t, n) => t + n, 0);
function zarci(tohum: number): (n: number) => number {
  let x = tohum * 7919;
  return (n) => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
}

describe('5386 rastgele sıra, işten ayrılıp dönen kol (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { adimaBasla, adimaSay, adimiBitir, denge, hurdaSay, isEmriNo, katildigi, kolu, kararVer, o, op10Bitmis, sayimi, tx, urunu, yanYana, yer, yerdeki } = kolKarariOrtami('stok_kol_rastgele');
  // Adımın parçası. Teslim alınmadan fazla sayılanın eksisi serbestte durur; karşılığı orada bekleyen parçadır, iki kez sayılmaz.
  const halleri = async (e: Emir): Promise<Hal[]> => {
    const l = [await yerdeki([yer.freze.konum], 20), await yerdeki([yer.freze.konum], 30), await urunu(e)];
    return l.map(([s, b, r]) => { const m = Math.max(0, Math.min(-s!, b!)); return [s! + m, b! - m, r!]; });
  };
  // Sayım hesabı; hiçbir karar beklenmemişse null.
  const hesabi = async (e: Emir): Promise<Hal[] | null> => tx(async (db) => {
    const g = await adimGecisi(db, e.id, { verilmisler: true });
    if (g === null) return null;
    const l: Hal[] = [];
    for (const op of OPLER) {
      const id = await isEmriNo(e.id, op), say = (hal: string): number => g.yerler().reduce((t, y) => (y.adim === id && y.hal === hal ? t + y.adet : t), 0);
      l.push([say('serbest'), say('bekleyen'), say('red')]);
    }
    return l;
  });
  const hurdasi = async (...idler: number[]): Promise<{ hepsi: number; kusurlu: number }> => (await o().vt.tek<{ hepsi: number; kusurlu: number }>(
    `SELECT COALESCE(sum(miktar), 0)::float AS hepsi, COALESCE(sum(miktar) FILTER (WHERE kaynak_kalite_durumu <> 'serbest'), 0)::float AS kusurlu
      FROM stok_hareketi h WHERE tur = 'cikis' AND aciklama LIKE 'Hurda%' AND uretim_emri_id = ANY($1)
       AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [idler]))!;

  // tekRet: dört kararın en çok biri ret; değilse her karar yazı tura.
  const yurut = async (tohum: number, tekRet: boolean, herOlayda: boolean): Promise<void> => {
    const zar = zarci(tohum), e = await op10Bitmis({ adimlar: 4 }), k = await kolu(e, 4 + zar(9), 40), emri = { e, k };
    await yanYana(e, 20, 30);
    await yanYana(k, 20, 30);
    // İlk parça kararı isteyen adımlar.
    const isteyen = new Set(['e20', 'k20', 'e30', 'k30', 'e40'].filter((x) => (x === 'k20' ? zar(4) > 0 : zar(2) === 0)));
    const retSirasi = tekRet ? zar(4) : -1, retler: number[] = [], yapilan: string[] = [];
    let katildi = false, kararSirasi = 0, sayimdaRed = 0, uyariliRed = 0, oncekiRed = 0;
    const saydigi = async ([kim, op]: Sayan): Promise<number> => toplam([await sayimi(emri[kim], op)]);
    const duran = async (op: number): Promise<number> => toplam([op === 40 ? await urunu(e) : await yerdeki([yer.freze.konum], op)]);
    const kararsizlar = async (): Promise<Sayan[]> => {
      const l: Sayan[] = [];
      for (const s of [['e', 20], ['k', 20], ['e', 30], ['k', 30], ['e', 40]] as const) if ((await sayimi(emri[s[0]], s[1]))[1]! > 0) l.push(s);
      return l;
    };
    const olc = async (): Promise<void> => {
      const stok = await halleri(e), red = stok.reduce((t, h) => t + h[2], 0);
      if (/^[ek]\d\d\??\+/u.test(yapilan.at(-1)!)) sayimdaRed += Math.max(0, red - oncekiRed);
      oncekiRed = red;
      if (herOlayda) assert.deepEqual(stok, await hesabi(e) ?? stok, 'sayım hesabı');
      await denge();
    };
    // Kuralın durdurduğu sayım sırada kalmaz.
    const dene = async (ad: string, isle: () => Promise<unknown>): Promise<boolean> => {
      try { await isle(); } catch (h) { if (h instanceof UygulamaHatasi) return false; throw h; }
      yapilan.push(ad);
      await olc();
      return true;
    };
    const karar = async (): Promise<boolean> => {
      const l = await kararsizlar();
      if (l.length === 0) return false;
      const [kim, op] = l[zar(l.length)]!, ne = (tekRet ? kararSirasi === retSirasi : zar(2) === 0) ? 'ret' : 'onay', adet = (await sayimi(emri[kim], op))[1]!;
      const uyari = await kararVer(emri[kim], op, ne);
      kararSirasi += 1;
      if (ne === 'ret') retler.push(adet);
      uyariliRed += [...uyari.matchAll(/(\d+) adet (?:ürün|parça) daha kırmızıya alındı/gu)].reduce((t, x) => t + Number(x[1]), 0);
      assert.ok(!uyari.includes('bulunamadı'), uyari);
      yapilan.push(`${kim}${String(op)}${ne}`);
      await olc();
      return true;
    };
    const olay = async (tur: number): Promise<boolean> => {
      const l: readonly Sayan[] = katildi ? [['e', 40], ['e', 40], ['e', 40]] : [['e', 20], ['k', 20], ['e', 30], ['k', 30]];
      const [kim, op] = l[zar(l.length)]!, x = emri[kim], ad = `${kim}${String(op)}`;
      if (tur > 8) return karar();
      if (tur === 6 || tur === 7) {
        const [saglam, bekleyen] = await sayimi(x, op), kendi = bekleyen! > 0 && zar(2) === 0, enCok = Math.min(kendi ? bekleyen! : saglam!, await duran(op));
        if (enCok <= 0) return false;
        const n = 1 + zar(Math.min(3, enCok));
        return dene(`${ad}${kendi ? '?' : ''}-${String(n)}`, () => adimaSay(x, op, -n, kendi));
      }
      // Önceki adımı hiç saymamış olan sonrakini saymaz.
      if (op === 30 && await saydigi([kim, 20]) === 0) return false;
      const enCok = await duran(op - 10);
      if (enCok < 1) return false;
      if (tur === 8) return dene(`${ad}!1`, () => hurdaSay(x, op, 1));
      const n = 1 + zar(Math.min(op === 40 ? 9 : 7, enCok)), bekle = isteyen.has(ad) && zar(4) > 0;
      return dene(`${ad}${bekle ? '?' : ''}+${String(n)}`, () => adimaSay(x, op, n, bekle));
    };
    const olaylar = async (kac: number): Promise<void> => { for (let kalan = kac, deneme = 0; kalan > 0 && deneme < 60; deneme += 1) if (await olay(zar(11))) kalan -= 1; };
    // Hiç sayılmamış adım bitmez.
    const eksikleriSay = async (kim: 'e' | 'k'): Promise<void> => { for (const op of [20, 30] as const) if (await saydigi([kim, op]) === 0 && await duran(op - 10) > 0) await dene(`${kim}${String(op)}+1`, () => adimaSay(emri[kim], op, 1)); };
    try {
      await olaylar(9);
      await eksikleriSay('k');
      if (await dene('kbit', () => adimiBitir(k, 20, 30)) && await katildigi(k) !== null) {
        katildi = true;
        await eksikleriSay('e');
        if (await dene('ebit', async () => { await adimiBitir(e, 20, 30); await adimaBasla(e, 40); })) await olaylar(6);
      }
      while (await karar());
      const son = await halleri(e), red = son.reduce((t, h) => t + h[2], 0), hurda = await hurdasi(e.id, k.id);
      assert.equal(son.reduce((t, h) => t + h[1], 0), 0, 'bekleyen kalmaz');
      assert.equal(toplam([await yerdeki([yer.freze.konum], 10), ...son]) + hurda.hepsi, 20, 'parça ne artar ne eksilir');
      // Kararların parçası aynı olabilir: kırmızı, en büyük retten az olamaz.
      assert.ok(red >= Math.max(0, ...retler) - hurda.kusurlu, `reddedilen serbest kaldı: ${JSON.stringify(son)}`);
      if (herOlayda) assert.ok(red <= toplam([retler]) + sayimdaRed + uyariliRed, `fazladan kırmızı: ${JSON.stringify(son)}`);
    } catch (hata) {
      throw new Error(`tohum ${String(tohum)}: ${yapilan.join(' ')}`, { cause: hata });
    }
  };
  for (const [ad, tekRet, tohumlar] of [['en çok bir ret', true, [1, 3, 4, 8, 11, 17, 21]], ['her karar yazı tura', false, [1, 3, 6, 9, 15, 20]]] as const) {
    test(`stok her olayda sayım hesabını tutar, sonda bekleyen kalmaz: ${ad}`, async () => {
      for (const tohum of tohumlar) await yurut(tohum, tekRet, true);
    });
  }
  // Sayan başkasının parçasını da kullanınca stok, hesabın sıradaki parçasını değil elindeki satırı alır; kararlar gelince ikisi yine buluşur.
  test('stok sırayı hesaptan ayırsa da sonda reddedilen serbest, onaylanan bekler kalmaz', async () => {
    for (const [tohum, tekRet] of [[12, true], [13, true], [19, true], [13, false], [16, false], [24, false]] as const) await yurut(tohum, tekRet, false);
  });
});
