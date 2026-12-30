import { useRef, useState } from 'react';
import type { MuayeneAyrintisi } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { MUAYENE_BELGE_ADLARI } from '#paylasilan/kaynakta-muayene.ts';
import { Dugme, Rozet } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { DosyaHatasi, dosyaYukle } from '../belge-merkezi/disari.ts';
import { kararBelgesiAdresi, useMuayeneKomutu } from './kaynakta-muayene.ts';
import { BELGE_KABUL, dosyaReddi } from './MuayeneBelgeleri.tsx';
import './adim-durumu.css';
import './muayene-belgeleri.css';

type Belgeler = MuayeneAyrintisi['belgeler'];

// Her belge kendi satırından yüklenir; türü ayrıca seçtirilmez. Kararı yazılmış belge kaldırılmaz, yanına doğrusu eklenir.
export function KararBelgeleri({ isEmriId, kararNo, istenen, belgeler, yazildi }: { isEmriId: number; kararNo: number; istenen: readonly string[]; belgeler: Belgeler; yazildi: boolean }) {
  const komut = useMuayeneKomutu(isEmriId);
  const dosya = useRef<HTMLInputElement>(null);
  const [tur, turYaz] = useState<string | null>(null);
  const [oran, oranYaz] = useState<number | null>(null);
  const [hata, hataYaz] = useState<string | null>(null);
  const mesgul = oran !== null || komut.isPending;
  const adlar = [...new Set([...(istenen.length > 0 ? istenen : MUAYENE_BELGE_ADLARI), ...belgeler.map((b) => b.belgeTuru ?? 'Belge')])];
  const yukle = async (d: File | null): Promise<void> => {
    hataYaz(null);
    if (d === null || tur === null) return;
    const red = dosyaReddi(d);
    if (red !== null) { hataYaz(red); return; }
    oranYaz(0);
    try {
      const ozet = await dosyaYukle(new Uint8Array(await d.arrayBuffer()), oranYaz);
      await komut.mutateAsync({ tur: 'belge', kararNo, govde: { ozet, dosyaAdi: d.name, belgeTuru: tur } });
    } catch (e) {
      hataYaz(e instanceof DosyaHatasi ? e.message : hataIletisi(e, 'Belge yüklenemedi; yeniden seçin.'));
    } finally {
      oranYaz(null);
    }
  };
  const kaldir = (ozet: string) => {
    hataYaz(null);
    komut.mutate({ tur: 'belge-kaldir', kararNo, ozet }, { onError: (e) => { hataYaz(hataIletisi(e, 'Belge kaldırılamadı.')); } });
  };
  return (
    <>
      <ul className="tc-mb-liste">
        {adlar.map((ad) => {
          const olan = belgeler.filter((b) => (b.belgeTuru ?? 'Belge') === ad);
          return (
            <li key={ad}>
              <span className="tc-mb-ad"><b>{ad}</b>{olan.length === 0 && istenen.includes(ad) && <Rozet ton="uyari">Eksik</Rozet>}</span>
              <Dugme simge="plus" disabled={mesgul} aria-label={`${ad}: ${olan.length === 0 ? 'belge yükle' : 'bir belge daha ekle'}`} onClick={() => { turYaz(ad); dosya.current?.click(); }}>
                {olan.length === 0 ? 'Belge yükle' : 'Ekle'}
              </Dugme>
              {olan.map((b) => (
                <span key={b.ozet} className="tc-mb-dosya">
                  <a className="tc-mb-bag" href={kararBelgesiAdresi(isEmriId, kararNo, b.ozet)} target="_blank" rel="noreferrer">{b.ad}</a>
                  {!yazildi && <Dugme simge="x" aria-label={`${b.ad} kaldır`} disabled={mesgul} onClick={() => { kaldir(b.ozet); }}>Kaldır</Dugme>}
                </span>
              ))}
            </li>
          );
        })}
      </ul>
      <input ref={dosya} type="file" hidden accept={BELGE_KABUL} aria-label="Belge dosyası" onChange={(e) => { const d = e.target.files?.[0] ?? null; e.target.value = ''; void yukle(d); }} />
      {oran !== null && <span className="tc-ad-yukleme"><progress max={1} value={oran} aria-label="Yükleniyor" />Yükleniyor %{Math.round(oran * 100)}</span>}
      {hata !== null && <p className="tc-ad-uyari tc-ad-uyari-hata" role="alert">{hata}</p>}
    </>
  );
}
