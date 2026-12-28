import { createContext, useContext, useState } from 'react';
import type { IstasyonSepetiSatiri, UretimEtiketiCevabi, UretimEtiketiGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Girdi, useBildirim } from '../../ortak/arayuz/index.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { basilmadiMetni, useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { korumaliPost, useIzleyenGirdi, useStokKomutu } from './ortak.tsx';
import { adetGirdisi, adetMetni, adetSayisi, kutuAdi, stokMiktari } from './parca-adedi.ts';

// 4570: sonraki adımı aynı istasyonda ya da fason olan üretim satırı teslim edilmez ama etiketlenir. Etiket teslim açmaz, sepet aynı kalır;
// adet satırın etiketsiz kalanıyla sınırlıdır (varsayılan tamamı). Kalan sıfırsa "Yeniden bas" son etiketi aynı kayıtla yeniden basar.
// Baskı bu cihazın teslim etiketi yazıcısıyla Etiket Merkezi'nden geçer (yetki ve defter orada); yazıcı yoksa ya da baskı düşerse kayıt
// yine yazılmıştır ve Basılacaklar'da bekler (4652 D2); ileti bunu söyler.
export const ETIKET_BASILAMADI = 'Etiket basılamadı; sepetteki satırdan yeniden basın.';
// 4652 D2: yazıcısız cihazda açılan etiket Etiket Merkezi > Basılacaklar'da bekler; satırdaki Yeniden bas da kalır.
export const BASILACAKLARDA = "Etiket Basılacaklar'da bekliyor; satırdan da yeniden basabilirsiniz.";
// Satır başka yerde (terminalin Etiketler penceresi) çizilince yeniden basma yolu oranın diliyle söylenir.
export const EtiketBasilamadiMetni = createContext(ETIKET_BASILAMADI);

// Etiket serbest satıra basılır; şartlı parçanın satırında eylem yoktur.
export const teslimsizEtiketlenir = (x: IstasyonSepetiSatiri): boolean =>
  x.koken === 'uretim' && x.kaliteDurumu === undefined && (x.sonrakiYok === 'ayni-istasyon' || x.sonrakiYok === 'fason') && Number(x.miktar) > 0;

const binde = (m: string): number => Math.round(Number(m) * 1000);
const metin = (b: number): string => (b / 1000).toFixed(3);

export function etiketDurumu(x: Pick<IstasyonSepetiSatiri, 'miktar' | 'etiketlenen'>): { etiketli: number; toplam: number; etiketsiz: string; fazla: string | null } {
  const etiketli = binde(x.etiketlenen ?? '0');
  const toplam = binde(x.miktar);
  return { etiketli, toplam, etiketsiz: metin(Math.max(0, toplam - etiketli)), fazla: etiketli > toplam ? metin(etiketli - toplam) : null };
}

// 5415: fasona bırakmanın açtığı etiketleri basar; `on` bırakmanın iletisidir, tek bildirimde söylenir.
export function useBirakmaEtiketi(): (etiketler: readonly { id: number; no: string }[], on: string) => void {
  const basim = useDogrudanBasim('uretim-etiketi', { sessiz: true });
  const { bildir, kaldir } = useBildirim();
  return (etiketler, on) => {
    if (etiketler.length === 0) { bildir('tamam', on); return; }
    const nolar = etiketler.map((e) => e.no).join(', ');
    if (basim.yazici === null) {
      bildir('uyari', `${on} Etiket (${nolar}) Basılacaklar'da bekliyor (${basim.eksik === 'yetki' ? 'basma izni yok' : 'bu cihazda yazıcı seçili değil'}).`);
      return;
    }
    const gidiyor = bildir('bilgi', `${on} Etiket yazıcıya gönderiliyor · ${nolar}`);
    void basim.gonder(etiketler.map((e) => e.id)).then((s) => {
      kaldir(gidiyor);
      if (s.durum === 'gitti') bildir('tamam', `${on} Etiket basıldı · ${nolar}`);
      else bildir('hata', `${on} ${basilmadiMetni(`Etiket (${nolar})`, s)}`);
    });
  };
}

