import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ParcaHazirlaCevabi, ParcaHazirlaGovdesi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Pencere } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarGirdisi, miktarMetni } from './gorunum.ts';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';

// 4746: depoda duran emir parçası (fasondan dönen, rafa konan) sıradaki adımın istasyonuna verilir. Adım ve istasyon rotadan gelir;
// depocu yalnız adedi yazar. Az yazılırsa kalan satırda durur. Teslim yola çıkar, istasyon Teslim al ile kapatır.
export function ParcaHazirlaPenceresi({ bakiyeId, emirId, kapat }: { bakiyeId: number; emirId: number; kapat: () => void }) {
  const b = useQuery({ queryKey: anahtarlar.ayrinti(`parca-hazirla:${String(emirId)}`, bakiyeId), queryFn: () => api.get<ParcaHazirlaCevabi>(`/stok/parca-hazirla/${String(bakiyeId)}?emir=${String(emirId)}`) });
  const [adet, setAdet] = useState<string | null>(null);
  const [kaynakKimligi] = useState(() => yeniIstekKimligi());
  const teslim = useRef<TeslimCevabi | null>(null);
  const etiketle = useTeslimEtiketi();
  const { komut, onayPenceresi } = useStokKomutu((g: ParcaHazirlaGovdesi) => korumaliPost<TeslimCevabi>('/stok/parca-hazirla', g).then((c) => { teslim.current = c; return c; }), null, () => {
    if (teslim.current !== null) etiketle(cevaptakiTeslimler(teslim.current));
    kapat();
  });
  const d = b.data;
  const girilen = adet ?? (d ? miktarMetni(d.adet).replace(/\./g, '') : '');
  return (
    <Pencere acik kapat={kapat} baslik={d ? `Malzeme hazırla: ${d.emirNo}` : 'Malzeme hazırla'} tur="yan"
      alt={<Dugme tur="birincil" simge="box" disabled={!d || d.engel !== null || girilen.trim() === ''} yukleniyor={komut.isPending}
        onClick={() => { komut.mutate({ bakiyeId, emirId, adet: miktarGirdisi(girilen), kaynakKimligi }); }}>Etiket bas ve teslim et</Dugme>}>
      {b.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(b.error)} yenile={() => void b.refetch()} />
        : !d ? <DurumKutusu durum="yukleniyor" />
        : (
          <div className="tc-stok-form">
            <dl className="tc-stok-okunan-liste">
              <div><dt>Parça</dt><dd>{d.malzemeAd ?? '—'}</dd></div>
              <div><dt>Lot</dt><dd className="tc-stok-mono">{d.lotNo ?? '—'}</dd></div>
              <div><dt>Nereden</dt><dd className="tc-stok-mono">{d.yer}</dd></div>
              <div><dt>Nereye</dt><dd>{d.istasyonAd ?? '—'}</dd></div>
              <div><dt>Adım</dt><dd>OP {d.opNo} {d.adimAd}</dd></div>
              <div><dt>Hazır</dt><dd>{miktarMetni(d.adet)} adet</dd></div>
            </dl>
            {d.engel !== null ? <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{d.engel}</p> : <>
              {d.kaliteDurumu === 'sartli' && <p className="tc-stok-bilgi tc-stok-bilgi-uyari">Parça şartlı kabul edildi; istasyonda da şartlı kalır.</p>}
              <Girdi etiket="Adet" inputMode="decimal" value={girilen} onChange={(e) => setAdet(e.target.value)} />
            </>}
          </div>
        )}
      {onayPenceresi}
    </Pencere>
  );
}
