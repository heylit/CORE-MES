import type { IsAdimlari, MakineCizelgesi } from '#paylasilan/sozlesme/uretim-panosu-ayrinti.ts';
import type { PanoIsi, PanoMakineDurumu, SahaBolumu, UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { panoOzeti } from '#paylasilan/uretim-hedefi.ts';
import { AN, ornekCevap } from '../istemci/src/moduller/arkon/yeni/uretim-panosu/ornek.ts';

// 5338: Canlı ekranının kalabalık örneği: 20 makine ve bir makinesiz istasyon, 16 kişi, bütün hâller, uzun adlar. Uydurmadır (ORN-).
const once = (dk: number): string => new Date(Date.parse(AN) - dk * 60_000).toISOString();
const HALLER: readonly (readonly [PanoMakineDurumu, string | null, number | null])[] = [
  ['calisiyor', null, 95], ['calisiyor', null, 40], ['durdu', 'ORN Takım kırıldı, yenisi depodan bekleniyor', 23], ['calisiyor', null, 200], ['ariza', null, 190],
  ['calisiyor', null, 60], ['planli-durus', 'ORN Çay Molası', 8], ['calisiyor', null, 75], ['durakli', 'ORN Ölçü bekliyor', 12], ['calisiyor', null, 130],
  ['bakim', null, 1500], ['calisiyor', null, 20], ['is-yok', null, null], ['calisiyor', null, 310], ['vardiya-disi', null, null],
  ['calisiyor', null, 50], ['kayitsiz', null, null], ['calisiyor', null, 85], ['durdu', null, 5], ['is-yok', null, null],
];
const PARCALAR = ['ORN Flanş', 'ORN Hidrolik blok gövdesi sol taraf uzun adlı', 'ORN Mil', 'ORN Kapak', 'ORN Dişli kutusu'];
const ISLER = ['Freze', 'Torna 2. bağlama', 'Beş eksen yüzey işleme', 'Taşlama'];
const isiVar = (h: PanoMakineDurumu): boolean => !['is-yok', 'vardiya-disi', 'kayitsiz', 'bakim'].includes(h);

export function kalabalikCevap(): UretimPanosuCevabi {
  const c = ornekCevap();
  const temelIs = c.isler[0]!;
  const temelMakine = c.makineler[0]!;
  const temelDurum = c.makine!.durumlar[0]!;
  const isler: PanoIsi[] = [];
  const kisiler: SahaBolumu['kisiler'] = [];
  const saha: SahaBolumu['makineler'] = [];
  c.makineler = HALLER.map(([hal], n) => {
    const id = n + 1;
    const istasyonId = Math.floor(n / 4) + 1;
    const yeni = (sira: number, o: Partial<PanoIsi>): PanoIsi => ({
      ...temelIs, isEmriId: id * 10 + sira, emirId: id, emirNo: `ORN-UE-26-${String(1000 + id)}`, opNo: (sira + 1) * 10, opAd: ISLER[(n + sira) % 4]!, parcaAd: PARCALAR[(n + sira) % 5]!, parcaNo: `ORN-P-${String(id)}`,
      istasyonId, istasyon: `ORN-S${String(istasyonId)}`, makineler: [id], kisiler: [], adet: 40 + n * 60, gecikecek: false, dikkat: null, durum: 'bekliyor', biten: 0, kalan: 40 + n * 60 - (o.biten ?? 0), ...o,
    });
    const acik = isiVar(hal);
    const benim = [...(acik ? [yeni(0, { durum: hal === 'durakli' ? 'durakli' : hal === 'durdu' ? 'durdu' : 'calisiyor', biten: 7 + n * 13, gecikecek: n % 5 === 1 })] : []), ...(n % 3 === 2 ? [] : [yeni(1, {}), yeni(2, { baslatilabilir: false })])];
    isler.push(...benim);
    const calisan = acik && n % 5 !== 4 ? { id, ad: n === 1 ? 'ORN Uzunadlı Çokuzunsoyadlı Kişi' : `ORN Kişi ${String(id)}`, gorev: 'ORN CNC operatörü' } : null;
    if (calisan !== null) kisiler.push({ ...calisan, hal: 'iste', yerler: [`ORN-M${String(id)}`], isler: [{ isEmriId: id * 10, makineId: id, istasyonId, suruyor: hal === 'calisiyor' }] });
    saha.push({ makineId: id, sonSayim: acik ? once(9 + n) : null, sayimsizBeri: n === 3 ? once(140) : null, calisanHali: !acik ? null : calisan === null ? 'bilinmiyor' : 'belli', calisanlar: calisan === null ? [] : [{ id, ad: calisan.ad }], tezgahCalisiyor: false });
    return { ...temelMakine, id, kod: `ORN-CNC-${String(id).padStart(2, '0')}`, ad: `ORN Tezgâh ${String(id)}`, istasyonId, istasyon: `ORN-S${String(istasyonId)}`, istasyonAd: `ORN Beş eksen işleme ${String(istasyonId)}`, isler: benim.map((i) => i.isEmriId), kisiler: [], dikkat: null };
  });
  c.isler = isler;
  c.istasyonlar = [{ ...c.istasyonlar[0]!, id: 30, kod: 'ORN-MONTAJ', ad: 'ORN Montaj' }];
  c.makine = {
    ...c.makine!, durumlar: HALLER.map(([durum, neden, dk], n) => ({ ...temelDurum, makineId: n + 1, durum, neden, isEmriId: isiVar(durum) ? (n + 1) * 10 : null, beri: dk === null ? null : once(dk) })),
    cagrilar: [{ ...c.makine!.cagrilar[0]!, istasyonId: 1, makineId: 3 }], oee: { ...c.makine!.oee, makineler: [] },
  };
  c.hedef = { kaynaklar: [] };
  c.sapma = null; c.hazirlik = null;
  c.bakim = { arizalar: [], planlar: [] };
  c.saha = {
    makineler: saha, arizaliIstasyonlar: [], sessizIstasyonlar: [], projeler: c.makineler.filter((m) => m.id % 4 !== 0).map((m) => ({ emirId: m.id, kod: `ORN-PR-${String(m.id)}`, ad: 'ORN Uzun adlı deneme projesi' })),
    istasyonlar: [{ istasyonId: 30, durum: 'is-yok', isEmriId: null, neden: null, beri: null, sonSayim: null, sayimsizBeri: null, calisanHali: null, calisanlar: [] }],
    kisiler: [...kisiler, ...(['acik-is-yok', 'acik-is-yok', 'bilinmiyor', 'vardiya-yok', 'bugun-yok'] as const).map((hal, n) => ({ id: 50 + n, ad: `ORN Bekleyen ${String(n + 1)}`, gorev: 'ORN Operatör', hal, isler: [], yerler: [`ORN-CNC-${String(13 + n)}`] }))],
  };
  c.ozet = panoOzeti({ makine: c.makine, hedef: c.hedef, sapma: c.sapma, hazirlik: c.hazirlik, bakim: c.bakim });
  return c;
}
export const ornekCizelge: MakineCizelgesi = {
  an: AN, bas: once(180), bit: once(-420),
  seritler: [
    { hal: 'calisti', bas: once(175), bit: once(130) }, { hal: 'durdu', bas: once(130), bit: once(110) }, { hal: 'calisti', bas: once(110), bit: once(70) },
    { hal: 'planli-durus', bas: once(70), bit: once(55) }, { hal: 'calisti', bas: once(55), bit: once(23) }, { hal: 'durdu', bas: once(23), bit: AN },
  ],
  duruslar: [
    { hal: 'durdu', bas: once(130), bit: once(110), neden: 'ORN Ayar', planliDk: 0 }, { hal: 'planli-durus', bas: once(70), bit: once(55), neden: 'ORN Çay Molası', planliDk: null },
    { hal: 'durdu', bas: once(23), bit: null, neden: 'ORN Takım kırıldı, yenisi depodan bekleniyor', planliDk: 0 },
  ],
  planlar: [{ isEmriId: 30, bas: AN, bit: once(-150) }],
};
export const ornekAdimlar = (isEmriId: number): IsAdimlari => ({
  an: AN, adimlar: ['Kesim', 'Freze', 'Beş eksen yüzey işleme', 'Kaplama', 'Son kontrol'].map((ad, n) => ({
    isEmriId: n === 1 ? isEmriId : 9000 + n, opNo: (n + 1) * 10, ad: `ORN ${ad}`, yer: n === 3 ? null : `ORN-S${String(n + 1)}`, fason: n === 3, durum: n === 0 ? 'tamam' as const : n === 1 ? 'calisiyor' as const : 'bekliyor' as const,
    biten: n === 0 ? 160 : n === 1 ? 33 : 0, adet: n === 3 ? null : 160,
  })),
});
