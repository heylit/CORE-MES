import type { Istasyon, Makine, YetkinliklerCevabi, YetkinlikTopluGovdesi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { KisiOzeti } from './tesis.ts';

type Yetkinlikler = ReadonlyMap<number, YetkinliklerCevabi['yetkinlikler'][number]>;
type Kisi = Pick<KisiOzeti, 'id' | 'ad'>;

// Yapılacak toplu değişiklik: sorulacak metin, gidecek istek ve onu eski haline getiren istek.
export interface TopluDegisiklik {
  soru: string;
  onay: string;
  kimler: string;
  etkisi: string[];
  sonuc: string;
  govde: YetkinlikTopluGovdesi;
  geri: YetkinlikTopluGovdesi;
}

// "18 kişiye yetkinlik" verilir, "18 kişinin yetkinliği" kaldırılır.
const kisiYetkinligi = (sayi: number, tur: 'yetkinlik' | 'makine yetkinliği', yetkin: boolean) => (
  yetkin ? `${String(sayi)} kişiye ${tur}` : `${String(sayi)} kişinin ${tur === 'yetkinlik' ? 'yetkinliği' : tur}`
);
const metinler = (konu: string, ne: string, yetkin: boolean) => ({
  soru: `${konu}: ${ne} ${yetkin ? 'verilsin mi' : 'kaldırılsın mı'}?`,
  sonuc: `${konu}: ${ne} ${yetkin ? 'verildi' : 'kaldırıldı'}.`,
  onay: yetkin ? 'Yetkinlik ver' : 'Yetkinliği kaldır',
});

export function topluIstasyon({ konu, satir, kisiler, istasyonlar, makineler, yetkinlikler, yetkin }: {
  // `satir`: tek kişinin istasyonları değişir, soru istasyonları sayar; değilse kişileri sayar.
  konu: string; satir: boolean; kisiler: readonly Kisi[]; istasyonlar: readonly Istasyon[]; makineler: readonly Makine[]; yetkinlikler: Yetkinlikler; yetkin: boolean;
}): TopluDegisiklik {
  const ciftler = kisiler.flatMap((k) => istasyonlar.map((i) => ({ k, i }))).filter(({ k, i }) => (yetkinlikler.get(k.id)?.istasyonIdleri.includes(i.id) ?? false) !== yetkin);
  // İstasyon yetkinliği kalkınca sunucu o istasyondaki makine yetkinliklerini de kaldırır. Pasif makineye yetkinlik verilemez, geri alma onu istemez.
  const makineleri = yetkin ? [] : ciftler.flatMap(({ k, i }) => makineler
    .filter((m) => m.istasyonId === i.id && yetkinlikler.get(k.id)?.makineIdleri.includes(m.id)).map((m) => ({ k, m })));
  const ne = satir ? `${String(ciftler.length)} istasyonda yetkinlik` : kisiYetkinligi(new Set(ciftler.map(({ k }) => k.id)).size, 'yetkinlik', yetkin);
  return {
    ...metinler(konu, ne, yetkin),
    kimler: (satir ? ciftler.map(({ i }) => `${i.kod} ${i.ad}`) : [...new Set(ciftler.map(({ k }) => k.ad))]).join(', '),
    etkisi: yetkin
      ? ['Yetkin kişi istasyonda iş başlatabilir, plan onu orada sayar. Düzey, geçerlilik bitişi ve dayanak boş kalır; düzey tabloda, ötekiler Liste sekmesinde ya da kişi kartında girilir.']
      : [
        'Yetkinliği kalkan kişi istasyonda iş başlatamaz, plan onu orada saymaz.',
        ...(makineleri.length > 0 ? [`Buna bağlı ${String(makineleri.length)} makine yetkinliği de kalkar.`] : []),
      ],
    govde: { degisiklikler: ciftler.map(({ k, i }) => ({ kisiId: k.id, istasyonId: i.id, yetkin })) },
    geri: {
      degisiklikler: ciftler.map(({ k, i }) => {
        const a = yetkinlikler.get(k.id)?.ayrintilar.find((x) => x.istasyonId === i.id);
        return { kisiId: k.id, istasyonId: i.id, yetkin: !yetkin, ...(a ? { gecerlilikBitis: a.gecerlilikBitis, dayanak: a.dayanak, duzey: a.duzey } : {}) };
      }),
      makineler: makineleri.filter(({ m }) => m.aktif).map(({ k, m }) => ({ kisiId: k.id, makineId: m.id, yetkin: true })),
    },
  };
}

export function topluMakine({ makine, kisiler, yetkinlikler, yetkin }: {
  makine: Makine; kisiler: readonly Kisi[]; yetkinlikler: Yetkinlikler; yetkin: boolean;
}): TopluDegisiklik {
  const degisen = kisiler.filter((k) => (yetkinlikler.get(k.id)?.makineIdleri.includes(makine.id) ?? false) !== yetkin);
  const govde = (y: boolean): YetkinlikTopluGovdesi => ({ makineler: degisen.map((k) => ({ kisiId: k.id, makineId: makine.id, yetkin: y })) });
  return {
    ...metinler(`${makine.kod} ${makine.ad}`, kisiYetkinligi(degisen.length, 'makine yetkinliği', yetkin), yetkin),
    kimler: degisen.map((k) => k.ad).join(', '),
    etkisi: [yetkin
      ? 'Plan kişiyi bu istasyonda yalnız seçili makinelerinde sayar.'
      : 'Plan kişiyi bu makinede saymaz; istasyonda seçili makinesi kalmayan kişide istasyon yetkinliğine bakar.'],
    govde: govde(yetkin), geri: govde(!yetkin),
  };
}
