import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BolmeLotOnerisiCevabi, BolmeLotGrubu, BolmeLotOnerisiGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, Girdi, Simge } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { EMIR_KOMUTLARI } from '../../emir-komutlari.ts';
import { sayi } from '../bicim.ts';
import { RR_ANAHTARI } from '../veri.ts';

// 5500 K2: aynı malzemenin ve hâlin birden çok lotu varsa hangi partinin hangi lottan alacağı. Adet sunucunun önerisidir (en eski lot ilk
// partiye); planlamacı değiştirebilir. Tek lotta bölüm hiç çizilmez.
export interface BolmeLotu { lotId: number; lotNo: string; yer: string; bosta: number }
export interface LotGrubu {
  anahtar: string; malzemeId: number; statuId: number | null; kod: string; hal: string; birim: string;
  lotlar: readonly BolmeLotu[]; partiler: readonly { ad: string; sira: number; pay: number; oneri: readonly number[] }[];
}
// Grup başına parti ve lot sırasıyla yazılan adet.
export type LotSecimi = Record<string, string[][]>;
export interface BolmeLotlari { gruplar: readonly LotGrubu[]; secim: LotSecimi; degistir: (s: LotSecimi) => void; sifirlandi: boolean; durum: 'yok' | 'okunuyor' | 'okunamadi' | 'hazir'; engel: string | null; yenile: () => void }

const SAYI = /^\d+([.,]\d{1,3})?$/;
const sayiya = (m: string): number => (m.trim() === '' ? 0 : SAYI.test(m.trim()) ? Number(m.trim().replace(',', '.')) : NaN);
// Üç ondalıklı miktarlar toplanır; kayan nokta artığı eşitliği bozmasın.
const topla = (xs: readonly number[]): number => Math.round(xs.reduce((a, n) => a + n, 0) * 1000) / 1000;
const metne = (g: LotGrubu): string[][] => g.partiler.map((p) => p.oneri.map((n) => (n === 0 ? '' : String(n).replace('.', ','))));
export const lotGrubu = (g: Omit<BolmeLotGrubu, 'partiler'>, partiler: readonly { ad: string; sira: number; pay: string; oneri: readonly string[] }[]): LotGrubu => ({
  anahtar: `${String(g.malzemeId)}|${String(g.statuId)}`, malzemeId: g.malzemeId, statuId: g.statuId, kod: g.kod, hal: g.hal ?? 'hammadde', birim: g.birim ?? '',
  lotlar: g.lotlar.map((l) => ({ ...l, bosta: Number(l.bosta) })), partiler: partiler.map((p) => ({ ...p, pay: Number(p.pay), oneri: p.oneri.map(Number) })),
});
export function lotHatasi(g: LotGrubu, secim: string[][]): string | null {
  for (const [i, p] of g.partiler.entries()) {
    const adetler = (secim[i] ?? []).map(sayiya);
    if (adetler.some((n) => Number.isNaN(n))) return `${p.ad}: adedi sayı olarak yazın.`;
    const t = topla(adetler);
    if (t !== p.pay) return `${p.ad}: lotların toplamı ${sayi(p.pay)} olmalı, ${sayi(t)} yazıldı.`;
  }
  for (const [k, l] of g.lotlar.entries()) {
    const t = topla(secim.map((s) => sayiya(s[k] ?? '')));
    if (t > l.bosta) return `${l.lotNo}: bu lotta ${sayi(l.bosta)} var, ${sayi(t)} yazıldı.`;
  }
  return null;
}
// Komutun parti başına lot alanı; dokunulmayan grup gönderilmez, sunucu önerdiği gibi böler.
export type PartiLotlari = { lotId: number; malzemeId: number; statuId: number | null; adet: string }[];
export function secilenLotlar(x: BolmeLotlari, sira: number): { lotlar?: PartiLotlari } {
  const lotlar = x.gruplar.flatMap((g) => {
    const s = x.secim[g.anahtar], i = g.partiler.findIndex((p) => p.sira === sira);
    return s === undefined || i < 0 ? [] : g.lotlar.flatMap((l, k) => { const n = sayiya(s[i]?.[k] ?? ''); return n > 0 ? [{ lotId: l.lotId, malzemeId: g.malzemeId, statuId: g.statuId, adet: String(n) }] : []; });
  });
  return lotlar.length === 0 ? {} : { lotlar };
}

