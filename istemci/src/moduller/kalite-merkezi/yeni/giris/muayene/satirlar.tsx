import type { KmGirisBekleyenCevabi, KmKaynaktaMuayeneSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { MuayeneSatiri, MuayeneYapilanSatiri } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { MUAYENE_DURUM_ADLARI, MUAYENE_YAPAN_ADLARI, MUAYENE_YERI_ADLARI, satirinDurumu, type MuayeneDurumu } from '#paylasilan/kaynakta-muayene.ts';
import { tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { Dugme, Rozet, type Sutun } from '../../../../../ortak/arayuz/index.ts';
import type { RozetTonu } from '../../../../../ortak/arayuz/Rozet.tsx';
import { YOK, trd, zamanKisa } from '../../bicim.ts';

// 5526: rotada tanımlı muayene (`m`) ile tanımsız eski dış kontrol adımı (`e`) aynı tabloda durur; eskisi bugünkü onayıyla biter.
export type MuayeneListeSatiri = { tur: 'm'; m: MuayeneSatiri } | { tur: 'e'; e: KmKaynaktaMuayeneSatiri };
export type MuayeneIsi = 'randevu' | 'karar';
export const muayeneSatirlari = (c: KmGirisBekleyenCevabi | undefined): MuayeneListeSatiri[] => [
  ...(c?.muayeneler ?? []).map((m) => ({ tur: 'm' as const, m })), ...(c?.kaynakta ?? []).map((e) => ({ tur: 'e' as const, e })),
];
export const muayeneSatirAnahtari = (s: MuayeneListeSatiri): number => (s.tur === 'm' ? s.m.isEmriId : s.e.muayeneIsEmriId);

export const bugun = (): string => tesisGunu(Date.now());
export const randevuGunu = (an: string): string => tesisGunu(Date.parse(an));
export const randevuMetni = (an: string): string => { const [g, s] = tesisSaati(Date.parse(an)).split(' '); return `${trd(g)} ${s ?? ''}`; };
// Sıradaki iş: müşteri ya da kuruluş muayenesinde randevu, günü gelince ve bizim kalitenin muayenesinde karar.
export const siradakiIs = (m: MuayeneSatiri, gun: string): MuayeneIsi => (m.randevu?.an ? (randevuGunu(m.randevu.an) > gun ? 'randevu' : 'karar') : m.yapan === 'kalite' ? 'karar' : 'randevu');
export const isAdi = (m: MuayeneSatiri, gun: string): string => (siradakiIs(m, gun) === 'karar' ? 'Karar ver' : m.randevu === null ? 'Randevu yaz' : 'Randevu');
export const parcaGecMi = (m: MuayeneSatiri): boolean => m.bekleyen === 0 && m.planlanan !== null && m.randevu?.an != null && m.planlanan > randevuGunu(m.randevu.an);

const DURUM_TONU: Readonly<Record<MuayeneDurumu, RozetTonu>> = {
  'karar-verildi': 'tamam', 'karar-bekliyor': 'uyari', 'randevu-yok': 'bilgi', 'haber-geldi': 'uyari', randevulu: 'bilgi', 'randevu-gecti': 'hata', kismen: 'bilgi', 'parca-bekleniyor': 'pasif',
};
export function MuayeneDurumRozeti({ m }: { m: MuayeneSatiri }) {
  const d = satirinDurumu(m, bugun());
  return m.bekletildi ? <Rozet ton="pasif">Bekletildi</Rozet> : <Rozet ton={DURUM_TONU[d]}>{MUAYENE_DURUM_ADLARI[d]}</Rozet>;
}
export const yerMetni = (m: Pick<MuayeneSatiri, 'yer' | 'yerAdi'>): string => [MUAYENE_YERI_ADLARI[m.yer], m.yerAdi].filter(Boolean).join(', ');
export const planMetni = (m: MuayeneSatiri): string => (m.planlanan === null ? 'Planda yeri yok' : trd(m.planlanan));
// Karar yazılacak parça gelmeden bizim kalitenin yapacağı iş yoktur.
const parcaBekliyorMu = (m: MuayeneSatiri): boolean => m.bekleyen === 0 && siradakiIs(m, bugun()) === 'karar';
const verilenMetni = (m: MuayeneSatiri): string | null => (m.kararSayisi === 0 ? null : `${[m.kabul > 0 && `${String(m.kabul)} kabul`, m.red > 0 && `${String(m.red)} ret`].filter(Boolean).join(', ')} verildi`);
const haberMetni = (m: MuayeneSatiri): string | null => (m.haberTarihi === null || m.yapan === 'kalite' ? null : `haber: ${trd(m.haberTarihi)}`);

const iki = (ust: string, alt: string | null) => <span className="tc-km-gkk-hucre"><b>{ust}</b>{alt !== null && <small>{alt}</small>}</span>;
const PARCA_GEC = 'Plana göre parça randevudan sonra hazır.';
const eskiBelge = (e: KmKaynaktaMuayeneSatiri): string => (e.zorunlu.length === 0 ? 'Zorunlu belge yok' : e.eksik.length === 0 ? 'Belgeler tamam' : `Belge ${String(e.zorunlu.length - e.eksik.length)} / ${String(e.zorunlu.length)}`);
export const MUAYENE_SUTUNLARI: Sutun<MuayeneListeSatiri>[] = [
  {
    anahtar: 'emir', baslik: 'Emir', kirilmaz: true, sirala: true, csv: (s) => { const x = s.tur === 'm' ? s.m : s.e; return `${x.emirNo} OP ${String(x.opNo)} ${x.parcaNo} ${x.parcaAd}`; },
    hucre: (s) => { const x = s.tur === 'm' ? s.m : s.e; return <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-mono">{x.emirNo} · OP {x.opNo}</b><small>{x.parcaNo} {x.parcaAd}</small></span>; },
  },
  {
    anahtar: 'bekleyen', baslik: 'Bekleyen', kartta: true, hizala: 'sag', kirilmaz: true, sirala: true, csv: (s) => (s.tur === 'm' ? s.m.bekleyen : s.e.bekleyen),
    hucre: (s) => (s.tur === 'm' ? iki(`${String(s.m.bekleyen)} adet`, s.m.bekleyen === s.m.toplam ? null : `toplam ${String(s.m.toplam)}`) : iki(`${String(s.e.bekleyen)} adet`, `gönderilen ${String(s.e.gonderilen)}`)),
  },
  {
    anahtar: 'yer', baslik: 'Nerede / kim', kartta: true, sirala: true, csv: (s) => (s.tur === 'm' ? `${yerMetni(s.m)}, ${MUAYENE_YAPAN_ADLARI[s.m.yapan]}` : `Firmada, ${s.e.firmaAdi ?? YOK}`),
    hucre: (s) => (s.tur === 'm' ? iki(yerMetni(s.m), MUAYENE_YAPAN_ADLARI[s.m.yapan]) : iki(['Firmada', s.e.firmaAdi].filter(Boolean).join(', '), 'Rotada tanımı yok')),
  },
  {
    anahtar: 'plan', baslik: 'Planlanan', kartta: true, kirilmaz: true, sirala: true, siraDegeri: (s) => (s.tur === 'm' ? s.m.planlanan : null), csv: (s) => (s.tur === 'm' ? planMetni(s.m) : null),
    hucre: (s) => (s.tur === 'm' ? iki(planMetni(s.m), haberMetni(s.m)) : iki(YOK, `ilk gidiş ${zamanKisa(s.e.ilkGidis)}`)),
  },
  {
    anahtar: 'randevu', baslik: 'Randevu', kartta: true, sirala: true, siraDegeri: (s) => (s.tur === 'm' ? s.m.randevu?.an ?? null : null),
    csv: (s) => (s.tur === 'm' ? [s.m.bekletildi ? 'Bekletildi' : MUAYENE_DURUM_ADLARI[satirinDurumu(s.m, bugun())], s.m.randevu?.an && randevuMetni(s.m.randevu.an)].filter(Boolean).join(', ') : eskiBelge(s.e)),
    hucre: (s) => {
      if (s.tur === 'e') return <Rozet ton={s.e.eksik.length > 0 ? 'uyari' : 'bilgi'}>{eskiBelge(s.e)}</Rozet>;
      const { m } = s;
      return (
        <span className="tc-km-gkk-hucre tc-km-mua-randevu">
          {m.randevu?.an && <b>{randevuMetni(m.randevu.an)}</b>}
          {m.randevu !== null && <small>{m.randevu.gelecek}</small>}
          {parcaGecMi(m) ? <small className="tc-km-mua-gec">{PARCA_GEC}</small> : <MuayeneDurumRozeti m={m} />}
          {verilenMetni(m) !== null && <small>{verilenMetni(m)}</small>}
        </span>
      );
    },
  },
];
export const muayeneIslemi = (ac: (s: MuayeneListeSatiri) => void): Sutun<MuayeneListeSatiri> => ({
  anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false,
  hucre: (s) => <Dugme tur={s.tur === 'm' && parcaBekliyorMu(s.m) ? 'ikincil' : 'birincil'} onClick={(e) => { e.stopPropagation(); ac(s); }}>{s.tur === 'e' ? 'Muayene' : isAdi(s.m, bugun())}</Dugme>,
});

export const YAPILAN_MUAYENE_SUTUNLARI: Sutun<MuayeneYapilanSatiri>[] = [
  { anahtar: 'emir', baslik: 'Emir', kirilmaz: true, csv: (k) => `${k.emirNo} OP ${String(k.opNo)}`,
    hucre: (k) => <span className="tc-km-gkk-hucre"><b className="tc-km-gkk-mono">{k.emirNo} · OP {k.opNo}</b><small>{k.parcaNo} {k.parcaAd}</small></span> },
  { anahtar: 'sonuc', baslik: 'Sonuç', kartta: true, kirilmaz: true, csv: (k) => `${String(k.kabul)} kabul, ${String(k.red)} ret${k.geriAlma === null ? '' : ' (geri alındı)'}`,
    hucre: (k) => (k.geriAlma === null ? iki(`${String(k.kabul)} kabul`, k.red > 0 ? `${String(k.red)} ret` : null) : <Rozet ton="pasif">{`Geri alındı: ${String(k.kabul)} kabul, ${String(k.red)} ret`}</Rozet>) },
  { anahtar: 'muayene', baslik: 'Muayene eden', kartta: true, csv: (k) => [k.muayeneEden, k.kurulus].filter(Boolean).join(', '), hucre: (k) => iki(k.muayeneEden ?? YOK, k.kurulus) },
  { anahtar: 'tarih', baslik: 'Muayene tarihi', kirilmaz: true, hucre: (k) => trd(k.muayeneTarihi) },
  { anahtar: 'kisi', baslik: 'Kararı yazan', hucre: (k) => <span className="tc-km-gkk-hucre"><span>{k.yazan ?? YOK}</span><small>{zamanKisa(k.zaman)}</small></span>, csv: (k) => k.yazan ?? '' },
];
