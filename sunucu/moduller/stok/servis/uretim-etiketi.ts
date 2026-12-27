import { dogrulama } from '#cekirdek/hata.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { UretimEtiketiCevabi, UretimEtiketiGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { kapsamDisiysaReddet } from '#cekirdek/kapsam.ts';
import { istasyonGetir } from '../../istasyonlar/disari.ts';
import { emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, etiketsizKalan, uretimEtiketiAdedi, URETIM_ETIKETI_KALANI } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { satirinAcikEtiketleri } from './etiket-payi.ts';
import { lotEtiketleKarsilandi } from './malzeme-karti.ts';
import { belgeNo, korumali } from './ortak.ts';
import { kapsamOku, sepetSatiriniBul } from './teslim.ts';

// 4570: sonraki adımı aynı istasyonda ya da fason olan üretim satırının etiketi teslim yazmadan basılır. Satır ve sonraki sonucu sunucuda
// yeniden okunur (istemcinin yazdığı adım ya da hedef kullanılmaz, Risk plan 2); etikette basılan her değer bu kayıttan kurulur.
// Aynı kaynak kimliği ikinci etiket açmaz. Sepet miktarı ve stok değişmez.
export const URETIM_ETIKETI_SATIR_YOK = 'Bu satır istasyonun sepetinde yok; sepeti yenileyin.';
export const URETIM_ETIKETI_TURU_DISI = 'Teslimsiz etiket yalnız sonraki adımı aynı istasyonda ya da fason olan üretim satırına basılır; öteki satır "Etiket bas ve teslim et" ile gider.';
export const URETIM_ETIKETI_YENIDEN_YOK = 'Bu satırın basılmış etiketi yok.';

// 4620 D8 (Risk D8 koşul 1): lotlu emirde etiket basılır, stok ve sayım yazmaz (yalnız etiket kaydı). 5346: etiketler lotun kullanılabilir
// adedini karşılamıyorsa kart da basılır; karşılıyorsa lotun kâğıdı bu etiketlerdir.
export const URETIM_ETIKETI_LOTLU = 'Lotun kalan parçası için malzeme kartı da basılır.';
export async function uretimEtiketiBas(db: Db, k: Kullanici, g: UretimEtiketiGovdesi): Promise<UretimEtiketiCevabi> {
  const c = await etiketBas(db, k, g);
  if (!(await sorgular.emirLotAkisinda(db, Number(g.uretimEmriId)))) return c;
  return (await lotEtiketleKarsilandi(db, g.partiId === null ? null : Number(g.partiId))) ? c : { ...c, uyari: URETIM_ETIKETI_LOTLU };
}
async function etiketBas(db: Db, k: Kullanici, g: UretimEtiketiGovdesi): Promise<UretimEtiketiCevabi> {
  // Şema kimliği 100 karakterle sınırlar; önek eklenince kesme gerekmez (kesilen iki kimlik aynı kayda düşerdi).
  const kaynakKimligi = `kisi:${k.id}:${g.kaynakKimligi}`;
  const ist = await istasyonGetir(db, Number(g.istasyonId));
  if (!ist) throw dogrulama('İstasyon bulunamadı.', 'istasyonId');
  kapsamDisiysaReddet(await kapsamOku(db, k.id), ist.isMerkeziId);
  const a = { malzemeId: Number(g.malzemeId), partiId: g.partiId === null ? null : Number(g.partiId), statuId: g.statuId === null ? null : Number(g.statuId), uretimEmriId: Number(g.uretimEmriId) };
  return korumali(async () => {
    const onceki = await sorgular.uretimEtiketiKaynaktan(db, kaynakKimligi);
    const bulunan = await sepetSatiriniBul(db, ist, a);
    if (bulunan === null) {
      if (onceki) return cevap(onceki, '0', '0');
      throw dogrulama(URETIM_ETIKETI_SATIR_YOK, 'malzemeId');
    }
    const anahtar = { konumId: bulunan.konumId, ...a };
    const kollar = await emrinBirlesmisKollari(db, a.uretimEmriId);
    await sorgular.uretimEtiketiSatiriniKilitle(db, anahtar);
    // Kilidi bekleyen eşzamanlı aynı istek, ilkinin yazdığı kaydı burada bulur (UNIQUE ihlaline düşmez).
    const kilittenSonra = onceki ?? await sorgular.uretimEtiketiKaynaktan(db, kaynakKimligi);
    const acik = async (): Promise<string> => bindenMetin((await satirinAcikEtiketleri(db, anahtar, kollar)).reduce((t, e) => t + binde(e.acik), 0n));
    if (kilittenSonra) { const p = await acik(); return cevap(kilittenSonra, p, bindenMetin(etiketsizKalan(bulunan.satir.miktar, p))); }
    if (g.yeniden === true) {
      const son = await sorgular.sonUretimEtiketi(db, anahtar, kollar);
      if (!son) throw dogrulama(URETIM_ETIKETI_YENIDEN_YOK, 'yeniden');
      const p = await acik();
      return cevap(son, p, bindenMetin(etiketsizKalan(bulunan.satir.miktar, p)));
    }
    const s = bulunan.sonraki;
    if (bulunan.satir.koken !== 'uretim' || !('adim' in s)) throw dogrulama(URETIM_ETIKETI_TURU_DISI, 'malzemeId');
    const acikPay = await acik();
    const adet = uretimEtiketiAdedi(bulunan.satir.miktar, acikPay, g.miktar);
    if ('hata' in adet) throw dogrulama(adet.hata, 'miktar', { etiketsiz: bindenMetin(etiketsizKalan(bulunan.satir.miktar, acikPay)) });
    const miktar = bindenMetin(adet.miktar);
    const id = await sorgular.uretimEtiketiYaz(db, {
      ...anahtar, no: await belgeNo(db, 'stok.uretim-etiketi-no', 'stok_uretim_etiketi'), kaynakKimligi, cikisOpNo: s.cikisOpNo, hedefOpNo: s.adim.opNo,
      hedefAd: s.adim.ad === null || s.adim.ad.trim() === '' ? null : s.adim.ad.trim().slice(0, 120), fason: s.yok === 'fason', miktar, kisiId: k.id,
    });
    const yeni = (await sorgular.uretimEtiketleriBul(db, [id]))[0]!;
    const p = bindenMetin(binde(acikPay) + adet.miktar);
    return cevap(yeni, p, bindenMetin(etiketsizKalan(bulunan.satir.miktar, p)));
  });
}
const cevap = (e: sorgular.UretimEtiketiHam, etiketlenen: string, etiketsiz: string): UretimEtiketiCevabi =>
  ({ etiket: { id: e.id, no: e.no, miktar: e.miktar }, etiketlenen, etiketsiz });
export { URETIM_ETIKETI_KALANI };
