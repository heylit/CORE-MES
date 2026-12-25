import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { Hesap } from '../../hesaplar.ts';
import type { Cevap, RolIstemcisi, SenaryoBaglami } from '../senaryo.ts';

export interface Ikinci { uc: string; istenen?: unknown; ilk: Cevap; ikinci: Cevap }

// Aynı kimlikli ikinci isteğin doğru cevabı saklı ilk cevaptır ya da "bu zaten yapıldı" demektir. Terminal ve belge uçları bunu 200 içinde
// söyler: eklenen 0 ya da sonuc "cakisma". Yeni kayıt açan ikinci 200, cevabın farklı olmasından görülür.
export function tekKayit({ istenen, ilk, ikinci }: Ikinci): boolean {
  if (ikinci.durum >= 400) return ikinci.durum < 500;
  // Vardiya matrisi bütün tesisi döner; araya giren başka iş merkezi cevabı değiştirir. Ölçülen, istenen hücrenin bir kez bulunmasıdır.
  const hucreler = (ikinci.govde as { matris?: unknown } | null)?.matris;
  if (Array.isArray(hucreler)) {
    const h = istenen as { isMerkeziId?: unknown; gun?: unknown; vardiyaId?: unknown } | undefined;
    if (h?.gun !== undefined) return ikinci.durum === ilk.durum && hucreler.filter((x: typeof h) => x.isMerkeziId === h.isMerkeziId && x.gun === h.gun && x.vardiyaId === h.vardiyaId).length === 1;
  }
  const g = ikinci.govde as { eklenen?: unknown; sonuc?: unknown } | null;
  return ikinci.durum === ilk.durum && (isDeepStrictEqual(g, ilk.govde) || g?.eklenen === 0 || g?.sonuc === 'cakisma');
}

// Akışın hükmü: hiçbir ikinci istek yeni kayıt açmamış olmalı. Hiç çift istek gitmemişse ölçülen bir şey yoktur, geçti sayılmaz.
export function ciftHukmu(ikinciler: readonly Ikinci[]): { gecti: boolean; acan: string[]; gelen: string } {
  const acan = [...new Set(ikinciler.filter((x) => !tekKayit(x)).map((x) => `${x.uc}: ${String(x.ikinci.durum)} ${JSON.stringify(x.ikinci.govde).slice(0, 200)}`))];
  return { gecti: acan.length === 0 && ikinciler.length > 0, acan,
    gelen: `${String(acan.length)} uç (${String(new Set(ikinciler.map((x) => x.uc)).size)} yazma ucu, ${String(ikinciler.length)} çift istek)` };
}

// Ağın yazmayı iki kez ilettiği hâl: akış bildiği gibi yürür, her yazma aynı istek kimliğiyle ikinci kez gider; akış ilk cevapla sürer.
export function ciftGonderen(b: SenaryoBaglami): { baglam: SenaryoBaglami; ikinciler: Ikinci[] } {
  const ikinciler: Ikinci[] = [];
  const rol = (h: Hesap): RolIstemcisi => ({
    async istek(yontem, yol, govde) {
      const istemci = b.rol(h);
      if (yontem === 'GET') return istemci.istek(yontem, yol, govde);
      const kimlik = randomUUID();
      const ilk = await istemci.istek(yontem, yol, govde, { kimlik });
      const ikinci = await istemci.istek(yontem, yol, govde, { kimlik });
      // Reddedilen isteğin tekrarı da reddir; ölçülecek kayıt yoktur.
      if (ilk.durum < 400) ikinciler.push({ uc: `${yontem} ${yol.replace(/\/\d+/g, '/:id').replace(/(kartlari|pkgs)\/[^/]+/, '$1/:kimlik')}`, istenen: govde, ilk, ikinci });
      return ilk;
    },
  });
  const baglam: SenaryoBaglami = {
    ...b, rol,
    async bekle(hesap, ad, yontem, yol, beklenen, govde) {
      let gelen: unknown = null;
      const gecti = await b.adim(hesap, ad, async () => {
        const c = await rol(hesap).istek(yontem, yol, govde);
        gelen = c.govde;
        const ortak = { yontem, yol, beklenen: String(beklenen), gelen: String(c.durum) };
        return c.durum === beklenen ? ortak : { ...ortak, sonuc: 'dustu' as const, ileti: JSON.stringify(c.govde).slice(0, 400) };
      });
      return gecti ? gelen : null;
    },
  };
  return { baglam, ikinciler };
}
