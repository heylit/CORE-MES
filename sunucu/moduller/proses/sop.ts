import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { ParcaSopCevabi, SopAdimi } from '#paylasilan/sozlesme/proses-sop.ts';
import { operasyonTipleri } from '../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { emreGelenSablonOzetleri, talimatListesi, talimatSablonu, type TalimatAdimi, yururluktekiRevizyon } from '../rota/disari.ts';
import { sopKaynagi } from './kurallar.ts';

const adim = (a: TalimatAdimi): SopAdimi => ({
  sira: a.sira, baslik: a.baslik, metin: a.metin, kontrol: a.kontrol.tur, zorunlu: a.zorunlu, medyaSayisi: a.medya.length,
});

// Parça SOP'si (3957): yürürlükteki rotanın her operasyonu, talimatı ya da talimatı yoksa emre gelen varsayılan şablon. Talimatlar ve
// şablonlar rota modülünündür; Proses yalnız okur ve operasyon başına hangisinin operatöre gideceğini gösterir.
export async function parcaSop(db: Db, malzemeNo: number): Promise<ParcaSopCevabi> {
  const kart = (await malzemeOzetleri(db, [malzemeNo])).get(malzemeNo);
  if (!kart) throw bulunamadi('Malzeme kartı bulunamadı.');
  const malzeme = { no: kart.id, kod: kart.kod, ad: kart.ad };
  const rota = await yururluktekiRevizyon(db, malzemeNo);
  if (rota === null) return { malzeme, rota: null, operasyonlar: [] };

  const tipler = new Map((await operasyonTipleri(db, { pasiflerDahil: true })).map((t) => [t.id, t.ad]));
  const varsayilanlar = await emreGelenSablonOzetleri(db, rota.adimlar.map((a) => a.operasyonTipiId));
  const sablonAdimlari = new Map<number, SopAdimi[]>();
  const operasyonlar: ParcaSopCevabi['operasyonlar'] = [];
  for (const a of rota.adimlar) {
    const t = await talimatListesi(db, malzemeNo, a.opNo, rota.id);
    const son = t.surumler[0] ?? null;
    const varsayilan = varsayilanlar.get(a.operasyonTipiId) ?? null;
    let adimlar: SopAdimi[] = son?.adimlar.map(adim) ?? [];
    if (son === null && varsayilan !== null) {
      if (!sablonAdimlari.has(varsayilan.id)) sablonAdimlari.set(varsayilan.id, (await talimatSablonu(db, varsayilan.id)).sablon.adimlar.map(adim));
      adimlar = sablonAdimlari.get(varsayilan.id) ?? [];
    }
    const talimat = son === null ? null : { surum: son.surum, koken: son.koken === null ? null : { sablon: son.koken.sablon, surum: son.koken.surum } };
    operasyonlar.push({
      opNo: a.opNo, ad: a.ad, fason: a.fason !== null,
      operasyonTipi: { id: a.operasyonTipiId, ad: tipler.get(a.operasyonTipiId) ?? '' },
      kaynak: sopKaynagi(talimat === null ? null : { koken: talimat.koken === null ? null : { sablonId: talimat.koken.sablon.id } }, varsayilan?.id ?? null),
      varsayilan, talimat,
      taslak: t.taslak === null ? null : { surum: t.taslak.surum },
      adimlar,
    });
  }
  return { malzeme, rota: { revizyon: rota.harf }, operasyonlar };
}
