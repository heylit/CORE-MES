import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AcilanKart, IsinLotlariCevabi, LotAyirCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, OnayPenceresi, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { sayi } from '../bicim.ts';
import { RR_ANAHTARI } from '../veri.ts';
import { lotGrubu, LotTablosu, type LotGrubu } from './LotDagilimi.tsx';

// Sürüm: iş bölününce lotları değişir.
const anahtari = (emirId: string, surum: number | null) => [...RR_ANAHTARI, 'is-lotlari', emirId, surum] as const;
export const useIsinLotlari = (emirId: string, surum: number | null, acik: boolean) => useQuery({
  queryKey: anahtari(emirId, surum), enabled: acik, retry: false, queryFn: () => api.get<IsinLotlariCevabi>(`/stok/is-lotlari/${emirId}`),
});

const cumle = (g: LotGrubu): string => {
  const pay = sayi(g.partiler.reduce((t, p) => t + p.pay, 0)), lotlar = g.lotlar.map((l) => l.lotNo).join(', ');
  return g.birim === 'adet' ? `Partilerin ${pay} adedi hâlâ ana işin lotunda (${lotlar}).` : `Partilerin ${pay} ${g.birim} ${g.kod} payı hâlâ ana işin lotunda (${lotlar}).`;
};

// 5500 K14: lotlar bölünmeye başlamadan önce partilere ayrılmış iş. Partiler payını bu düğmeyle alır; ikinci basış bir şey ayırmaz.
export function BekleyenLotlar({ emirId, surum, bekleyen }: { emirId: string; surum: number | null; bekleyen: IsinLotlariCevabi['bekleyen'] }) {
  const [onay, setOnay] = useState(false);
  const [istekKimligi, setIstekKimligi] = useState(() => yeniIstekKimligi());
  const [kartlar, setKartlar] = useState<AcilanKart[]>([]);
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const yonlen = useNavigate();
  const etiketAcar = (useOturum().data?.islemler ?? []).includes('sayfa.etiket-merkezi');
  const ayir = useMutation({
    mutationFn: () => api.post<LotAyirCevabi>(`/stok/is-lotlari/${emirId}/partilere-ayir`, {}, { istekKimligi }),
    onSuccess: ({ acilanKartlar, ...c }) => {
      istemci.setQueryData<IsinLotlariCevabi>(anahtari(emirId, surum), c);
      setKartlar(acilanKartlar);
      if (c.bekleyen.length > 0) bildir('uyari', 'Payın bir kısmı ana işin lotunda kaldı: lotun harf eki bitti.');
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Lot ayrılamadı.')); void istemci.invalidateQueries({ queryKey: anahtari(emirId, surum) }); },
    onSettled: () => { setOnay(false); setIstekKimligi(yeniIstekKimligi()); },
  });
  const gruplar = bekleyen.map((g) => lotGrubu(g, g.partiler.map((p, sira) => ({ ...p, sira, ad: p.emirNo ?? `#${String(p.emirId)}` }))));
  if (gruplar.length === 0 && kartlar.length === 0) return null;
  return (
    <div className="tc-rr3-satir">
      {gruplar.length > 0 ? (
        <>
          <div>{gruplar.map((g) => <p key={g.anahtar} className="tc-rr3-uyari" data-ton="haber"><Simge ad="alert" boyut="k" />{cumle(g)}</p>)}</div>
          <Dugme simge="layers" onClick={() => { setOnay(true); }}>Lotu partilere ayır</Dugme>
        </>
      ) : (
        <>
          <p className="tc-rr3-ipucu">{`${sayi(kartlar.length)} lot partilere ayrıldı; malzeme kartları basılmadı.`}</p>
          {etiketAcar && <Dugme simge="printer" onClick={() => { void yonlen(`/etiket-merkezi?tur=malzeme-karti&id=${kartlar.map((k) => k.id).join(',')}`); }}>Malzeme kartlarını bas</Dugme>}
        </>
      )}
      <OnayPenceresi acik={onay} baslik="Lot partilere ayrılsın mı?" onayMetni="Ayır" yukleniyor={ayir.isPending} vazgec={() => { setOnay(false); }} onayla={() => { ayir.mutate(); }}>
        <div className="tc-rr3-lot-onay">
          <p>Her parti payını kendi lotuna alır. Adet değişmez, parça yer değiştirmez.</p>
          {gruplar.map((g) => <LotTablosu key={g.anahtar} grup={g} />)}
        </div>
      </OnayPenceresi>
    </div>
  );
}
