// Bekleme listesi (kart #1310): biten üretim emrinin ürünü, firmanın sevkiyat noktası olmadığı için işe çevrilemeyen fason gönderimi ve
// alınacak malzeme. Planlayıcı "İşe çevir" ile gün, nokta ve yükü verir; iş havuza düşer, kayıt listeden çıkar.
import { useState } from 'react';
import type { Bekleyen, BekleyenKaynagi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, Girdi, OnayPenceresi, Pencere, Rozet, useBildirim } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { miktarMetni, tarihMetni } from './bicim.ts';
import { useBekleyenBol, useBekleyenKaldir } from './veri.ts';

const KAYNAK_ADI: Record<BekleyenKaynagi, string> = { urun: 'Sevke hazır', fason: 'Fasona gidecek', 'fason-donus': 'Fasondan gelecek', alim: 'Satın alınan malzeme', elle: 'Elle iş', siparis: 'Satış kalemi' };
const YON_TURU = { gidis: 'teslimat', gelis: 'alim' } as const;
const OK = { gidis: '↓', gelis: '↑' } as const;

export { bekleyenBasligi } from '#paylasilan/sevkiyat-is.ts';
import { bekleyenBasligi } from '#paylasilan/sevkiyat-is.ts';

// Seçim (3348 a, Hazırla adımı): noktası belli kayıt işaretlenip topluca güne eklenir; satırın tamamı dokunma alanıdır.
export interface BekleyenSecimi { secili: ReadonlySet<number>; degistir: (id: number) => void }

