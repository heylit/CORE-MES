import { Dugme, Rozet } from '../../../../ortak/arayuz/index.ts';
import { KAPALI } from '../sabitler.ts';
import type { Ncr, Vir } from '../tipler.ts';
import { kisaKarar } from './yazma.ts';
import { Bolum, useAdimYazimi } from './ortak.tsx';
import type { AdimOzellikleri } from './KayitPenceresi.tsx';

export function KapanisAdimi({ yetki, n, kapat, ikincil }: AdimOzellikleri & { n: Ncr; kapat: () => Promise<unknown>; ikincil: boolean }) {
  const adim = useAdimYazimi();
  return (
    <Bolum baslik="Kapanış" etkin={yetki.kapat} alt={<Rozet ton="uyari">Sırada</Rozet>}>
      <p className="tc-km-soluk">Karar verildi: {kisaKarar(n.mrb)}. Kırmızı bekleyen parti varsa serbest kalacak adet kapatırken sorulur. Kapanan kayıt değişmez; düzeltme yeni kayıtla yapılır.</p>
      {adim.hata}
      {yetki.kapat
        ? <div className="tc-km-u-ayir"><Dugme tur={ikincil ? 'ikincil' : 'birincil'} simge="check" yukleniyor={adim.suruyor} onClick={() => { adim.yaz(kapat); }}>Uygunsuzluğu kapat</Dugme></div>
        : <p className="tc-km-soluk">Kaydı kalite mühendisi kapatır.</p>}
    </Bolum>
  );
}

// Cevabı işlenmiş talep uygunsuzlukla birlikte kapanır; o yazma düştüyse ya da talebin uygunsuzluğu yoksa buradan kapatılır.
export function TalepKapanisi({ yetki, komut, v }: AdimOzellikleri & { v: Vir }) {
  const adim = useAdimYazimi();
  return (
    <Bolum baslik="Müşteri onayı" no={v.no} etkin={yetki.kapat} alt={<Rozet ton="uyari">Kapanış bekliyor</Rozet>}>
      <p className="tc-km-soluk">Müşterinin cevabı: {v.musteriKarari}. Talep hâlâ açık.</p>
      {adim.hata}
      {yetki.kapat && <div className="tc-km-u-ayir"><Dugme tur="birincil" simge="check" yukleniyor={adim.suruyor} onClick={() => { adim.yaz(() => komut.kaydet('vir', { ...v, durum: KAPALI })); }}>Talebi kapat</Dugme></div>}
    </Bolum>
  );
}
