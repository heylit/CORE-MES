import { useInRouterContext, useNavigate } from 'react-router-dom';
import { REFAKAT_KOPYA_SAYISI } from '#paylasilan/etiket-sabitleri.ts';
import type { AcilanKart, RefakatPartileriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useDogrudanBasim } from '../etiket-merkezi/disari.ts';
import { useIslem } from './ortak.tsx';

// 2931 a: emre giden teslimde kart sunucuda kendiliğinden açılır (pencere sorulmaz). 4348 a (2944'ü kaldırır, 3337-2 a ile aynı yön):
// bu istekle açılan kart bu cihazın varsayılan yazıcısına iki kopya basılır; baskı Etiket Merkezi'nin ucundan geçer (yetki, defter), başarılı
// baskı kartı Basılacaklar'dan düşürür. Varsayılan yazıcı ya da basma izni yoksa, yazıcı hata verirse kart Basılacaklar'da kalır ve bugünkü
// bildirim çıkar: düğme Etiket Merkezi'ni o kart seçili açar. Etiket Merkezi'ni göremeyene düğme gösterilmez. Kart okunamazsa sessiz kalınmaz.
export type KartTeslimi = { uretimEmriId: number | null; partiId: number | null; malzemeId: number; acilanKartlar?: readonly AcilanKart[] | undefined };

// Bu sayfada kendiliğinden basılan kartlar. Tekrar korumalı istek yinelenince sunucu aynı cevabı (aynı açılan kartı) yeniden verir;
// kart ikinci kez basılmaz (Risk n3). Elle basım (Etiket Merkezi, Basılacaklar) bu kümeye bakmaz.
const kendiliginden = new Set<number>();

// Açılan kartları bu cihazın varsayılan yazıcısına gönderir; gönderilen kartların sayısını döner (yazıcı yoksa 0, kart Basılacaklar'da kalır).
export function useAcilanKartBasimi(): { yazici: string | null; bas: (kartlar: readonly AcilanKart[]) => number } {
  const basim = useDogrudanBasim('refakat-partisi');
  return {
    yazici: basim.yazici?.yaziciAd ?? null,
    bas: (kartlar) => {
      if (basim.yazici === null) return 0;
      const yeni = [...new Set(kartlar.map((k) => k.id))].filter((id) => !kendiliginden.has(id));
      for (const id of yeni) kendiliginden.add(id);
      if (yeni.length > 0) basim.bas(yeni);
      return yeni.length;
    },
  };
}
// Testler aynı modülü paylaşır; küme her testte boş başlar.
export function kendiligindenBasilanlariSifirla(): void { kendiliginden.clear(); }
type Kart = RefakatPartileriCevabi['partiler'][number];

const kartlariOku = (uretimEmriId: number): Promise<Kart[]> =>
  api.get<RefakatPartileriCevabi>(`/stok/uretim-emirleri/${uretimEmriId}/refakat-partileri`).then((c) => c.partiler);
const kullanilir = (k: Kart): boolean => k.durum === 'acik' && k.birlestigi === null;

// Etiket Merkezi'ni göremeyene kâğıdı kimin bastığı rol adıyla söylenir (sayfa izni yerleşik rollerden Depo ve Vardiya Sorumlusu'nda).
const YETKILI_BASAR = 'kâğıdı Depo ya da Vardiya Sorumlusu basar.';
// gidiyor: teslimi gönderen söyler; geliyor: teslimi isteyen (istasyondan alan) söyler.
export type KartYonu = 'gidiyor' | 'geliyor';

