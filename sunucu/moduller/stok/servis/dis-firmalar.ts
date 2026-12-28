import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import type { DisFirmalarCevabi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { haritaFirmalari } from '../../musteri-tedarikci/disari.ts';
import { fasonKalani, sonDonusGecikmesi } from '../../satin-alma/disari.ts';
import { emirlerinSevkleri, fabrikaKonumu, fasonGidisDurumlari } from '../../sevkiyat/disari.ts';
import { emirNolari, fasonIsEmirleri } from '../../uretim-emirleri/disari.ts';
import { disFirmaIsleri } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 4707: Türkiye haritasında dışarıda işi olan firmalar. Her kaynak tek toplu sorgudur, firma başına okuma yoktur.
// Yetki genişlemez: termin ve gecikme satin-alma.oku, koordinat musteri-tedarikci.oku yoksa null döner.
export async function disFirmalar(db: Db, k: Kullanici, bugun: string = tesisGunu(Date.now())): Promise<DisFirmalarCevabi> {
  const terminOkur = islemVarMi(k, 'satin-alma.oku');
  const konumOkur = islemVarMi(k, 'musteri-tedarikci.oku');
  // Firması seçilmemiş fasonun haritada yeri yoktur.
  const stok = (await sorgular.firmalardakiStok(db)).flatMap((x) => (x.firmaId === null ? [] : [{ ...x, firmaId: x.firmaId }]));
  const gidisler = await fasonGidisDurumlari(db);
  const adimlar = (await fasonIsEmirleri(db)).map((a) => ({
    ...a, termin: terminOkur ? a.termin : null,
    gecikme: terminOkur ? sonDonusGecikmesi(a.termin, a.sonDonus, fasonKalani(a.adet, a.gonderilen, a.donen, a.hurda), bugun) : null,
  }));
  const firmalar = await haritaFirmalari(db, [...stok.map((s) => s.firmaId), ...gidisler.flatMap((d) => (d.firmaId === null || d.gidecek <= 0 ? [] : [d.firmaId]))]);
  const emirler = [...new Set(stok.flatMap((s) => [...(s.uretimEmriId === null ? [] : [s.uretimEmriId]), ...s.netler.map((n) => n.uretimEmriId)]))];
  const sevkler = await emirlerinSevkleri(db, emirler);
  const isler = disFirmaIsleri({
    stok, adimlar, gidisler, tedarikci: (id) => firmalar.get(id)?.tur === 'tedarikci',
    sevkGunu: (emir, firma) => sevkler.get(emir)?.filter((s) => s.firmaId === firma && s.durum === 'yolda').at(-1)?.tarih ?? null,
  });
  const satirlar = [...isler.values()].flat();
  const malzemeler = await malzemeOzetleri(db, satirlar.flatMap((i) => (i.malzemeId === null ? [] : [i.malzemeId])));
  const nolar = await emirNolari(db, satirlar.flatMap((i) => (i.uretimEmriId === null ? [] : [i.uretimEmriId])));
  return {
    fabrika: await fabrikaKonumu(db),
    firmalar: [...firmalar.values()].flatMap((f) => {
      const l = isler.get(f.id);
      return l === undefined ? [] : [{
        firmaId: f.id, ad: f.ad, tur: f.tur, fason: f.fason, il: f.il, yurtDisi: f.yurtDisi,
        enlem: konumOkur ? f.enlem : null, boylam: konumOkur ? f.boylam : null,
        isler: l.map(({ malzemeId, ...i }) => {
          const kart = malzemeId === null ? undefined : malzemeler.get(malzemeId);
          return {
            ...i, malzeme: kart === undefined ? null : kart.ad ?? kart.kod, birim: i.yer === 'gidecek' ? 'adet' : kart?.birim ?? null,
            emirNo: i.uretimEmriId === null ? null : nolar.get(i.uretimEmriId) ?? null,
          };
        }),
      }];
    }),
  };
}
