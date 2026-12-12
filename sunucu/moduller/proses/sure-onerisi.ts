import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { AZAMI_BENZER_PARCA } from '#paylasilan/sozlesme/proses-benzer.ts';
import type { SureOnerileriCevabi } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import { benzerMalzemeler, malzemeSureOzeti } from '../geometri/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { yururluktekiRotadanOnRota } from '../rota/disari.ts';
import { sureOnerileriEsle, type SureAdayi } from './kurallar.ts';

// benzer.ts ile aynı aday havuzu: şekle göre ilk bu kadar aday okunur, rotalı ilk AZAMI_BENZER_PARCA'sı kullanılır (4405 ile aynı adaylar).
const ADAY_HAVUZU = 50;

// Süre önerisi (4407, CAPP K3; 1195 c değişti): benzer parçaların yürürlükteki rotasındaki ÖLÇÜLMÜŞ işlem ve hazırlık ortancaları ön rotanın
// iç operasyonlarına tip ve sırayla eşlenir. Talaştan tahmin yalnız parça toplamının kontrol satırıdır. Uç proses.oku ister; ölçüm ve
// kaynak parçanın rotası recete-rota.oku ister (4405 Risk k3 ile aynı): yoksa öneri boş, neden "yetki-yok", kaynak verilmez.
// Tahmin geometri.oku ister; yoksa null.
export async function sureOnerileri(db: Db, kullanici: Kullanici, malzemeNo: number, tipler: readonly number[]): Promise<SureOnerileriCevabi> {
  if (!(await malzemeOzetleri(db, [malzemeNo])).has(malzemeNo)) throw bulunamadi('Malzeme kartı bulunamadı.');
  const tahmin = islemVarMi(kullanici, 'geometri.oku') ? await malzemeSureOzeti(db, malzemeNo) : null;
  const bos = (neden: 'operasyon-yok' | 'yetki-yok') => tipler.map((t, sira) => ({ sira, operasyonTipiId: t, ayar: null, birim: null, neden }));
  const g = await benzerMalzemeler(db, malzemeNo, ADAY_HAVUZU);
  if (g.durum !== 'tamam') return { benzer: g.durum, adaySayisi: 0, tahmin, satirlar: bos('operasyon-yok') };
  const rotalar = await yururluktekiRotadanOnRota(db, g.adaylar.map((a) => a.malzemeNo));
  const secilen = g.adaylar.filter((a) => rotalar.has(a.malzemeNo)).slice(0, AZAMI_BENZER_PARCA);
  if (!islemVarMi(kullanici, 'recete-rota.oku')) return { benzer: 'tamam', adaySayisi: secilen.length, tahmin, satirlar: bos('yetki-yok') };
  const kartlar = await malzemeOzetleri(db, secilen.map((a) => a.malzemeNo));
  const adaylar = secilen.flatMap((a): SureAdayi[] => {
    const k = kartlar.get(a.malzemeNo);
    const r = rotalar.get(a.malzemeNo)!;
    if (!k) return [];
    return [{
      malzeme: { id: k.id, kod: k.kod, ad: k.ad }, benzerlik: a.benzerlik,
      adimlar: r.adimlar.map((x) => ({
        opNo: x.opNo, operasyonTipiId: x.operasyonTipiId, disarida: x.fason || x.kontrolDisi,
        islemDk: x.olcumOrtancaDk, islemAdedi: x.olcumAdedi, hazirlikDk: x.hazirlikOrtancaDk, hazirlikAdedi: x.hazirlikAdedi,
      })),
    }];
  });
  return { benzer: 'tamam', adaySayisi: adaylar.length, tahmin, satirlar: sureOnerileriEsle(tipler, adaylar) };
}
