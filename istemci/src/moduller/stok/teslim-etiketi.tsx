import { useState } from 'react';
import { useInRouterContext } from 'react-router-dom';
import type { AcilanKart, Teslim, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { basilmadiMetni, useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { useIslem } from './ortak.tsx';
import { usePaneldenGit } from './panelden-git.ts';

// 4404 (kart a ve 15:18Z notu): "Etiket bas ve teslim et" teslimi açar ve açılan teslimin malzeme etiketini bu cihazın varsayılan
// yazıcısına basar (4348 A3 kalıbı: baskı Etiket Merkezi'nin ucundan geçer, yetki ve defter orada). Teslim parti parti bölündüyse her
// teslim ayrı etikettir. Yazıcı ya da basma izni yoksa teslim yine açılır; etiket Basılacaklar'da bekler ve ileti bunu söyler.
// Tekrar korumalı istek yinelenince sunucu aynı teslimi döner: ikinci baskı gitmez (kart-bildirimi.tsx'teki küme gibi).
const kendiliginden = new Set<number>();
// Testler aynı modülü paylaşır; küme her testte boş başlar.
export function basilanTeslimleriSifirla(): void { kendiliginden.clear(); }

export const cevaptakiTeslimler = (c: Pick<TeslimCevabi, 'teslim' | 'ekTeslimler'>): Teslim[] => [c.teslim, ...(c.ekTeslimler ?? [])];

const BEKLIYOR = "etiket Basılacaklar'da";
const binde = (m: string): number => Math.round(Number(m) * 1000);
const tamamiEtiketli = (t: Teslim): boolean => (t.uretimEtiketleri ?? []).reduce((s, e) => s + binde(e.miktar), 0) >= binde(t.miktar);

// Döner: teslimleri bas ve tek bildirimi ver. Bildirim 360 genişlikte kısa kalır (Arayüz tur 3). Toplu gönderim kendi sayısını `on`,
// kalan satırları `son` ile aynı iletiye ekler; `hata` iletiyi hata tonunda verir.
export type TeslimEtiketiIletisi = { on?: string; son?: string; hata?: boolean };
export function useTeslimEtiketi(): (teslimler: readonly Teslim[], ileti?: TeslimEtiketiIletisi) => void {
  const basim = useDogrudanBasim('teslim', { sessiz: true });
  // 4706: üretim lotunun ilk çıkışında kâğıt lotun malzeme kartıdır; teslim etiketi ayrıca basılmaz.
  const kartBasimi = useDogrudanBasim('malzeme-karti', { sessiz: true });
  const { bildir, kaldir } = useBildirim();
  const git = useInRouterContext() ? usePaneldenGit() : null;
  const merkez = useIslem('sayfa.etiket-merkezi');
  return (teslimler, { on = '', son = '', hata = false } = {}) => {
    const metin = (govde: string) => [on, govde, son].filter((m) => m !== '').join(' ');
    if (teslimler.length === 0) { if (on !== '' || son !== '') bildir(hata ? 'hata' : 'tamam', metin('')); return; }
    const nolar = teslimler.map((t) => t.no).join(', ');
    // Çekme ve bırakma teslimi hemen kapatır; gönderim yolda açar.
    const ad = teslimler.every((t) => t.durum !== 'yolda') ? 'Teslim kaydedildi' : 'Teslim açıldı';
    // 4570: tamamı teslimsiz üretim etiketiyle etiketli teslim yeniden basılmaz; ileti var olan etiketi söyler. Kısmen etiketlinin
    // etiketi yalnız etiketsiz kısmın adedini taşır (sunucu).
    const etiketli = teslimler.filter(tamamiEtiketli);
    const kalan = teslimler.filter((t) => !tamamiEtiketli(t));
    const basilacak = kalan.filter((t) => t.malzemeKarti === undefined);
    const kartlar = kalan.flatMap((t) => (t.malzemeKarti === undefined ? [] : [{ ...t.malzemeKarti, teslimId: t.id }]));
    const kartBasilacak = kartlar.filter((k) => !k.basili);
    if (basilacak.length === 0 && kartBasilacak.length === 0) {
      const etiketNolari = tekil(etiketli.flatMap((t) => (t.uretimEtiketleri ?? []).map((e) => e.no)));
      const olan = [etiketNolari === '' ? null : `etiketi basılı (${etiketNolari})`, kartlar.length === 0 ? null : `malzeme kartı basılı (${tekil(kartlar.map((k) => k.lotNo))})`];
      bildir(hata ? 'hata' : 'tamam', metin(`${ad} · ${nolar}; ${olan.filter((v) => v !== null).join(', ')}, yeni etiket gerekmez.`));
      return;
    }
    if (basim.yazici !== null) {
      const yeni = [...new Set(basilacak.map((t) => t.id))].filter((id) => !kendiliginden.has(id));
      const yeniKart = kartBasilacak.filter((k) => !kendiliginden.has(k.teslimId));
      for (const id of [...yeni, ...yeniKart.map((k) => k.teslimId)]) kendiliginden.add(id);
      const kartYazisi = yeniKart.length === 0 ? '' : ` · malzeme kartı ${tekil(yeniKart.map((k) => k.lotNo))}`;
      if (yeni.length + yeniKart.length === 0) { bildir(hata ? 'hata' : 'tamam', metin(`${ad} · ${nolar}`)); return; }
      // 4891: kayıt hemen söylenir, "basıldı" ancak yazıcı cevap verince.
      const gidiyor = bildir(hata ? 'hata' : 'bilgi', metin(`${ad} · ${nolar}; etiket yazıcıya gönderiliyor.`));
      void Promise.all([
        yeni.length === 0 ? null : basim.gonder(yeni), yeniKart.length === 0 ? null : kartBasimi.gonder(yeniKart.map((k) => k.id)),
      ]).then(([t, k]) => {
        kaldir(gidiyor);
        // Kesin gitmeyen teslim yeniden denenebilir; belirsiz olan ikinci kâğıt çıkarmasın diye kümede kalır.
        if (t?.durum === 'gitmedi') for (const id of yeni) kendiliginden.delete(id);
        if (k?.durum === 'gitmedi') for (const x of yeniKart) kendiliginden.delete(x.teslimId);
        const sorunlar = [
          t === null || t.durum === 'gitti' ? null : basilmadiMetni('Etiket', t, basilacak.some((x) => yeni.includes(x.id) && listelenir(x))),
          k === null || k.durum === 'gitti' ? null : basilmadiMetni(`Malzeme kartı (${tekil(yeniKart.map((x) => x.lotNo))})`, k),
        ].filter((s) => s !== null);
        if (sorunlar.length === 0) bildir(hata ? 'hata' : 'tamam', metin(`Etiket basıldı · ${nolar}${kartYazisi}`));
        else bildir('hata', `${sorunlar.join(' ')} ${metin(`${ad} · ${nolar}.`)}`);
      });
      return;
    }
    // Hemen kapanan teslimde (çekme, bırakma) etiket yalnız yazıcı varsa çıkar; yoksa ileti ekranın kendi iletisidir. Lotun kartı ise
    // teslim kapansa da Basılacaklar'dadır.
    if (ad === 'Teslim kaydedildi' && kartBasilacak.length === 0) { bildir(hata ? 'hata' : 'tamam', on !== '' || son !== '' ? metin('') : `${ad} · ${nolar}`); return; }
    const bekler = kartBasilacak.length > 0 || basilacak.some(listelenir);
    const ne = kartBasilacak.length === 0 ? null : `malzeme kartı (${tekil(kartBasilacak.map((k) => k.lotNo))}) Basılacaklar'da`;
    bildir(hata ? 'hata' : 'uyari', metin(`${ad} · ${nolar}; ${ne ?? (bekler ? BEKLIYOR : 'etiket basılamadı')} (${eksikNedeni(basim.eksik)}).`),
      bekler && merkez && git !== null
        ? { eylem: { etiket: 'Etiketlere git', yap: () => git(basilacaklarAdresi(basilacak.map((t) => t.id), kartBasilacak.map((k) => k.id))) } }
        : undefined);
  };
}

// Basılacaklar istasyona ve depoya giden, yoldaki teslimi listeler; sevk ve fasonu listelemez. Cevap hedefin türünü taşımaz: istasyon
// değilse "Basılacaklar'da" denmez, yanlış yere yollanmasın.
const listelenir = (t: Teslim): boolean => t.durum === 'yolda' && t.hedef.istasyonId !== null;
const tekil = (nolar: readonly string[]): string => [...new Set(nolar)].join(', ');
const eksikNedeni = (eksik: 'yetki' | 'yazici' | null): string => (eksik === 'yetki' ? 'basma izni yok' : 'bu cihazda yazıcı seçili değil');
// Etiket Merkezi tek türde seçim açar; iki tür birlikte bekliyorsa Basılacaklar listesi açılır.
const basilacaklarAdresi = (teslimler: readonly number[], kartlar: readonly number[]): string =>
  (kartlar.length === 0 ? `/etiket-merkezi?tur=teslim&id=${teslimler.join(',')}` : teslimler.length === 0 ? malzemeKartiAdresi(kartlar) : '/etiket-merkezi');
export const malzemeKartiAdresi = (idler: readonly number[]): string => `/etiket-merkezi?tur=malzeme-karti&id=${idler.join(',')}`;

// 4706: teslim açmadan doğan üretim lotlarının (hazırlığın bitişi, kişiye teslim) malzeme kartını basar. Numarasız refakat kaydının
// kâğıdı kendiliğinden basılmaz.
export function useMalzemeKartiBasimi(): (kartlar: readonly AcilanKart[] | undefined, on: string) => void {
  const basim = useDogrudanBasim('malzeme-karti', { sessiz: true });
  const { bildir, kaldir } = useBildirim();
  const git = useInRouterContext() ? usePaneldenGit() : null;
  const merkez = useIslem('sayfa.etiket-merkezi');
  return (kartlar, on) => {
    const lotlar = (kartlar ?? []).filter((k) => k.uretimLotu === true);
    if (lotlar.length === 0) { bildir('tamam', on); return; }
    const nolar = tekil(lotlar.map((k) => k.etiket));
    if (basim.yazici !== null) {
      const gidiyor = bildir('bilgi', `${on} Malzeme kartı yazıcıya gönderiliyor · ${nolar}`);
      void basim.gonder(lotlar.map((k) => k.id)).then((s) => {
        kaldir(gidiyor);
        if (s.durum === 'gitti') bildir('tamam', `${on} Malzeme kartı basıldı · ${nolar}`);
        else bildir('hata', `${on} ${basilmadiMetni(`Malzeme kartı (${nolar})`, s)}`);
      });
      return;
    }
    bildir('uyari', `${on} Malzeme kartı (${nolar}) Basılacaklar'da (${eksikNedeni(basim.eksik)}).`,
      merkez && git !== null ? { eylem: { etiket: 'Etiketlere git', yap: () => git(malzemeKartiAdresi(lotlar.map((k) => k.id))) } } : undefined);
  };
}

// 4706: kartı açık pencerede basan işlem (lotu böl, birleştir) sonucu pencerenin içinde yazar; bildirim telefonda pencerenin yazısını örter.
export function useKartDurumu(): { bas: (idler: readonly number[]) => void; metin: (sayi: 'Kart' | 'İki kart') => string } {
  const basim = useDogrudanBasim('malzeme-karti', { sessiz: true });
  const [basildi, setBasildi] = useState<boolean | null>(null);
  return {
    bas: (idler) => { basim.bas([...idler], setBasildi); },
    metin: (sayi) => {
      if (basim.yazici === null) return `${sayi} Basılacaklar'da (${eksikNedeni(basim.eksik)}).`;
      if (basildi === null) return `${sayi} yazıcıya gönderiliyor.`;
      return basildi ? `${sayi} basıldı: ${basim.yazici.yaziciAd}.` : `${sayi} basılamadı; Basılacaklar'da bekliyor.`;
    },
  };
}
