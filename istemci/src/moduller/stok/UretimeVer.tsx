import { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EmirMalzemeHazirlaCevabi, UretimeVerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Pencere } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birimliMiktar } from './gorunum.ts';
import { MusteriMali, useMalinSahibi } from './MusteriMali.tsx';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';

type Emir = UretimeVerCevabi['emirler'][number];
const gunMetni = (gun: string): string => gun.split('-').reverse().join('.');

// 4682 (kullanıcı 22.12): GKK'dan geçen lot rafa konmadan üretime verilir. Pencere lotu bekleyen emirleri gösterir; emir seçilince var olan
// yol çalışır: açık istek varsa onun teslim penceresi, yoksa "Malzeme hazırla" ve açılan isteğin teslim penceresi. Lot orada seçili gelir.
export function UretimeVerPenceresi({ bakiyeId, kapat, teslimAc }: { bakiyeId: number; kapat: () => void; teslimAc: (istekId: number, verilecek: string) => void }) {
  const b = useQuery({ queryKey: anahtarlar.ayrinti('uretime-ver', bakiyeId), queryFn: () => api.get<UretimeVerCevabi>(`/stok/uretime-ver/${bakiyeId}`) });
  const d = b.data;
  const sahibi = useMalinSahibi();
  const acilan = useRef<{ istek: number; verilecek: string } | null>(null);
  const hazirla = useStokKomutu(async (g: { emir: Emir; malzemeId: number }) => {
    const c = await korumaliPost<EmirMalzemeHazirlaCevabi>(`/stok/uretim-emirleri/${g.emir.emirId}/malzeme-hazirla`, { kaynakKimligi: yeniIstekKimligi() });
    const i = c.istekler.find((x) => x.malzemeId === g.malzemeId);
    acilan.current = i === undefined ? null : { istek: i.id, verilecek: g.emir.verilebilecek };
  }, null, () => { if (acilan.current !== null) teslimAc(acilan.current.istek, acilan.current.verilecek); });
  const sec = (emir: Emir) => {
    if (emir.istek !== null) teslimAc(emir.istek.id, emir.verilebilecek);
    else if (d) hazirla.komut.mutate({ emir, malzemeId: d.malzemeId });
  };
  const ilk = d?.emirler.find((e) => e.engel === null);
  return (
    <Pencere acik kapat={kapat} baslik={d ? `Üretime ver: ${d.malzemeAd ?? `Kart ${d.malzemeId}`}` : 'Üretime ver'} tur="yan">
      {b.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(b.error)} yenile={() => void b.refetch()} />
        : !d ? <DurumKutusu durum="yukleniyor" />
        : (
          <div className="tc-stok-form">
            <dl className="tc-stok-okunan-liste">
              <div><dt>Lot</dt><dd className="tc-stok-mono">{d.lotNo ?? '—'}</dd></div>
              <div><dt>Nereden</dt><dd className="tc-stok-mono">{d.konumKod}</dd></div>
              {sahibi(d) !== null && <div><dt>Kimin</dt><dd><MusteriMali malzemeId={d.malzemeId} partiId={d.partiId} /></dd></div>}
              <div><dt>Kabulde</dt><dd>{birimliMiktar(d.miktar, d.birim)}</dd></div>
            </dl>
            {d.engel !== null ? <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{d.engel}</p>
              : d.emirler.length === 0 ? <DurumKutusu durum="bos" mesaj={sahibi(d) !== null ? 'Müşterinin gönderdiği malzeme yalnız o müşterinin işine verilir; onu bekleyen açık emir yok. Lotu rafa yerleştirebilirsiniz.' : 'Bu malzemeyi ilk adımında bekleyen açık emir yok. Lotu rafa yerleştirebilirsiniz.'} />
              : (
                <ul className="tc-stok-uv" aria-label="Malzemeyi bekleyen emirler">
                  {d.emirler.map((e) => (
                    <li key={e.emirId} className="tc-stok-uv-emir" data-engelli={e.engel === null ? undefined : ''}>
                      <div className="tc-stok-uv-ana">
                        <strong className="tc-stok-mono">{e.emirNo}</strong>
                        <span className="tc-stok-not">{[e.urun, `OP ${e.opNo}`, e.istasyonAd, e.teslim === null ? null : `termin ${gunMetni(e.teslim)}`].filter((x) => x !== null).join(' · ')}</span>
                        <span>Bekleyen {birimliMiktar(e.eksik, d.birim)}{Number(e.ayrilan) > 0 ? ` · bu emre ayrılan ${birimliMiktar(e.ayrilan, d.birim)}` : ''}</span>
                        {e.engel !== null && <span className="tc-stok-uv-engel">{e.engel}</span>}
                        {e.engel === null && e.digerMalzeme > 0 && <span className="tc-stok-not">Adımın öbür {e.digerMalzeme} malzemesi için de istek açılır.</span>}
                      </div>
                      {e.engel === null && (
                        <Dugme tur={e === ilk ? 'birincil' : 'ikincil'} simge="box" aria-label={`${e.emirNo} emrine ${birimliMiktar(e.verilebilecek, d.birim)} ver`} yukleniyor={hazirla.komut.isPending && hazirla.komut.variables?.emir.emirId === e.emirId}
                          disabled={hazirla.komut.isPending} onClick={() => sec(e)}>{birimliMiktar(e.verilebilecek, d.birim)} ver</Dugme>
                      )}
                    </li>
                  ))}
                </ul>
              )}
          </div>
        )}
      {hazirla.onayPenceresi}
    </Pencere>
  );
}