export function BeklemeListesi({ bekleyenler, isYazabilir, iseCevir, secim, baslik = 'Bekleme listesi' }: {
  bekleyenler: readonly Bekleyen[]; isYazabilir: boolean; iseCevir: (b: Bekleyen) => void; secim?: BekleyenSecimi; baslik?: string;
}) {
  const kaldir = useBekleyenKaldir();
  const { bildir } = useBildirim();
  const [kaldirilacak, setKaldirilacak] = useState<Bekleyen | null>(null);
  // Kısmi sevk (261 a): ayrılan adet ayrı kayıt olur, ayrı işe çevrilir.
  const bol = useBekleyenBol();
  const [bolunecek, setBolunecek] = useState<{ b: Bekleyen; adet: string } | null>(null);
  if (bekleyenler.length === 0) return null;
  return (
    <section className="tc-sevkiyat-bekleyen" data-dolu aria-label={baslik}>
      <header>
        <h3>{baslik} <em>{bekleyenler.length} kayıt</em></h3>
      </header>
      <p className="tc-sevkiyat-ince">{secim ? 'Noktası belli olanları seçip güne ekleyin; noktası olmayanda “Nokta seç” formu açar.' : 'Gün, nokta ve yük verilince iş sevkiyat havuzuna düşer.'}</p>
      <ul className="tc-sevkiyat-duraklar">
        {bekleyenler.map((b) => {
          const ayrinti = [
            b.adet === null ? '' : miktarMetni(b.adet, b.birim),
            b.emirNo ?? b.talepNo ?? '',
            b.firmaAd ?? '',
            b.istenenTarih ? `istenen ${tarihMetni(b.istenenTarih)}` : '',
          ].filter(Boolean).join(' · ');
          return (
            <li key={b.id} className="tc-sevkiyat-durak" data-tur={YON_TURU[b.yon]} data-secilebilir={secim && b.noktaId !== null ? true : undefined}
              onClick={secim && b.noktaId !== null ? (e) => { if (!(e.target as HTMLElement).closest('button,input')) secim.degistir(b.id); } : undefined}>
              {secim && isYazabilir ? (
                <input type="checkbox" className="tc-sevkiyat-secim" aria-label={`${bekleyenBasligi(b)} seç`} disabled={b.noktaId === null}
                  checked={secim.secili.has(b.id)} onChange={() => secim.degistir(b.id)} />
              ) : <span className="tc-sevkiyat-durak-no">{OK[b.yon]}</span>}
              <span className="tc-sevkiyat-durak-adi">
                {bekleyenBasligi(b)}
                <em>{ayrinti}</em>
                <span className="tc-sevkiyat-rozetler">
                  <Rozet ton={b.kaynak === 'urun' ? 'tamam' : 'bilgi'}>{KAYNAK_ADI[b.kaynak]}</Rozet>
                  {(b.kaynak !== 'urun' || b.firmaId !== null) && b.noktaId === null && <Rozet ton="uyari">Firmanın sevkiyat noktası yok</Rozet>}
                </span>
              </span>
              {isYazabilir && (
                <span className="tc-sevkiyat-satir">
                  <Dugme simge="plus" onClick={() => iseCevir(b)} title="Gün, nokta ve yükü verip sevkiyat havuzuna ekler">{secim && b.noktaId === null ? 'Nokta seç' : 'İşe çevir'}</Dugme>
                  {(b.kaynak === 'urun' || b.kaynak === 'siparis') && b.adet !== null && (
                    <Dugme simge="layers" onClick={() => setBolunecek({ b, adet: '' })} title="Adedin bir kısmını ayrı kayda ayırır; kısımlar ayrı günlerde gönderilebilir">Böl</Dugme>
                  )}
                  <Dugme simge="x" onClick={() => setKaldirilacak(b)} title="İşe çevirmeden listeden çıkarır (ör. müşteri kendisi aldı)">Kaldır</Dugme>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <Pencere acik={bolunecek !== null} kapat={() => setBolunecek(null)} baslik="Kısmi sevk"
        alt={<><Dugme onClick={() => setBolunecek(null)}>Vazgeç</Dugme><Dugme tur="birincil" yukleniyor={bol.isPending} disabled={!bolunecek?.adet}
          onClick={() => {
            if (!bolunecek) return;
            bol.mutate({ id: bolunecek.b.id, govde: { adet: bolunecek.adet } }, {
              onSuccess: () => { bildir('tamam', `${miktarMetni(bolunecek.adet, bolunecek.b.birim)} ayrı kayda ayrıldı.`); setBolunecek(null); },
              onError: (h) => { bildir('hata', hataIletisi(h, 'Kayıt bölünemedi')); },
            });
          }}>Ayır</Dugme></>}>
        <p><b>{bolunecek ? bekleyenBasligi(bolunecek.b) : ''}</b>: {bolunecek?.b.adet ? miktarMetni(bolunecek.b.adet, bolunecek.b.birim) : ''} içinden ayrılacak kısım ayrı kayıt olur; kalan bu kayıtta bekler.</p>
        <Girdi etiket={`Ayrılacak ${bolunecek?.b.birim?.trim() || 'adet'}`} type="number" min={0} step="any" inputMode="decimal" value={bolunecek?.adet ?? ''}
          onChange={(e) => setBolunecek((x) => (x ? { ...x, adet: e.target.value } : x))} />
      </Pencere>
      <OnayPenceresi acik={kaldirilacak !== null} baslik="Listeden kaldırılsın mı?" onayMetni="Kaldır" tehlikeli yukleniyor={kaldir.isPending}
        vazgec={() => setKaldirilacak(null)}
        onayla={() => {
          if (!kaldirilacak) return;
          kaldir.mutate(kaldirilacak.id, {
            onSuccess: () => { bildir('tamam', 'Kayıt bekleme listesinden kaldırıldı.'); setKaldirilacak(null); },
            onError: (h) => { bildir('hata', hataIletisi(h, 'Kayıt kaldırılamadı')); },
          });
        }}>
        <p><b>{kaldirilacak ? bekleyenBasligi(kaldirilacak) : ''}</b> sevkiyata gitmeden listeden çıkar.</p>
      </OnayPenceresi>
    </section>
  );
}
