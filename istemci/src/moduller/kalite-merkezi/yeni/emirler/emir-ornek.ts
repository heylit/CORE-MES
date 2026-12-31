import type { KmEmirAdimi, KmEmirKalitesi, KmEmirKaliteListesi, KmEmirKaliteSatiri, KmEmirPartisi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmEmirKaynagi } from '#paylasilan/sozlesme/kalite-merkezi.ts';

// Üretim emrinin kalite sayfası testlerinin örnekleri; veri uydurmadır.
export const ornekSatir = (ek: Partial<KmEmirKaliteSatiri> = {}): KmEmirKaliteSatiri => ({
  id: 1, emirNo: 'UE-1', parcaNo: 'P-1', parcaAdi: 'Deneme Mil', adet: 10, termin: null, durum: 'basladi', suAnki: null, olcu: 0, planli: 0, olculen: 0,
  olcum: { yapilan: 0, toplam: 0, sinirDisi: 0 }, lot: { hal: 'adim-yok', kararli: 0, toplam: 0 }, is: { kod: 'uretim', opNo: null, adet: null }, ...ek,
});
export const ornekEmir = (ek: Partial<KmEmirKalitesi> = {}): KmEmirKalitesi => ({
  id: 1, emirNo: 'UE-1', malzemeNo: null, parcaNo: 'P-1', parcaAdi: 'Deneme Mil', adet: 10, termin: null, durum: 'basladi', resimler: [], olcu: 0, malzemeLotlari: [], kilit: null,
  is: { kod: 'uretim', opNo: null, adet: null }, adimlar: [], bostaPlanlar: [], ...ek,
});
export const ornekParti = (ek: Partial<KmEmirPartisi> = {}): KmEmirPartisi => ({
  no: null, lot: null, adet: 10, sayilan: 5, siniflar: null, kumeler: [[101, 102]], yapilan: 0, sinirDisi: 0, olculecek: 2, karar: null, yeniden: null,
  numuneler: [{ sira: 1, kume: 0, hal: 'bos', eksik: 2 }, { sira: 5, kume: 0, hal: 'bos', eksik: 2 }, { sira: 10, kume: 0, hal: 'bos', eksik: 2 }], ...ek,
});
export const ornekAdim = (ek: Partial<KmEmirAdimi> = {}): KmEmirAdimi => ({
  isEmriId: 11, opNo: 10, ad: 'Tornalama', istasyon: 'ORN-CNC-01', tur: 'uretim', durum: 'calisiyor', sayilan: 5, adet: 10, balonlar: [101, 102], kritik: 1, terminalde: true,
  plan: { kaynak: 'parca', kurallar: [{ kimlik: 'k1', ne: 'ilk', kim: ['operator'], balonlar: 'hepsi' }, { kimlik: 'k2', ne: 'her', n: 5, kim: ['operator'], balonlar: 'hepsi' }], aql: null, siddet: null, tabanGecti: false },
  hal: 'olculecek', halAdedi: 2, sirasiz: 0, eskiRevizyon: 0, partisiz: 0, planKilidi: null, terminalEski: false, partiler: [ornekParti()], ...ek,
});
export const ornekListe = (satirlar: KmEmirKaliteSatiri[]): KmEmirKaliteListesi =>
  ({ satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50, sayilar: { is: satirlar.length, plan: 0, acik: satirlar.length } });

// Sahte sunucunun varsayılan cevabı: sahiplerden gelen açık üretim emirleri, operasyonsuz.
export function emirKaliteCevabi(yol: string, emirler: readonly KmEmirKaynagi[]): unknown {
  const uretim = emirler.filter((e) => e.kimlik.startsWith('ue-')).map((e) => ({ id: Number(e.kimlik.slice(3)), emirNo: e.no, malzemeNo: e.malzemeNo, parcaNo: e.parcaNo, parcaAdi: e.parcaAdi, adet: e.miktar ?? 1, acik: e.acik }));
  const m = /^\/kalite-merkezi\/uretim-emirleri(?:\/(\d+))?(?:\?.*)?$/.exec(yol);
  if (m === null) return null;
  if (m[1] === undefined) return ornekListe(uretim.filter((e) => e.acik).map(({ acik: _a, malzemeNo: _m, ...e }) => ornekSatir(e)));
  const e = uretim.find((x) => x.id === Number(m[1]));
  if (e === undefined) return null;
  const { acik: _a, ...emir } = e;
  return ornekEmir(emir);
}
