// Onaylı siparişte adet değişince sunucu yazmadan önce etkiyi döner. Kanca onu gösterir, onaylanırsa aynı isteği görülen etkinin
// özetiyle yeniden yollar; arada karar değiştiyse sunucu yeniden döner ve yeni hâliyle yeniden sorulur.
import { useState, type ReactNode } from 'react';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { AdetEtkisi } from '#paylasilan/sozlesme/siparisler.ts';
import { OnayPenceresi } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';

export function adetEtkisiOku(hata: unknown): AdetEtkisi | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  return (hata.govde.ayrinti as { adetEtkisi?: AdetEtkisi } | null | undefined)?.adetEtkisi ?? null;
}

type Kalem = AdetEtkisi['kalemler'][number];
type Emir = Kalem['emirler'][number];
const sayi = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 3 });

export function emirEtkisiMetni(e: Emir): string {
  if (e.islem === 'yeni') return `${sayi(e.yeni)} adetlik yeni ${EMIR_TURU_ADLARI[e.tur]} emri açılır${e.rota === null ? '.' : `. Rota: ${e.rota}.`}`;
  if (e.islem === 'iptal') return `${e.eski === null ? '' : `${sayi(e.eski)} adetlik `}emir iptal olur.`;
  return `${e.eski === null ? '' : `${sayi(e.eski)} yerine `}${sayi(e.yeni)} adet olur.`;
}

function KalemEtkisi({ k }: { k: Kalem }) {
  const birim = k.birim ?? 'adet';
  return (
    <li className="tc-sp-etki-kalem" aria-label={`Kalem ${String(k.sira)}`}>
      <div className="tc-sp-etki-ad">
        <strong>{`Kalem ${String(k.sira)}`}</strong>
        <span className="tc-sp-soluk">{[k.malzemeKodu, k.malzemeAdi].filter((x) => x !== null && x !== '').join(' · ')}</span>
      </div>
      <p className="tc-sp-etki-adet">
        {`${sayi(k.eski)} yerine `}<strong>{`${sayi(k.yeni)} ${birim}`}</strong>
        {k.sevkEdilen > 0 && <span className="tc-sp-soluk">{` · sevk edilen ${sayi(k.sevkEdilen)}`}</span>}
      </p>
      {k.emirler.length > 0 && (
        <ul className="tc-sp-etki-liste">
          {k.emirler.map((e, i) => (
            <li key={e.no ?? `yeni-${String(i)}`}>{e.no !== null && <span className="tc-sp-mono">{`${e.no} `}</span>}{e.islem === 'iptal' ? <strong className="tc-sp-etki-iptal">{emirEtkisiMetni(e)}</strong> : emirEtkisiMetni(e)}</li>
          ))}
        </ul>
      )}
      {k.emirler.length === 0 && k.notlar.length === 0 && <p className="tc-sp-ipucu">Üretim emirleri değişmez.</p>}
      {k.notlar.length > 0 && <ul className="tc-sp-etki-liste tc-sp-etki-notlar">{k.notlar.map((n) => <li key={n}>{n}</li>)}</ul>}
    </li>
  );
}

interface Soru { etki: AdetEtkisi; yenilendi: boolean; cevapla: (onaylandi: boolean) => void }

// sor: isteği yollar; vazgeçilirse null döner ve hiçbir şey yazılmamıştır, başka hata olduğu gibi yükselir.
export function useAdetOnayi(): { sor: <T>(gonder: (adetOnayi?: string) => Promise<T>) => Promise<T | null>; pencere: ReactNode } {
  const [soru, soruYaz] = useState<Soru | null>(null);
  const onayAl = (etki: AdetEtkisi, yenilendi: boolean) => new Promise<boolean>((coz) => {
    soruYaz({ etki, yenilendi, cevapla: (onaylandi) => { soruYaz(null); coz(onaylandi); } });
  });
  const sor = async <T,>(gonder: (adetOnayi?: string) => Promise<T>): Promise<T | null> => {
    let onay: string | undefined;
    for (;;) {
      try {
        return await gonder(onay);
      } catch (h) {
        const etki = adetEtkisiOku(h);
        if (etki === null) throw h;
        if (!await onayAl(etki, onay !== undefined)) return null;
        onay = etki.ozet;
      }
    }
  };
  const pencere = soru === null ? null : (
    <OnayPenceresi acik baslik="Sipariş adedi değişiyor" onayMetni="Onayla ve kaydet" onayla={() => { soru.cevapla(true); }} vazgec={() => { soru.cevapla(false); }}>
      <div className="tc-sp-etki">
        {soru.yenilendi && <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">Siz bakarken üretim ya da sevk değişti; aşağıdaki yeni hâlidir.</p>}
        <p className="tc-sp-ipucu">Onaylarsanız aşağıdakiler olur. Vazgeçerseniz hiçbir şey kaydedilmez.</p>
        <ul className="tc-sp-etki-kalemler">{soru.etki.kalemler.map((k) => <KalemEtkisi key={k.satirId} k={k} />)}</ul>
        {soru.etki.uyarilar.map((u) => <p key={u} className="tc-sp-bildirim tc-sp-bildirim-uyari">{u}</p>)}
      </div>
    </OnayPenceresi>
  );
  return { sor, pencere };
}
