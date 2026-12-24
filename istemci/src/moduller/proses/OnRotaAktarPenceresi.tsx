import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { OnRotaAktarCevabi, OnRotaAktarimCevabi, OnRotaCevabi, OnRotaListeCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { DurumKutusu, Dugme, Pencere, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { ON_ROTA_DURUM, TEMIN_ADI } from './on-rota.ts';
import { benzerOlcumluOplar } from './on-rota-taslak.ts';

type Satir = OnRotaListeCevabi['onRotalar'][number];
type Adim = OnRotaAktarimCevabi['adimlar'][number];

const dk = (x: number | null) => (x === null ? '—' : String(x).replace('.', ','));

const SUTUNLAR: Sutun<Adim>[] = [
  { anahtar: 'op', baslik: 'OP', mono: true, kirilmaz: true, hucre: (a) => a.opNo },
  { anahtar: 'ad', baslik: 'Adım', hucre: (a) => a.ad },
  { anahtar: 'kaynak', baslik: 'Kaynak', mono: true, hucre: (a) => (a.kaynak === 'Fason' ? <Rozet ton="uyari" gorunum="cizgi">Fason</Rozet> : a.kaynak ?? '—') },
  { anahtar: 'makineler', baslik: 'Aday makineler', mono: true, hucre: (a) => (a.makineler.length === 0 ? '—' : a.makineler.join(', ')) },
  { anahtar: 'sure', baslik: 'Ayar + işlem', kirilmaz: true, hucre: (a) => (a.ayarDk === null && a.islemDk === null ? '—' : `${dk(a.ayarDk)} + ${dk(a.islemDk)} dk`) },
  { anahtar: 'girdi', baslik: 'Girdi', hucre: (a) => (a.bilesenler.length === 0 ? '—' : a.bilesenler.map((b) => `${b.kod} × ${dk(b.miktar)}`).join(', ')) },
];

// Seçilen düğüm ve altındaki dallar, liste sırasıyla (liste ağaç sırasındadır).
function altAgac(liste: readonly Satir[], id: number): Satir[] {
  const i = liste.findIndex((x) => x.id === id);
  const kok = liste[i];
  if (kok === undefined) return [];
  const sonu = liste.findIndex((x, j) => j > i && x.seviye <= kok.seviye);
  return liste.slice(i, sonu === -1 ? undefined : sonu);
}

// Rotaya aktar (3958-6 b): solda ön rota ağacı, sağda açılacak rota taslağı. Önizleme taslağın kendisidir (Reçete ve Rota aynı
// eşlemeyle açar). Yalnız onaylı ön rota aktarılır; aktarılan donar, gerçek rota Reçete ve Rota'da taslak olarak onay bekler.
export function OnRotaAktarPenceresi({ onRota, liste, kapat }: { onRota: OnRotaCevabi['onRota']; liste: readonly Satir[]; kapat: () => void }) {
  const istemci = useQueryClient();
  const bildirim = useBildirim();
  const [gonderiliyor, gonderiliyorYaz] = useState(false);
  const [istekKimligi] = useState(yeniIstekKimligi);
  const sorgu = useQuery({
    queryKey: [...anahtarlar.onRota(onRota.id), 'aktarim', onRota.surum],
    queryFn: () => api.get<OnRotaAktarimCevabi>(`/proses/on-rotalar/${String(onRota.id)}/aktarim`),
  });
  const o = sorgu.data;
  const benzerOlcum = benzerOlcumluOplar(onRota);
  const aktarilabilir = o !== undefined && o.red === null && o.hatalar.length === 0;
  const aktar = async () => {
    gonderiliyorYaz(true);
    try {
      await tekrarKorumaliGonder((d) => api.post<OnRotaAktarCevabi>(`/proses/on-rotalar/${String(onRota.id)}/aktar`, { surum: onRota.surum },
        { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) }), { istekKimligi });
      await istemci.invalidateQueries({ queryKey: anahtarlar.onRotalar() });
      bildirim.bildir('tamam', `${onRota.tanim} Reçete ve Rota'ya taslak olarak aktarıldı${o?.hedef?.sonrakiHarf ? ` (revizyon ${o.hedef.sonrakiHarf})` : ''}.`);
      kapat();
    } catch (e) {
      bildirim.bildir('hata', hataIletisi(e, 'Ön rota aktarılamadı.'));
    } finally {
      gonderiliyorYaz(false);
    }
  };
  return (
    <Pencere acik kapat={() => { if (!gonderiliyor) kapat(); }} baslik={`${onRota.tanim} · rotaya aktar`} tur="yan" genis alt={(
      <>
        <Dugme onClick={kapat} disabled={gonderiliyor}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" disabled={!aktarilabilir} yukleniyor={gonderiliyor} onClick={() => { void aktar(); }}>Rotaya aktar</Dugme>
      </>
    )}>
      <div className="tc-proses-or-aktar">
        <section aria-label="Ön rota ağacı">
          <h4>Ön rota</h4>
          <ul className="tc-proses-or-agac">
            {altAgac(liste, onRota.id).map((x) => (
              <li key={x.id} data-secili={x.id === onRota.id ? '' : undefined}>
                <span className="tc-proses-or-parca" data-seviye={String(Math.min(Math.max(x.seviye - onRota.seviye, 0), 5))}>
                  <b>{x.balonNo === null ? '' : `${String(x.balonNo)} · `}{x.tanim}</b>
                  <small>{[x.malzeme?.kod ?? 'Kart yok', TEMIN_ADI[x.teminTipi], x.miktar === null ? '' : `${String(Number(x.miktar)).replace('.', ',')} ad`].filter(Boolean).join(' · ')}</small>
                </span>
                <Rozet ton={ON_ROTA_DURUM[x.durum].ton} gorunum="cizgi">{ON_ROTA_DURUM[x.durum].metin}</Rozet>
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Rota taslağı">
          <h4>Reçete ve Rota taslağı{o?.hedef?.sonrakiHarf ? ` · revizyon ${o.hedef.sonrakiHarf}` : ''}</h4>
          {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
            : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
            : (
              <>
                {sorgu.data.red !== null && <p className="tc-proses-form-hata" role="alert">{sorgu.data.red}</p>}
                {sorgu.data.hatalar.length > 0 && (
                  <ul className="tc-proses-form-hata" role="alert" aria-label="Aktarımı durduranlar">
                    {sorgu.data.hatalar.map((h) => <li key={`${h.alan}-${h.ileti}`}>{h.ileti}</li>)}
                  </ul>
                )}
                {sorgu.data.uyarilar.length > 0 && (
                  <ul className="tc-proses-not" aria-label="Uyarılar">{sorgu.data.uyarilar.map((u) => <li key={u}>{u}</li>)}</ul>
                )}
                {sorgu.data.red === null && benzerOlcum.length > 0 && (
                  <p className="tc-proses-not">
                    <Rozet ton="bilgi" gorunum="cizgi">Benzer ölçüm</Rozet>{' '}
                    {`Ön rotada OP ${benzerOlcum.join(', ')} süresi benzer parçaların ölçümünden uygulandı; rota onayında gözden geçirin.`}
                  </p>
                )}
                {sorgu.data.red === null && (
                  <Tablo etiket="Açılacak rota adımları" sabitSira sutunlar={SUTUNLAR} satirlar={sorgu.data.adimlar} satirAnahtari={(a) => a.opNo} bosMesaj="Adım yok." />
                )}
                <p className="tc-proses-not">
                  Rota taslak olarak açılır ve Reçete ve Rota'da onaydan geçer. Aparat, takım ve ölçüm durumları rotaya taşınmaz.
                  Aktarılan ön rota bundan sonra düzenlenmez.
                </p>
              </>
            )}
        </section>
      </div>
    </Pencere>
  );
}
