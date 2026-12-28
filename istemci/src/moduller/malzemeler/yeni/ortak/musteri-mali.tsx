import type { ReactNode } from 'react';
import { Rozet } from '../../../../ortak/arayuz/index.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { musteriMalzemesiMi, yalnizMusteriMalzemesiMi } from '../kurallar/tedarik-tipi.ts';
import type { KartKaydi, KatalogKarti } from '../tipler.ts';
import { useMalzemeMusterileri } from '../veri.ts';

export const SAHIBI_YOK = 'Sahibi yazılmamış';
export const ORTAK_KULLANIM = 'Kartta kendi malımız da var: bütün miktar bizim sayılır, her işe verilir.';
export const MUSTERI_MALI_ETKISI = 'Bütün miktar bu müşterinindir: satın alınmaz, maliyette sıfırdır, stok değerine ve Logo fişine girmez, başka müşterinin işine verilmez.';

export const kartinSahibi = (x: Pick<KartKaydi, 'g'>): number | null => {
  const id = Number(x.g?.['sahipId']);
  return musteriMalzemesiMi(x.g?.['tedarik']) && Number.isInteger(id) && id > 0 ? id : null;
};

export const SAHIP_EKSIGI = 'Kimin malzemesi: müşteriyi seçin.';
const sahipsiz = (x: Pick<KartKaydi, 'g'>): boolean => yalnizMusteriMalzemesiMi(x.g?.['tedarik']) && kartinSahibi(x) === null;
// Sunucunun kuralıyla aynı: sahibi yazılmadan önce böyle seçilmiş kart sahipsiz yeniden kaydedilebilir.
export function sahibiEksikMi(d: Pick<KartKaydi, 'id' | 'g'>, kartlar: readonly KatalogKarti[]): boolean {
  if (!sahipsiz(d)) return false;
  const kayitli = d.id ? kartlar.find((k) => k.kimlik === d.id)?.kayit : undefined;
  return kayitli === undefined || !sahipsiz(kayitli);
}

// Kartın müşteri malı olduğu ve kimin olduğu. Müşterileri görmeyen rol adı görmez, kartın müşteri malı olduğunu görür.
export function KiminMalzemesi({ x, satir = (ad, deger) => <p className="tc-ms-not"><b>{ad}:</b> {deger}</p> }: {
  x: KartKaydi; satir?: (ad: string, deger: ReactNode) => ReactNode;
}) {
  const yetki = useYetki();
  const goster = musteriMalzemesiMi(x.g?.['tedarik']);
  const sahip = kartinSahibi(x);
  const gorur = yetki.var('malzemeler.yaz') || yetki.var('musteri-tedarikci.oku');
  const l = useMalzemeMusterileri(goster && sahip !== null && gorur);
  if (!goster) return null;
  const yalniz = yalnizMusteriMalzemesiMi(x.g?.['tedarik']);
  const ad = l.data?.find((f) => f.id === sahip)?.ad;
  const kim = sahip === null ? <Rozet ton="uyari">{SAHIBI_YOK}</Rozet> : ad ?? 'Müşterinin malı';
  return satir('Kimin malzemesi', <>{kim}{!yalniz && <small> ({ORTAK_KULLANIM})</small>}</>);
}
