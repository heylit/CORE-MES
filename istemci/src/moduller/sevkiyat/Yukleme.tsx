// Sevkiyat · Yükleme (4085 a): depo çalışanının tek yeri. Liste terminalin Yükle sekmesiyle aynıdır (useYukDuraklari: bugünün
// onaylı planı, durak durak); talep, plan ve onay düğmeleri bu ekranda yoktur. Gelen (alım, dönüş) kalemin kabulü Stok'tadır.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, Kart, Pencere, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { irsaliyeMetni } from './duraklar.ts';
import { listeRozeti } from './kontrol-listesi.ts';
import { CikisOnayi, DurakBitir, DurakKalemleri, DurakListesiAdimi, useYukDuraklari, type YukDuragi } from './TerminalYukle.tsx';
import './sevkiyat.css';

export interface YukOzeti { durak: number; kalan: number; irsaliye: number }
// Sayaçlar: bitmemiş durak, çıkışı yazılmamış kalem, numarası yazılmamış irsaliye (aynı firmanın malı tek irsaliyedir).
export function yukOzeti(d: readonly YukDuragi[]): YukOzeti {
  return {
    durak: d.filter((x) => !x.bitti).length,
    kalan: d.reduce((t, x) => t + x.bekleyen.length, 0),
    irsaliye: d.reduce((t, x) => t + x.irsaliyeler.filter((i) => i.eksik).length, 0),
  };
}

export function durakDurumu(d: YukDuragi): { ton: 'tamam' | 'uyari' | 'bilgi'; metin: string } {
  if (d.bitti) return { ton: 'tamam', metin: 'Yola hazır' };
  if (d.bekleyen.length > 0) return { ton: 'uyari', metin: `${String(d.cikan)} / ${String(d.toplam)} kalem` };
  if (d.irsaliyeler.some((i) => i.eksik)) return { ton: 'bilgi', metin: 'İrsaliye no eksik' };
  return { ton: 'bilgi', metin: 'Kontrol listesi bekliyor' };
}

type Acik = { durak: YukDuragi; kip: 'kalemler' | 'bitir' | 'liste' } | { durak: YukDuragi; kip: 'cikis'; kalem: TumIsSatiri };

