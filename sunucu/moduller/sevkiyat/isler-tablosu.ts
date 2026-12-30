import type { Db } from '#cekirdek/db.ts';
import type { SevkiyatIsi, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { malzemeOzellikleri } from '../malzemeler/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { firmaAdlari } from '../musteri-tedarikci/disari.ts';
import { isYonu, sevkiyatIsiDurumu } from './kurallar.ts';
import { noktalariOku } from './servis.ts';
import * as sorgu from './sorgular.ts';
import { bosSatir, tumIsler } from './tum-isler.ts';

const dolu = <T>(x: readonly (T | null)[]): T[] => x.filter((y): y is T => y !== null);

// 5104: sevkiyatın tek tablosu. Tüm işler satırlarına Sevk planında kalemsiz açılmış işler eklenir; araç, yük, saat, ölçü ve yer işten okunur.
export async function sevkiyatIsleri(db: Db, aralik: { baslangic: string; bitis: string }): Promise<SevkiyatIsi[]> {
  const kalemli = await tumIsler(db, aralik, true);
  const kalemsiz = await sorgu.kalemsizIsler(db, aralik, true);
  const firmalar = await firmaAdlari(db, dolu(kalemsiz.map((i) => i.firmaId)));
  const satirlar = [...kalemli, ...kalemsiz.map((i) => bosSatir({
    anahtar: `is:${String(i.id)}`, kaynak: 'elle', yon: isYonu(i.tur), asama: i.durum, tasima: 'biz', aciklama: i.aciklama, istenenTarih: i.istenenTarih,
    firmaId: i.firmaId, firmaAd: (i.firmaId === null ? undefined : firmalar.get(i.firmaId)) ?? i.noktaAd,
    is: { id: i.id, tarih: i.tarih, durum: i.durum, tetiklendi: null },
  }))];
  return isAyrintilariyla(db, satirlar);
}

// Satırların işteki aracı, yükü, saati ve yeri; sevk formu (5681) da aynı okumadan yazar.
export async function isAyrintilariyla(db: Db, satirlar: readonly TumIsSatiri[]): Promise<SevkiyatIsi[]> {
  const isler = new Map((await sorgu.islerinAyrintilari(db, dolu(satirlar.map((x) => x.is?.id ?? null)))).map((x) => [x.id, x]));
  const soforler = await kisiAdlari(db, dolu([...isler.values()].map((i) => i.soforKisiId)));
  const ozellikler = await malzemeOzellikleri(db, dolu(satirlar.map((x) => x.malzemeNo)));
  const noktalar = new Map((await noktalariOku(db)).map((n) => [n.id, n]));
  return satirlar.map((x): SevkiyatIsi => {
    const i = x.is === null ? undefined : isler.get(x.is.id);
    const nokta = noktalar.get(i?.noktaId ?? x.noktaId ?? 0);
    return {
      ...x,
      ...sevkiyatIsiDurumu({
        asama: x.asama, yon: x.yon, tasima: x.tasima, kalemli: x.kalemId !== null,
        aracYolda: i?.yolaCikis != null,
        is: x.is === null ? null : { durum: x.is.durum, yapilamadiSayisi: i?.yapilamadiSayisi ?? 0 },
      }),
      olcu: x.malzemeNo === null ? null : ozellikler.get(x.malzemeNo)?.olcu ?? null, belgeNo: i?.belgeNo ?? null,
      yer: nokta === undefined ? null : { noktaId: nokta.id, ad: nokta.ad, adres: nokta.adres },
      kilogram: i?.kilogram ?? null, palet: i?.palet ?? null, paletOrtak: i?.paletOrtak ?? false,
      saat: i === undefined || (i.enErken === null && i.enGec === null) ? null : { enErken: i.enErken, enGec: i.enGec },
      // Havuza dönen işin eski onaylı plandaki durağı geçmiştir; iş şu an hiçbir araçta değildir.
      arac: i === undefined || i.aracId === null || x.is!.durum === 'havuzda' ? null
        : { id: i.aracId, ad: i.aracAd!, plaka: i.plaka, sira: i.sira!, onayli: i.onayli!, sofor: i.soforKisiId === null ? null : soforler.get(i.soforKisiId) ?? null, yolaCikis: i.yolaCikis, seferNo: i.seferNo! },
      yapilamadi: i === undefined || i.yapilamadiSayisi === 0 ? null : { sayi: i.yapilamadiSayisi, not: i.sonNot, aracAd: i.sonAracAd },
    };
  });
}
