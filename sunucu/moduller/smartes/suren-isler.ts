import type { Db } from '#cekirdek/db.ts';
import type { SurenIslerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { uretimKaynaklari, uretimKaynakSecimleri } from '../istasyonlar/disari.ts';
import { adimCalismaSahipleri, adimYonetimleri, elleSaglamToplamlari, isEmriOzetleri } from '../uretim-emirleri/disari.ts';
import { kapanmaNedeni } from './devralma-kurallar.ts';
import { karisikIstasyonlar, koddanTekKayit, sayimSiniri, SUREN_IS_PENCERESI_MS, surenIsBitis, surenIsMi } from './kurallar.ts';
import { aktarimAcilisi } from './servis.ts';
import * as s from './sorgular.ts';

export const SUREN_IS_SINIRI = 200;

// 4894: sayım aktarımının sınırından önce başlamış ve sınırdan sonra da çalışmış SmartES işleri; adetleri girmez, istasyonda terminalden de
// sayılmaz. Aynadan hesaplanır, hiçbir şey yazılmaz. Sınır sayimGecerliligi ile aynı kuraldan (sayimSiniri) gelir; satırların hepsi için
// girdiler bir kez okunur, sorgu sayısı satırla büyümez.
export async function surenIsler(db: Db, simdi: Date): Promise<SurenIslerCevabi> {
  const aktarim = await aktarimAcilisi(db);
  if (aktarim === null) return { toplam: 0, satirlar: [] };
  const adaylar = await s.surenIsAdaylari(db, new Date(simdi.getTime() - SUREN_IS_PENCERESI_MS));
  const ozetler = await isEmriOzetleri(db, adaylar.flatMap((k) => (k.isEmriId === null ? [] : [k.isEmriId])));
  const istasyonEslemeleri = await s.eslemeler(db, 'istasyon');
  const istasyonlu = adaylar.flatMap((k) => {
    const ie = k.isEmriId === null ? null : (ozetler.get(k.isEmriId) ?? null);
    const istasyonId = k.isEmriId !== null ? (ie?.istasyonId ?? null) : k.istasyonKodu === null ? null : koddanTekKayit(istasyonEslemeleri, k.istasyonKodu);
    return istasyonId === null ? [] : [{ k, ie, istasyonId }];
  });
  if (istasyonlu.length === 0) return { toplam: 0, satirlar: [] };

  const istasyonIdleri = [...new Set(istasyonlu.map((x) => x.istasyonId))];
  const kaynaklar = await uretimKaynaklari(db, istasyonIdleri);
  const karisik = karisikIstasyonlar(await uretimKaynakSecimleri(db, istasyonIdleri));
  const makineEslemeleri = await s.eslemeler(db, 'makine');
  const isEmriIdleri = [...new Set(istasyonlu.flatMap((x) => (x.ie === null ? [] : [x.ie.id])))];
  const yonetimler = await adimYonetimleri(db, isEmriIdleri);
  const tabanliAdimlar = await s.tabaniAcilistaAdimlar(db, isEmriIdleri);
  const senkron = (await s.aynaOkumaDurumu(db)).acilisAni;
  const izliler = await s.aktarimIziOlanlar(db, istasyonlu.map((x) => x.k.smartesId));
  const sahipler = await adimCalismaSahipleri(db, isEmriIdleri);

  const suren = istasyonlu.flatMap(({ k, ie, istasyonId }) => {
    const makineId = k.makineKodu === null ? null : koddanTekKayit(makineEslemeleri, k.makineKodu);
    const etkin = kaynaklar.etkin(istasyonId, makineId);
    const yonetim = ie === null ? null : (yonetimler.get(ie.id) ?? null);
    const sinir = sayimSiniri({
      aktarim, izli: izliler.has(k.smartesId), etkin, makineBelirsiz: k.makineKodu !== null && makineId === null && karisik.has(istasyonId),
      smartesEmri: ie !== null && yonetim !== null ? { senkron, tabanAcilista: tabanliAdimlar.has(ie.id), yonetim } : null,
    });
    // Terminal + SmartES'te terminalin başlattığı çalışmanın parçasını terminal sayar; elle girilirse iki kez yazılırdı.
    // Devralınan emirde başka kanalın saydığı işin SmartES adedi hiç yazılmaz.
    if (sinir === null || kapanmaNedeni(yonetim) !== null || !surenIsMi(k, sinir, simdi) || (etkin.kaynak === 'ikisi' && ie !== null && sahipler.get(ie.id) === 'terminal')) return [];
    return [{ k, ie, sinir }];
  });
  const gosterilen = suren.slice(0, SUREN_IS_SINIRI);
  const eslesen = gosterilen.filter((x) => x.ie !== null);
  const toplamlar = await elleSaglamToplamlari(db, eslesen.map((x) => ({ isEmriId: x.ie!.id, an: x.sinir })));
  const girilen = new Map(eslesen.map((x, i) => [x.k.smartesId, toplamlar[i] ?? null]));
  return {
    toplam: suren.length,
    satirlar: gosterilen.map(({ k, ie }) => ({
      smartesId: k.smartesId, isEmriNo: k.isEmriNo, emirId: ie?.uretimEmriId ?? null, emirNo: ie?.emirNo ?? null, opNo: ie?.opNo ?? null,
      istasyonKodu: k.istasyonKodu, makineKodu: k.makineKodu, baslangic: k.baslangic.toISOString(), bitis: surenIsBitis(k)?.toISOString() ?? null,
      smartesSaglam: k.saglam, coredaGirilen: girilen.get(k.smartesId) ?? null,
    })),
  };
}
