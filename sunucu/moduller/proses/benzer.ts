import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { AZAMI_BENZER_PARCA, type BenzerParca, type BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import { benzerMalzemeler } from '../geometri/disari.ts';
import { operasyonTipleri } from '../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { yururluktekiRotadanOnRota } from '../rota/disari.ts';

// Rotası olmayan benzerler elenir: şekle göre ilk bu kadar aday okunur, rotalı ilk AZAMI_BENZER_PARCA'sı döner.
const ADAY_HAVUZU = 50;

// Benzer parçadan ön rota (4405, CAPP K1). Benzerlik geometri'nin şekil imzasından (1196 a değişti), operasyonlar adayın yürürlükteki
// rotasından (rota disari); süre alınmaz, ölçülen ortanca yalnız gösterilir (1195 c). Uç proses.oku ister; rota bilgisi recete-rota.oku
// ister (Risk k3): yetkisi olmayana aday ve benzerlik görünür, rota, operasyonlar ve süre boş döner.
export async function benzerParcalar(db: Db, kullanici: Kullanici, malzemeNo: number): Promise<BenzerParcalarCevabi> {
  const kart = (await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo);
  if (!kart) throw bulunamadi('Malzeme kartı bulunamadı.');
  const rotaGorunur = islemVarMi(kullanici, 'recete-rota.oku');
  const kaynak = { malzeme: { id: kart.id, kod: kart.kod, ad: kart.ad }, olcu: null };
  const g = await benzerMalzemeler(db, malzemeNo, ADAY_HAVUZU);
  if (g.durum !== 'tamam') return { durum: g.durum, rotaGorunur, kaynak, adaylar: [] };
  const rotalar = await yururluktekiRotadanOnRota(db, g.adaylar.map((a) => a.malzemeNo));
  const secilen = g.adaylar.filter((a) => rotalar.has(a.malzemeNo)).slice(0, AZAMI_BENZER_PARCA);
  const kartlar = await malzemeOzetleri(db, secilen.map((a) => a.malzemeNo));
  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, t]));
  const adaylar = secilen.flatMap((a): BenzerParca[] => {
    const k = kartlar.get(a.malzemeNo);
    const r = rotalar.get(a.malzemeNo)!;
    if (!k) return [];
    return [{
      malzeme: { id: k.id, kod: k.kod, ad: k.ad }, benzerlik: a.benzerlik, ayniModel: a.ayniModel, kaba: a.kaba, nedenler: a.nedenler, olcu: a.olcu,
      rota: rotaGorunur ? { harf: r.harf === '' ? null : r.harf, adimSayisi: r.adimlar.length } : null,
      olculenBirimDk: rotaGorunur ? r.olcumToplamDk : null,
      operasyonlar: !rotaGorunur ? [] : r.adimlar.map((x) => {
        const t = tipler.get(x.operasyonTipiId);
        return {
          opNo: x.opNo, operasyonTipi: t === undefined ? null : { id: t.id, kod: t.kod, ad: t.ad, grup: t.grup, aktif: t.aktif },
          tanim: x.ad, disarida: x.fason || x.kontrolDisi, istasyonId: x.istasyonId, makineIdleri: x.makineIdleri, dusenMakine: x.dusenMakine,
          olculenBirimDk: x.olcumOrtancaDk,
        };
      }),
    }];
  });
  return { durum: 'tamam', rotaGorunur, kaynak: { ...kaynak, olcu: g.kaynak?.olcu ?? null }, adaylar };
}