export function Yukleme() {
  const v = useYukDuraklari();
  const islemler = useOturum().data?.islemler ?? [];
  const cikisYazar = islemler.includes('stok.cikis');
  const irsaliyeYazar = islemler.includes('sevkiyat.is-yaz');
  const { bildir } = useBildirim();
  const [acik, acikYaz] = useState<Acik | null>(null);
  const duraklar = v.duraklar ?? [];
  // Açık pencere taze veriyle çizilir: çıkış yazılınca durak yeniden okunur.
  const guncel = acik ? duraklar.find((d) => d.durak.anahtar === acik.durak.durak.anahtar) ?? acik.durak : null;
  const ozet = yukOzeti(duraklar);
  const araclar = [...new Set(duraklar.map((d) => d.arac))];
  const kapat = () => acikYaz(null);
  const tamam = (m: string) => { kapat(); bildir('tamam', m); };

  const govde = !cikisYazar
    ? <DurumKutusu durum="bos" mesaj="Yükleme için depo çıkış yetkisi gerekir." />
    : v.hata ? <DurumKutusu durum="hata" mesaj={v.hata} yenile={v.yenile} />
      : v.yukleniyor || v.duraklar === null ? <DurumKutusu durum="yukleniyor" />
        : v.plansiz ? <DurumKutusu durum="bos" mesaj={v.plansiz} />
          : (
            <>
              <div className="tc-sevkiyat-yk-sayac" aria-label="Yükleme özeti">
                <div><b>{ozet.durak}</b><span>yüklenecek durak</span></div>
                <div><b>{ozet.kalan}</b><span>çıkışı yazılmamış kalem</span></div>
                <div><b>{ozet.irsaliye}</b><span>irsaliye no eksik</span></div>
              </div>
              {araclar.map((arac) => (
                <section key={arac} className="tc-sevkiyat-yk-arac" aria-label={arac}>
                  <h3><Simge ad="truck" />{arac}</h3>
                  <ul>
                    {duraklar.filter((d) => d.arac === arac).map((d) => {
                      const durum = durakDurumu(d);
                      return (
                        <li key={d.durak.anahtar} className="tc-sevkiyat-yk-durak" data-bitti={d.bitti || undefined}>
                          <div className="tc-sevkiyat-yk-satir">
                            <b>{d.sira}. {d.baslik}</b>
                            <Rozet ton={durum.ton}>{durum.metin}</Rozet>
                            {d.liste && d.liste.durum !== 'bekliyor' && <Rozet ton={listeRozeti(d.liste).ton}>{listeRozeti(d.liste).metin}</Rozet>}
                          </div>
                          <div className="tc-sevkiyat-yk-satir">
                            <span className="tc-sevkiyat-ince">{d.irsaliyeler.length > 0 ? `İrsaliye no: ${irsaliyeMetni(d.durak, d.irsaliyeler)}` : `Alım: irsaliye ${irsaliyeMetni(d.durak, [])}`}</span>
                            <span className="tc-sevkiyat-yk-eylem">
                              <Dugme simge="box" onClick={() => acikYaz({ durak: d, kip: 'kalemler' })}>Kalemler</Dugme>
                              {d.liste && d.liste.durum !== 'bekliyor' && <Dugme simge="clipboard-check" onClick={() => acikYaz({ durak: d, kip: 'liste' })}>Kontrol listesi</Dugme>}
                              {!d.bitti && (d.bekleyen[0]
                                ? <Dugme tur="birincil" simge="upload" onClick={() => acikYaz({ durak: d, kip: 'cikis', kalem: d.bekleyen[0]! })}>Yüklendi +1</Dugme>
                                : <Dugme tur="birincil" simge="flag" onClick={() => acikYaz({ durak: d, kip: 'bitir' })}>Durağı bitir</Dugme>)}
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </>
          );

  return (
    <div className="tc-sevkiyat tc-sevkiyat-yk">
      <Kart baslik="Yükleme · bugün" simge="upload" sag={<Link className="tc-sevkiyat-baglanti-yazisi" to="/stok/depo-sevk" title="Gelen kalemin (alım, dönüş) kabulü Stok · Depo sevk ekranındadır">Kabul: Depo sevk</Link>}>
        <p className="tc-sevkiyat-ince">Bugünün onaylı planı durak durak. Kalemin çıkışını yazın, irsaliye no gereken durakta yazın, kontrol listesi varsa doldurup durağı bitirin. Plan ve onay Sevk planındadır.</p>
        {govde}
      </Kart>
      <Pencere acik={guncel !== null} kapat={kapat} tur="yan" baslik={guncel ? `${String(guncel.sira)}. durak · ${guncel.baslik}` : ''}>
        {guncel && acik?.kip === 'kalemler' && (
          <>
            <DurakKalemleri durak={guncel} bildir={(m) => bildir('hata', m)} cikisAc={(k) => acikYaz({ durak: guncel, kip: 'cikis', kalem: k })} />
            {!guncel.bitti && <Dugme simge="flag" onClick={() => acikYaz({ durak: guncel, kip: 'bitir' })}>Durağı bitir</Dugme>}
          </>
        )}
        {guncel && acik?.kip === 'cikis' && <CikisOnayi kalem={acik.kalem} vazgec={kapat} yazildi={tamam} />}
        {guncel && acik?.kip === 'bitir' && <DurakBitir durak={guncel} eksik={0} irsaliyeYazar={irsaliyeYazar} vazgec={kapat} bitti={tamam} />}
        {guncel && acik?.kip === 'liste' && <DurakListesiAdimi durak={guncel} vazgec={kapat} bitti={tamam} />}
      </Pencere>
    </div>
  );
}
