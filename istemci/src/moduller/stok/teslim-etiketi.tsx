import { useInRouterContext, useNavigate } from 'react-router-dom';
import type { Teslim, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { useIslem } from './ortak.tsx';

// 4404 (kart a ve 15:18Z notu): "Etiket bas ve teslim et" teslimi açar ve açılan teslimin malzeme etiketini bu cihazın varsayılan
// yazıcısına basar (4348 A3 kalıbı: baskı Etiket Merkezi'nin ucundan geçer, yetki ve defter orada). Teslim parti parti bölündüyse her
// teslim ayrı etikettir. Yazıcı ya da basma izni yoksa teslim yine açılır; etiket Basılacaklar'da bekler ve ileti bunu söyler.
// Tekrar korumalı istek yinelenince sunucu aynı teslimi döner: ikinci baskı gitmez (kart-bildirimi.tsx'teki küme gibi).
const kendiliginden = new Set<number>();
// Testler aynı modülü paylaşır; küme her testte boş başlar.
export function basilanTeslimleriSifirla(): void { kendiliginden.clear(); }

export const cevaptakiTeslimler = (c: Pick<TeslimCevabi, 'teslim' | 'ekTeslimler'>): Teslim[] => [c.teslim, ...(c.ekTeslimler ?? [])];

const BEKLIYOR = "etiket Basılacaklar'da";

// Döner: teslimleri bas ve tek bildirimi ver. Bildirim 360 genişlikte kısa kalır (Arayüz tur 3). Toplu gönderim kendi sayısını `on`,
// kalan satırları `son` ile aynı iletiye ekler; `hata` iletiyi hata tonunda verir.
export type TeslimEtiketiIletisi = { on?: string; son?: string; hata?: boolean };
export function useTeslimEtiketi(): (teslimler: readonly Teslim[], ileti?: TeslimEtiketiIletisi) => void {
  const basim = useDogrudanBasim('teslim', { sessiz: true });
  const { bildir } = useBildirim();
  const git = useInRouterContext() ? useNavigate() : null;
  const merkez = useIslem('sayfa.etiket-merkezi');
  return (teslimler, { on = '', son = '', hata = false } = {}) => {
    const metin = (govde: string) => [on, govde, son].filter((m) => m !== '').join(' ');
    if (teslimler.length === 0) { if (on !== '' || son !== '') bildir(hata ? 'hata' : 'tamam', metin('')); return; }
    const nolar = teslimler.map((t) => t.no).join(', ');
    // Çekme ve bırakma teslimi hemen kapatır; gönderim yolda açar.
    const ad = teslimler.every((t) => t.durum !== 'yolda') ? 'Teslim kaydedildi' : 'Teslim açıldı';
    if (basim.yazici !== null) {
      const yeni = [...new Set(teslimler.map((t) => t.id))].filter((id) => !kendiliginden.has(id));
      for (const id of yeni) kendiliginden.add(id);
      if (yeni.length > 0) basim.bas(yeni);
      bildir(hata ? 'hata' : 'tamam', metin(`${yeni.length > 0 ? 'Etiket basıldı' : ad} · ${nolar}`));
      return;
    }
    // Basılacaklar yalnız istasyona yolda giden teslimi listeler (D2); depoya giden teslimin etiketi orada beklemez.
    // Hemen kapanan teslimde (çekme, bırakma) etiket yalnız yazıcı varsa çıkar; yoksa ileti ekranın kendi iletisidir.
    if (ad === 'Teslim kaydedildi') { bildir(hata ? 'hata' : 'tamam', on !== '' || son !== '' ? metin('') : `${ad} · ${nolar}`); return; }
    const neden = basim.eksik === 'yetki' ? 'basma izni yok' : 'bu cihazda yazıcı seçili değil';
    const bekler = teslimler.some((t) => t.durum === 'yolda' && t.hedef.istasyonId !== null);
    bildir(hata ? 'hata' : 'uyari', metin(`${ad} · ${nolar}; ${bekler ? BEKLIYOR : 'etiket basılamadı'} (${neden}).`),
      bekler && merkez && git !== null
        ? { eylem: { etiket: 'Etiketlere git', yap: () => { void git(`/etiket-merkezi?tur=teslim&id=${teslimler.map((t) => t.id).join(',')}`); } } }
        : undefined);
  };
}