// Bölme komutunun gövdesiyle öneri ister: sunucu bölmeyi dener ve geri alır. Adet yazılırken her tuşta istek gitmez.
const BEKLEME_MS = 400;
export interface BolmeKomutu { ad: 'emir-bol' | 'emir-partilere-dagit'; govde: Record<string, unknown>; adlar: readonly string[] }
export function useBolmeLotlari(emirId: string, cokLotlu: boolean, komut: BolmeKomutu | null): BolmeLotlari {
  const imza = komut === null || !cokLotlu ? null : JSON.stringify(komut);
  const [oturan, setOturan] = useState<string | null>(null);
  useEffect(() => {
    const z = setTimeout(() => { setOturan(imza); }, BEKLEME_MS);
    return () => { clearTimeout(z); };
  }, [imza]);
  const soru = useQuery({
    queryKey: [...RR_ANAHTARI, 'bolme-lotlari', emirId, oturan] as const,
    enabled: imza !== null && oturan === imza,
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      const k = JSON.parse(oturan!) as BolmeKomutu;
      const { govde } = await EMIR_KOMUTLARI[k.ad]!.hazirla(k.govde);
      const istek = (k.ad === 'emir-bol' ? { bol: govde } : { dagit: govde }) as unknown as BolmeLotOnerisiGovdesi;
      const c = await api.post<BolmeLotOnerisiCevabi>(`/adimli-emirler/${emirId}/bolme-lotlari`, istek, { kayitDegil: true, istekKimligi: yeniIstekKimligi() });
      return c.gruplar.map((g) => lotGrubu(g, g.partiler.map((p) => ({ ...p, ad: k.adlar[p.sira] ?? `Parti ${String(p.sira + 1)}` }))));
    },
  });
  const [yazim, setYazim] = useState<{ imza: string; secim: LotSecimi }>({ imza: '', secim: {} });
  const guncel = imza !== null && oturan === imza;
  const gruplar = guncel ? soru.data ?? [] : [];
  // Parti sayısı, adedi ya da lotun boştaki miktarı değişince elle yazılan lotlar geçersizdir: öneriye dönülür.
  const lotImzasi = JSON.stringify(gruplar.map((g) => [g.anahtar, g.partiler.map((p) => p.pay), g.lotlar.map((l) => [l.lotId, l.bosta])]));
  const secim = yazim.imza === lotImzasi ? yazim.secim : {};
  const okunuyor = imza !== null && (!guncel || soru.isFetching);
  return {
    gruplar, secim, yenile: () => { if (guncel) void soru.refetch(); }, degistir: (s) => { setYazim({ imza: lotImzasi, secim: s }); },
    sifirlandi: gruplar.length > 0 && Object.keys(yazim.secim).length > 0 && yazim.imza !== lotImzasi,
    durum: imza === null ? 'yok' : okunuyor ? 'okunuyor' : soru.isError ? 'okunamadi' : gruplar.length === 0 ? 'yok' : 'hazir',
    // Seçim yapılmışken bölme değişti: yeni öneri görülmeden gönderilirse seçim sessizce düşerdi.
    engel: okunuyor && Object.keys(yazim.secim).length > 0 ? 'Partilerin lotları yeniden hesaplanıyor.' : gruplar.reduce<string | null>((h, g) => h ?? (secim[g.anahtar] === undefined ? null : lotHatasi(g, secim[g.anahtar]!)), null),
  };
}

