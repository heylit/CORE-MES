import { AdliDeger, icerikFarki, kodAdi, type FarkBolumu, type FarkSatiri } from '#paylasilan/icerik-farki.ts';
import type { KmNumuneKurali, KmProsesSatiri } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { KontrolPlaniIcerigi } from './kurallar.ts';

// 4952: yayınlanan kontrol planı yerine geçtiği yayından neyle ayrılıyor. İki taraf da donmuş içeriktir.
const ASAMA_ADLARI = { prototip: 'Prototip', on_seri: 'Ön seri', seri: 'Seri' };
const YONTEM_ADLARI = { cmm: 'CMM', elle: 'Elle' };
const ZAMAN_ADLARI: Readonly<Record<KmNumuneKurali['ne'], string>> = {
  ilk: 'İlk parça', her: 'Her N parça', sure: 'Her N dakika', vardiya: 'Vardiya başı', son: 'Son parça', aql: 'AQL lot (kabul)',
};
const ALANLAR = {
  resim: 'Teknik resim', revizyon: 'Resim revizyonu', asama: 'Aşama', operasyonlar: 'Operasyonlar', nominal: 'Ölçü', tolerans: 'Tolerans', alt: 'Alt sınır', ust: 'Üst sınır', alet: 'Ölçü aleti',
  siklik: 'Sıklık', kritik: 'Kritik', yontem: 'Ölçüm yöntemi', tur: 'Tür', sinif: 'Sınıf', olusturan: 'Oluşturan operasyon', tepki: 'Tepki planı', balonlar: 'Balonlar', opNolari: 'Kontrol eden operasyonlar',
  spesifikasyon: 'Spesifikasyon', rotada: 'Operasyon', olcum: 'Ölçüm', numune: 'Numune', zincirNo: 'PFMEA zinciri', kural: 'Numune kuralı',
};

function kuralMetni(k: KmNumuneKurali): string {
  const balonlar = k.balonlar === 'hepsi' ? 'bütün balonlar' : k.balonlar === 'kritik' ? 'kritik balonlar' : `balon ${k.balonlar.join(', ')}`;
  const aql = k.aql === undefined ? null : `seviye ${k.aql.seviye}, kritik ${k.aql.kr}, majör ${k.aql.mj}, minör ${k.aql.mn}`;
  return [k.n === undefined ? ZAMAN_ADLARI[k.ne] : ZAMAN_ADLARI[k.ne].replace('N', String(k.n)), k.kim.map((x) => (x === 'kalite' ? 'Kalite' : 'Operatör')).join(' ve '), balonlar, aql,
    k.kapi === true ? 'kalite kararı beklenir' : null].filter((x) => x !== null).join('; ');
}

type DonmusProsesSatiri = Omit<KmProsesSatiri, 'operasyonId' | 'kayitliOpNo'> & { opNo: number; operasyonRotadaYok?: true };

function bolumler(i: KontrolPlaniIcerigi): FarkBolumu[] {
  const operasyon = (id: number | null): AdliDeger | null => {
    if (id === null) return null;
    const o = i.operasyonlar.find((x) => x.operasyonId === id);
    return new AdliDeger(id, o === undefined ? 'Rotada yok' : `OP ${String(o.opNo)} ${o.ad}`);
  };
  return [
    { kimlik: 'plan', yer: null, alanlar: {
      resim: i.resim.ad, revizyon: i.resim.revizyon, asama: kodAdi(ASAMA_ADLARI, i.asama),
      operasyonlar: i.operasyonlar.map((o) => `OP ${String(o.opNo)} ${o.ad}`),
    } },
    ...i.balonlar.map(({ no, yontem, olusturanOperasyonId, ...b }): FarkBolumu => (
      { kimlik: `balon ${String(no)}`, yer: `Balon ${String(no)}`, alanlar: { ...b, yontem: kodAdi(YONTEM_ADLARI, yontem), olusturan: operasyon(olusturanOperasyonId) } })),
    ...i.gruplar.map(({ ad, ...g }): FarkBolumu => ({ kimlik: `grup ${ad}`, yer: `Balon grubu ${ad}`, alanlar: g })),
    ...(i.proses as unknown as DonmusProsesSatiri[]).map(({ opNo, karakteristik, operasyonRotadaYok, ...p }): FarkBolumu => (
      { kimlik: `proses ${String(opNo)} ${karakteristik}`, yer: `OP ${String(opNo)}: ${karakteristik}`, alanlar: { ...p, rotada: operasyonRotadaYok === true ? 'Rotada yok' : 'Rotada' } })),
    ...i.numunePlanlari.flatMap((p) => (p.kurallar as KmNumuneKurali[]).map((k): FarkBolumu => (
      { kimlik: `numune ${String(p.opNo)} ${k.kimlik}`, yer: `OP ${String(p.opNo)} numune planı: ${ZAMAN_ADLARI[k.ne]}`, alanlar: { kural: new AdliDeger(k, kuralMetni(k)) } }))),
  ];
}
export const kontrolPlaniFarki = (eski: KontrolPlaniIcerigi, yeni: KontrolPlaniIcerigi): FarkSatiri[] => icerikFarki(bolumler(eski), bolumler(yeni), ALANLAR, ['alt', 'ust']);
