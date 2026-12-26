import { useMemo } from 'react';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { useEmirNo } from '../ortak/emir-no.ts';
import { BirimMaliyetKartlari, PlanMaliyetKartlari } from './asil/MaliyetSayfasi.tsx';
import { maliyetBaglami } from './kurallar.ts';
import { yazici } from './ortak.tsx';

// Ayarlar ve raporlar'ın para yerleri; sayfa onları yalnız birim maliyet okuyana açar.
const CalismaYok = () => <p className="tc-yp-soluk">Planlama çalışması açılınca maliyetler burada görünür.</p>;

export function BirimMaliyetler(o: PlanlamaEkranOzellikleri) {
  if (o.calisma === null) return <CalismaYok />;
  return <div className="tc-pyk"><BirimMaliyetKartlari c={o.calisma} yaz={o.komut ? yazici(o.komut) : null} kim={o.depo.ben.kisi.ad} git={o.git} /></div>;
}

export function PlaninMaliyeti(o: PlanlamaEkranOzellikleri) {
  const c = o.calisma; const emirler = o.depo.durum?.emirler ?? null;
  const b = useMemo(() => maliyetBaglami(c, emirler), [c, emirler]);
  const emirNo = useEmirNo(o.depo.receteRotaKaydi, o.depo.durum?.emirler);
  if (c === null) return <CalismaYok />;
  return <div className="tc-pyk"><PlanMaliyetKartlari c={c} b={b} yaz={o.komut ? yazici(o.komut) : null} emirNo={emirNo} /></div>;
}