export function LotTablosu({ grup: g, secim }: { grup: LotGrubu; secim?: string[][] }) {
  const s = secim ?? metne(g);
  return (
    <table className="tc-rr3-sonuc">
      <thead><tr><th scope="col">Parti</th><th scope="col">Alacağı</th><th scope="col">Lot</th></tr></thead>
      <tbody>
        {g.partiler.map((p, i) => (
          <tr key={p.ad}>
            <th scope="row">{p.ad}</th><td data-l="Alacağı">{`${sayi(p.pay)} ${g.birim}`}</td>
            <td data-l="Lot">{g.lotlar.flatMap((l, k) => { const n = sayiya(s[i]?.[k] ?? ''); return n > 0 ? [`${l.lotNo} (${sayi(n)})`] : []; }).join(', ')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function LotDagilimi({ gruplar, secim, degistir, sifirlandi, durum }: BolmeLotlari) {
  const [acik, setAcik] = useState(false);
  if (durum === 'yok') return null;
  const degisti = Object.keys(secim).length > 0;
  return (
    <div className="tc-rr3-ek" role="group" aria-label="Lotlar" aria-busy={durum === 'okunuyor'}>
      <h4>Lotlar</h4>
      <p className="tc-rr3-ipucu">
        {durum === 'okunuyor' ? 'Partilerin alacağı lotlar hesaplanıyor.' : durum === 'okunamadi' ? 'Lotlar okunamadı; bölerseniz en eski lottan başlanır.'
          : degisti ? 'Partilerin alacağı lotları siz seçtiniz.' : 'Aynı parça birden çok lotta. En eski lot ilk partiye önerildi; dokunmazsanız böyle bölünür.'}
      </p>
      <p className="tc-rr3-parti-not" aria-live="polite">{sifirlandi ? 'Partiler ya da lotlar değişti; lotlar öneriye döndü.' : ''}</p>
      {gruplar.map((g) => {
        const s = secim[g.anahtar] ?? metne(g);
        const hata = lotHatasi(g, s);
        const yaz = (i: number, k: number, v: string) => { degistir({ ...secim, [g.anahtar]: s.map((x, a) => (a === i ? x.map((y, b) => (b === k ? v : y)) : x)) }); };
        return (
          <div key={g.anahtar} className="tc-rr3-lotlar" role="group" aria-label={`${g.kod} lotları`}>
            <p className="tc-rr3-lot-baslik"><b>{g.kod}</b> {g.hal}</p>
            {acik ? g.partiler.map((p, i) => (
              <div key={p.ad} className="tc-rr3-parti" data-cok={g.lotlar.length > 2 ? '' : undefined} role="group" aria-label={`${p.ad} lotları`}>
                <span className="tc-rr3-lot-parti"><b>{p.ad}</b><small>{`${sayi(p.pay)} ${g.birim} alacak`}</small></span>
                {g.lotlar.map((l, k) => (
                  <Girdi key={l.lotId} etiket={l.lotNo} aria-label={`${p.ad}, ${l.lotNo}`} inputMode="decimal" value={s[i]?.[k] ?? ''} ipucu={`${sayi(l.bosta)} var, ${l.yer}`} onChange={(o) => { yaz(i, k, o.target.value); }} />
                ))}
              </div>
            )) : <LotTablosu grup={g} secim={s} />}
            {hata !== null && <p className="tc-rr3-uyari" role="alert"><Simge ad="alert" boyut="k" />{hata}</p>}
          </div>
        );
      })}
      {gruplar.length > 0 && <div className="tc-rr3-satir">
        {!acik && <Dugme simge="edit" onClick={() => { setAcik(true); }}>Lotları değiştir</Dugme>}
        {(acik || degisti) && <Dugme simge="rotate" onClick={() => { degistir({}); setAcik(false); }}>Öneriye dön</Dugme>}
      </div>}
    </div>
  );
}
