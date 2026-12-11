import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BenzerParca, BenzerParcalarCevabi } from '#paylasilan/sozlesme/proses-benzer.ts';
import { DurumKutusu, Dugme, OnayPenceresi, Pencere, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

const DURUM_ILETISI: Record<Exclude<BenzerParcalarCevabi['durum'], 'tamam'>, string> = {
  'model-yok': 'Bu kartta 3B model yok; benzer parça aranamaz. Modeli kartın belgelerine ekleyince burada görünür.',
  'analiz-bekliyor': 'Model henüz incelenmedi. Birkaç dakika sonra yeniden deneyin.',
  'analiz-hatali': 'Model okunamadı; benzer parça aranamaz. Kartın 3B Atölyesi sekmesinde hatayı görün.',
  'imza-bekliyor': 'Benzerlik hesaplanıyor. Birkaç dakika sonra yeniden deneyin.',
};
const ROTA_YETKISI_YOK = 'Rota bilgisini görme yetkiniz yok; benzer parçalar görünür, operasyonlar alınamaz.';

const yuzde = (x: number): string => `%${String(Math.round(x * 100))}`;
const dk = (x: number | null): string => (x === null ? 'Ölçüm yok' : `${x.toFixed(1).replace('.', ',')} dk/adet`);
const olcuMetni = (o: BenzerParca['olcu']): string =>
  `${String(Math.round(o.aMm))} × ${String(Math.round(o.bMm))} × ${String(Math.round(o.cMm))} mm${o.donel === null ? '' : o.donel ? ' · dönel' : ' · prizmatik'}`;
const zincir = (p: BenzerParca): string => p.operasyonlar.map((o) => `${String(o.opNo)} ${o.operasyonTipi?.kod ?? '?'}`).join(' · ');
// Alınmayacak ya da eski künyeyle gelecek kaynaklar: kullanıcı almadan önce görür.
function uyarilar(p: BenzerParca): string[] {
  const makine = p.operasyonlar.reduce((t, o) => t + o.dusenMakine, 0);
  const tip = p.operasyonlar.filter((o) => o.operasyonTipi !== null && !o.operasyonTipi.aktif).length;
  return [
    ...(makine > 0 ? [`${String(makine)} pasif makine alınmaz`] : []),
    ...(tip > 0 ? [`${String(tip)} operasyon tipi kullanımdan kalkmış`] : []),
  ];
}

// Benzer parçalar (4405, CAPP K1): kartın 3B modeline en çok benzeyen, rotası yürürlükte olan kartlar. "Operasyonları al" listedeki
// operasyonları o rotanın adımlarıyla değiştirir (listede operasyon varsa önce onay); süre alınmaz (1195 c), ölçülen süre yalnız burada görünür.
export function BenzerParcalarPenceresi({ malzeme, mevcutOperasyon, al, kapat }: {
  malzeme: { id: number; kod: string }; mevcutOperasyon: number; al: (p: BenzerParca) => void; kapat: () => void;
}) {
  const [onay, onayYaz] = useState<BenzerParca | null>(null);
  const sorgu = useQuery({
    queryKey: anahtarlar.benzerParcalar(malzeme.id),
    queryFn: () => api.get<BenzerParcalarCevabi>(`/proses/benzer-parcalar?malzemeNo=${String(malzeme.id)}`),
  });
  const sec = (p: BenzerParca) => { if (mevcutOperasyon > 0) onayYaz(p); else { al(p); kapat(); } };
  const sutunlar: Sutun<BenzerParca>[] = [
    {
      anahtar: 'parca', baslik: 'Parça', hucre: (p) => (
        <span className="tc-proses-benzer-parca">
          <b>{p.malzeme.kod}</b>
          {p.malzeme.ad !== null && <small>{p.malzeme.ad}</small>}
        </span>
      ),
    },
    {
      anahtar: 'benzerlik', baslik: 'Benzerlik', kirilmaz: true, kartRozet: true, hucre: (p) => (
        <span className="tc-proses-benzer-oran">
          <Rozet ton={p.benzerlik >= 0.8 ? 'tamam' : p.benzerlik >= 0.6 ? 'bilgi' : 'pasif'}>{yuzde(p.benzerlik)}</Rozet>
          {p.ayniModel && <Rozet ton="uyari" gorunum="cizgi">Aynı model</Rozet>}
          {p.kaba && <Rozet ton="pasif" gorunum="cizgi">Kaba</Rozet>}
        </span>
      ),
    },
    { anahtar: 'neden', baslik: 'Neden benzer', hucre: (p) => <small>{[olcuMetni(p.olcu), ...p.nedenler].join(' · ')}</small> },
    {
      anahtar: 'rota', baslik: 'Yürürlükteki rota', kartTamSatir: true, hucre: (p) => {
        if (p.rota === null) return <small className="tc-proses-benzer-zincir">Yetki yok</small>;
        const u = uyarilar(p);
        return (
          <span className="tc-proses-benzer-rota">
            <span>{`${p.rota.harf === null ? 'Rota' : `Rev ${p.rota.harf}`} · ${String(p.rota.adimSayisi)} adım`}</span>
            <small className="tc-proses-benzer-zincir">{zincir(p)}</small>
            {u.length > 0 && <small className="tc-proses-benzer-uyari">{u.join(' · ')}</small>}
          </span>
        );
      },
    },
    { anahtar: 'sure', baslik: 'Ölçülen süre', kirilmaz: true, hucre: (p) => (p.rota === null ? '—' : dk(p.olculenBirimDk)) },
    {
      anahtar: 'al', baslik: '', csv: false, kartTamSatir: true, hucre: (p) => (
        <Dugme simge="layers" disabled={p.rota === null || p.operasyonlar.length === 0} onClick={() => { sec(p); }}
          aria-label={`${p.malzeme.kod} operasyonlarını al`}>Operasyonları al</Dugme>
      ),
    },
  ];
  const d = sorgu.data;
  return (
    <>
      <Pencere acik kapat={kapat} baslik={`Benzer parçalar · ${malzeme.kod}`} tur="yan" genis alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
        <div className="tc-proses-benzer">
          <p className="tc-proses-not">
            3B modele göre en çok benzeyen, rotası yürürlükte olan parçalar. Operasyonlar ön rotaya alınır; süreler alınmaz, ölçülen süre yalnız burada görünür.
          </p>
          {d?.kaynak.olcu && <p className="tc-proses-benzer-kaynak"><b>{d.kaynak.malzeme.kod}</b> <small>{olcuMetni(d.kaynak.olcu)}</small></p>}
          {d?.durum === 'tamam' && !d.rotaGorunur && d.adaylar.length > 0 && <p className="tc-proses-uyari" role="status">{ROTA_YETKISI_YOK}</p>}
          {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
            : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
            : sorgu.data.durum !== 'tamam' ? (
              <DurumKutusu durum="bos" mesaj={DURUM_ILETISI[sorgu.data.durum]}>
                {(sorgu.data.durum === 'analiz-bekliyor' || sorgu.data.durum === 'imza-bekliyor') && (
                  <Dugme simge="rotate" onClick={() => { void sorgu.refetch(); }}>Yenile</Dugme>
                )}
              </DurumKutusu>
            )
            : (
              <Tablo etiket="Benzer parçalar" sutunlar={sutunlar} satirlar={sorgu.data.adaylar} satirAnahtari={(p) => p.malzeme.id}
                bosMesaj="Rotası yürürlükte benzer parça bulunamadı." />
            )}
        </div>
      </Pencere>
      <OnayPenceresi acik={onay !== null} baslik="Operasyonlar değişsin mi?" onayMetni="Değiştir"
        onayla={() => { if (onay !== null) al(onay); onayYaz(null); kapat(); }} vazgec={() => { onayYaz(null); }}>
        {onay !== null && (
          <p>{`Mevcut ${String(mevcutOperasyon)} operasyon, ${onay.malzeme.kod} rotasının ${String(onay.operasyonlar.length)} adımıyla değişir. Süreler boş gelir; maddeler OP numaralarıyla eşleşir, eşleşmeyen madde operasyonsuz kalır. Kaydetmeden hiçbir şey yazılmaz.`}</p>
        )}
      </OnayPenceresi>
    </>
  );
}
