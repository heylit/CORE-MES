import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { TakimSatiri, Tasinabilir } from '#paylasilan/sozlesme/takimhane.ts';
import { Dugme, Girdi, GrupluSecim, Pencere, useBildirim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { GozSecici } from './Kutuphane.tsx';
import { KONUM_SIMGESI, adetMetni, konumAdi, tasimaAdi, tasimaHedefleri, type TasimaHedefi } from './gosterim.ts';
import './takimhane.css';

// Takım ya da aparat: ikisi de aynı yoldan taşınır, yalnız sözcük değişir (bileme, bakım).
export type TasinanKart = Pick<TakimSatiri, 'kartKimlik' | 'kod' | 'ad' | 'gozler' | 'tasinabilir'> & { aparat: boolean };
// hedef boşsa kişi pencerede seçer.
interface TasimaIstegi { kart: TasinanKart; yer: Tasinabilir; hedef: TasimaHedefi | null }

// Bileme bekleyen, bilemedeki, ara alandaki ve hurdaya ayrılan adet; satırda sıradaki iş ilk düğmedir, ötekiler pencerede seçilir.
export function TasinabilirYerler({ kart, tasi }: { kart: TasinanKart; tasi: ((g: TasimaIstegi) => void) | null }) {
  if (kart.tasinabilir.length === 0) return null;
  return (
    <ul className="tc-tkm-nerede tc-tkm-tasinir" aria-label={kart.aparat ? 'Bakım ve hurda' : 'Bileme ve hurda'}>
      {kart.tasinabilir.map((y) => {
        const [ilk] = tasimaHedefleri(y.yer);
        return (
          <li key={y.konumKimligi}>
            <span className="tc-tkm-nerede-ne">
              <b>{konumAdi(y.yer, kart.aparat)}</b>
              <span className="tc-tkm-soluk">{adetMetni(y.adet)} adet</span>
            </span>
            {tasi && (
              <span className="tc-tkm-satir-eylem">
                <Dugme simge={KONUM_SIMGESI[ilk]} onClick={() => { tasi({ kart, yer: y, hedef: ilk }); }}>{tasimaAdi(ilk, kart.aparat)}</Dugme>
                <Dugme onClick={() => { tasi({ kart, yer: y, hedef: null }); }}>Başka yere</Dugme>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function TasimaPenceresi({ istek, mesgul, kapat, onayla }: {
  istek: TasimaIstegi | null;
  mesgul: boolean;
  kapat: () => void;
  onayla: (g: { adet: number; hedef: TasimaHedefi; goz: number | null }) => void;
}) {
  const [hedef, hedefYaz] = useState<TasimaHedefi | null>(istek?.hedef ?? null);
  const [adet, adetYaz] = useState('');
  // Takım hâlâ bir gözde duruyorsa oraya döner; hiçbir gözde yoksa kişi seçer (göz uydurulmaz).
  const [goz, gozYaz] = useState<number | null>(istek?.kart.gozler[0]?.konumKimligi ?? null);
  if (istek === null) return null;
  const { kart, yer } = istek;
  const sayi = adet === '' ? yer.adet : Number(adet);
  const sebep = !Number.isInteger(sayi) || sayi < 1 || sayi > yer.adet ? `Adet 1 ile ${String(yer.adet)} arasında olmalı.` : hedef === null ? 'Nereye gideceğini seçin.' : hedef === 'raf' && goz === null ? 'Raf gözü seçin.' : null;
  return (
    <Pencere acik kapat={kapat} baslik={`Taşı · ${kart.kod}`} tur="orta" alt={(
      <div className="tc-tkm-eylemler tc-tkm-eylem-sebepli">
        {sebep !== null && <p id="tkm-tasima-sebep" className="tc-tkm-soluk">{sebep}</p>}
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={sebep !== null || mesgul} aria-describedby={sebep === null ? undefined : 'tkm-tasima-sebep'} onClick={() => { if (hedef !== null) onayla({ adet: sayi, hedef, goz: hedef === 'raf' ? goz : null }); }}>Kaydet</Dugme>
      </div>
    )}>
      <div className="tc-tkm-form">
        <p>{kart.ad}: {konumAdi(yer.yer, kart.aparat).toLocaleLowerCase('tr')} {yer.adet} adet.</p>
        <GrupluSecim
          etiket="Nereye" secili={hedef} sec={hedefYaz}
          gruplar={[{ anahtar: 'h', baslik: 'Nereye', secenekler: tasimaHedefleri(yer.yer).map((h) => ({ deger: h, baslik: tasimaAdi(h, kart.aparat), simge: KONUM_SIMGESI[h] })) }]}
        />
        <Girdi etiket="Adet" type="number" inputMode="numeric" min={1} max={yer.adet} value={adet} placeholder={`Tamamı (${String(yer.adet)})`} onChange={(e) => { adetYaz(e.target.value); }} />
        {hedef === 'raf' && <GozSecici kartKimlik={kart.kartKimlik} secili={goz} sec={(konum) => { gozYaz(konum); }} />}
      </div>
    </Pencere>
  );
}

export function useTasima() {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [istek, istekYaz] = useState<(TasimaIstegi & { istekKimligi: string }) | null>(null);
  const kaydet = useMutation({
    mutationFn: (g: { istek: TasimaIstegi & { istekKimligi: string }; adet: number; hedef: TasimaHedefi; goz: number | null }) => api.post('/takimhane/tasima', {
      kartKimlik: g.istek.kart.kartKimlik, konumKimligi: g.istek.yer.konumKimligi, adet: g.adet, hedef: g.hedef, hedefKonumKimligi: g.goz, istekKimligi: g.istek.istekKimligi,
    }, { istekKimligi: g.istek.istekKimligi }),
    onSuccess: (_c, g) => {
      istekYaz(null);
      bildirim.bildir('tamam', `${String(g.adet)} adet: ${tasimaAdi(g.hedef, g.istek.kart.aparat)} kaydedildi.`);
      void istemci.invalidateQueries({ queryKey: ['takimhane'] });
    },
    onError: (h) => { bildirim.bildir('hata', hataIletisi(h, 'Taşınamadı.')); void istemci.invalidateQueries({ queryKey: ['takimhane'] }); },
  });
  return {
    tasi: (g: TasimaIstegi) => { istekYaz({ ...g, istekKimligi: yeniIstekKimligi() }); },
    pencere: (
      <TasimaPenceresi
        key={istek?.istekKimligi ?? 'kapali'} istek={istek} mesgul={kaydet.isPending} kapat={() => { istekYaz(null); }}
        onayla={(g) => { if (istek) kaydet.mutate({ istek, ...g }); }}
      />
    ),
  };
}