function useKartIletisi(): { soyle: (kartlar: readonly AcilanKart[], acildi: boolean, yon: KartYonu) => void; okunamadi: () => void } {
  const { bildir } = useBildirim();
  const basim = useAcilanKartBasimi();
  // Üst çubuk ve sepet satırı yönlendiricisiz de çizilir (kabuk dışı görünüm, testler); orada düğme yoktur. Bir bileşen ömrü boyunca
  // yönlendiricinin içine girip çıkmadığından kanca sırası değişmez.
  const git = useInRouterContext() ? useNavigate() : null;
  const merkez = useIslem('sayfa.etiket-merkezi');
  const basan = merkez ? "kâğıdı Etiket Merkezi'nden basın." : YETKILI_BASAR;
  return {
    // Çok parçalı teslimde kartlar tek iletide söylenir; düğme hepsini seçili açar.
    soyle: (kartlar, acildi, yon) => {
      if (kartlar.length === 0) return;
      const ad = kartlar.length === 1 ? `Refakat kartı ${kartlar[0]!.etiket}` : `Refakat kartları ${kartlar.map((k) => k.etiket).join(', ')}`;
      // Yalnız bu istekle açılan kart basılır; yinelemede (aynı kart) ikinci baskı gitmez ve ileti baskıyı yeniden söylemez.
      const giden = acildi ? basim.bas(kartlar) : 0;
      // 4348 A1: kart reçete dışı lotla açıldıysa (Uyarır) uyarı iletinin başında durur; uzun kalır, iz sunucuda yazılmıştır.
      const uyari = kartlar.flatMap((k) => (k.uyari === undefined ? [] : [k.uyari])).join(' ');
      const on = uyari === '' ? '' : `${uyari} `;
      const sure = uyari === '' ? {} : { sure: 10_000 };
      if (giden > 0) {
        bildir(uyari === '' ? 'bilgi' : 'uyari', `${on}${ad} açıldı ve bu teslimle ${yon}; ${String(REFAKAT_KOPYA_SAYISI)} kopya yazıcıya gönderildi (${basim.yazici ?? ''}).`, sure);
        return;
      }
      if (acildi && basim.yazici !== null) { if (uyari !== '') bildir('uyari', `${on}${ad} bu teslimle ${yon}.`, sure); return; }
      bildir(uyari === '' ? 'bilgi' : 'uyari', `${on}${ad} ${acildi ? 'açıldı ve ' : ''}bu teslimle ${yon}; ${basan}`,
        merkez && git !== null ? { eylem: { etiket: 'Etiketlere git', yap: () => { void git(`/etiket-merkezi?tur=refakat-partisi&id=${kartlar.map((k) => k.id).join(',')}`); } } } : undefined);
    },
    okunamadi: () => bildir('hata', `Refakat kartı okunamadı; ${merkez ? "kâğıdı Etiket Merkezi'nin bekleyenlerinden basın." : YETKILI_BASAR}`),
  };
}

// Depo teslimi: emrin o lottaki açık kartı (lotsuzda aynı malzemenin istisna kartı) teslimle gider; bu teslimle açıldıysa (cevaptaki
// acilanKartlar) basılır, önceden açılmış kart basılmaz.
export function useKartBildirimi(): (t: KartTeslimi) => Promise<void> {
  const ileti = useKartIletisi();
  return async (t) => {
    if (t.uretimEmriId === null) return;
    const kartlar = await kartlariOku(t.uretimEmriId).catch(() => null);
    if (kartlar === null) { ileti.okunamadi(); return; }
    const kart = kartlar.find((p) => kullanilir(p) && (t.partiId === null ? p.partiId === null && p.malzemeId === t.malzemeId : p.partiId === t.partiId));
    const acilan = (t.acilanKartlar ?? []).find((a) => kart !== undefined && a.id === kart.id);
    if (kart) ileti.soyle([{ id: kart.id, etiket: kart.etiket, ...(acilan?.uyari === undefined ? {} : { uyari: acilan.uyari }) }], acilan !== undefined, 'gidiyor');
  };
}

// İstasyondan alma ve emirli gönderim: lotu sunucu seçer ve kart çoğu kez zaten vardır (malzeme kartıyla gelmiştir). Yalnız bu istekle
// açılan kart söylenir; sunucu onu cevapta verir (yalnız kimlik ve etiket), bu yüzden stok okuması olmayan operatöre de söylenir.
export function useAcilanKartBildirimi(yon: KartYonu): (kartlar: readonly AcilanKart[] | undefined) => void {
  const ileti = useKartIletisi();
  return (kartlar) => { ileti.soyle(kartlar ?? [], true, yon); };
}