// yalnizYeniden (5415): etiketi bırakma basar; burada yalnız basılmış etiket yeniden basılır.
export function UretimEtiketiEylemi({ istasyonId, x, kilitli = false, yalnizYeniden = false }: { istasyonId: number; x: IstasyonSepetiSatiri; kilitli?: boolean; yalnizYeniden?: boolean }) {
  const { bildir } = useBildirim();
  const basim = useDogrudanBasim('uretim-etiketi', { sessiz: true });
  const basilamadi = useContext(EtiketBasilamadiMetni);
  const durum = etiketDurumu(x);
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const [adet, setAdet, adediBirak] = useIzleyenGirdi(adetGirdisi(durum.etiketsiz, x));
  const etiketsizVar = binde(durum.etiketsiz) > 0;
  const girilen = adet.trim() === '' ? null : stokMiktari(adet, durum.etiketsiz, x);
  const sinirDisi = girilen !== null && (!(Number(girilen) > 0) || binde(girilen) > binde(durum.etiketsiz));
  const bas = (c: UretimEtiketiCevabi) => {
    if (basim.yazici === null) {
      bildir('uyari', `Etiket kaydedildi · ${c.etiket.no}; ${basim.eksik === 'yetki' ? 'basma izni yok' : 'bu cihazda yazıcı seçili değil'}. ${BASILACAKLARDA}`);
      return;
    }
    basim.bas([c.etiket.id], (gitti) => bildir(gitti ? 'tamam' : 'hata', gitti ? `Etiket basıldı · ${c.etiket.no}` : `${c.etiket.no}: ${basilamadi}`));
  };
  const komut = useStokKomutu(async (g: UretimEtiketiGovdesi) => {
    const c = await korumaliPost<UretimEtiketiCevabi>('/stok/uretim-etiketleri', g);
    bas(c);
    return c;
  }, null, () => { setKimlik(yeniIstekKimligi()); adediBirak(); });
  const anahtar = { istasyonId, malzemeId: x.malzemeId, partiId: x.partiId, statuId: x.statuId, uretimEmriId: x.uretimEmriId! };
  if (x.uretimEmriId === null) return null;
  const etiketTikla = () => komut.komut.mutate({
    ...anahtar, kaynakKimligi: kimlik, ...(girilen !== null && binde(girilen) !== binde(durum.etiketsiz) ? { miktar: girilen } : {}),
  });
  const yenidenTikla = () => komut.komut.mutate({ ...anahtar, kaynakKimligi: kimlik, yeniden: true });
  return (
    <div className="tc-stok-dugmeler tc-stok-eylem-sar">
      {durum.etiketli > 0 && (
        <span className="tc-stok-etiketli" role="status">
          Etiketli {adetSayisi(metin(Math.min(durum.etiketli, durum.toplam)), x)} / {adetMetni(x.miktar, x)}{durum.fazla ? ` · etiketi fazla ${adetMetni(durum.fazla, x)}` : ''}
        </span>
      )}
      {etiketsizVar && !yalnizYeniden && (
        <>
          <Girdi etiket={kutuAdi('Etiketlenecek', x)} inputMode="decimal"
            {...(x.sonrakiYok === 'fason' ? { ipucu: 'Fasona gidecek parçanın etiketi; teslim açılmaz.' } : {})} value={adet} onChange={(o) => setAdet(o.target.value)}
            {...(sinirDisi ? { hata: Number(girilen) > 0 ? `En çok ${adetMetni(durum.etiketsiz, x)}.` : `Sıfırdan büyük olmalı; en çok ${adetMetni(durum.etiketsiz, x)}.` } : {})} />
          <Dugme tur="birincil" simge="tag" disabled={kilitli || adet.trim() === '' || sinirDisi} yukleniyor={komut.komut.isPending} onClick={etiketTikla}>Etiket bas</Dugme>
        </>
      )}
      {(!etiketsizVar || yalnizYeniden) && x.sonEtiketId !== undefined && (
        <Dugme tur="ikincil" simge="tag" disabled={kilitli} yukleniyor={komut.komut.isPending} onClick={yenidenTikla}>Yeniden bas</Dugme>
      )}
      {komut.onayPenceresi}
    </div>
  );
}
