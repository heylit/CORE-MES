// 5416: depodan araçla gönderim penceresinin okuması: araçların o günkü hâli, araçtaki işler ve engeller. Rota hesaplanmaz; onayın kendi denetimi komuttadır.
import type { Db } from '#cekirdek/db.ts';
import type { AracSecimiCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracKapaliIletisi } from './arac-bagi.ts';
import { GUN_TOPLU_ONAYLI, onayEngelleri, planDegistirilebilir, YOLDAKI_ARAC } from './kurallar.ts';
import { soforler } from './sefer.ts';
import { aracDondu, aractakiIsler, gunVerisi, type HaritaKaynagi } from './servis.ts';
import * as sorgu from './sorgular.ts';
import { islerinYukleri } from './tum-isler.ts';

export async function aracSecimi(db: Db, tarih: string, kaynak: HaritaKaynagi): Promise<AracSecimiCevabi> {
  const plan = await sorgu.planGetir(db, tarih), v = await gunVerisi(db, tarih, plan), kisiler = await soforler(db, tarih);
  const yukler = await islerinYukleri(db, v.araclar.flatMap((a) => aractakiIsler(v, a.id))), isler = new Map(v.isler.map((i) => [i.id, i])), noktalar = new Map(v.noktalar.map((n) => [n.id, n.ad]));
  const yuk = (isId: number): AracSecimiCevabi['araclar'][number]['yukler'][number] => {
    const i = isler.get(isId);
    return yukler.get(isId) ?? { isId, ad: i?.aciklama ?? null, firmaAd: noktalar.get(i?.birakisNoktasiId ?? i?.alisNoktasiId ?? 0) ?? null, adet: null, birim: null, hazir: true, onayiDurdurur: false, cikti: false };
  };
  const [gunEngeli = null] = plan !== null && !planDegistirilebilir(plan.onaylandi) ? [GUN_TOPLU_ONAYLI] : onayEngelleri([], v.fabrika !== null && await kaynak() !== null, v.fabrika !== null, 0, true);
  return {
    tarih, surum: plan?.surum ?? null, engel: gunEngeli, soforler: kisiler.soforler,
    araclar: v.araclar.filter((a) => a.aktif).map((a) => {
      const s = v.seferler.get(a.id), dondu = aracDondu(v, a.id), yolda = (s?.yolaCikis ?? null) !== null && !dondu, idari = v.idari.get(a.id)?.engel ?? null, isIdleri = dondu ? [] : [...new Set(aractakiIsler(v, a.id))];
      return {
        id: a.id, ad: a.ad, plaka: a.plaka, durum: dondu ? 'dondu' as const : yolda ? 'yolda' as const : (s?.onaylandi ?? null) !== null ? 'onayli' as const : isIdleri.length > 0 ? 'taslak' as const : 'bos' as const,
        engel: yolda ? YOLDAKI_ARAC : idari === null ? null : aracKapaliIletisi(a.ad, idari), yeniSefer: dondu, soforKisiId: s?.soforKisiId ?? null, cikisSaati: dondu ? null : s?.cikisSaati ?? null,
        sonSoforKisiId: kisiler.sonSoforler.find((x) => x.aracId === a.id)?.kisiId ?? null, yukler: isIdleri.map(yuk),
      };
    }),
  };
}
