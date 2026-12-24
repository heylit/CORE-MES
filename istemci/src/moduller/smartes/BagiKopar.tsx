import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { KopmaEngeli, KopmaOnizlemesi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import { Bant, CokSatir, Dugme, DurumKutusu, IsaretKutusu, Pencere, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import { YOK } from './gosterim.ts';
import { adimAdi, kopuncaMetinleri } from './smartes-devri.ts';
import './smartes.css';

const GEREKCE_AZAMI = 200;
// Engelin giderileceği ekran.
const YERLER: Record<NonNullable<KopmaEngeli['yer']>, { ad: string; yol: string }> = {
  terminal: { ad: 'Üretim terminali', yol: '/uretim-terminali' }, kalite: { ad: 'Hatalı parçalar', yol: '/kalite-merkezi/hatali-parcalar' }, fason: { ad: 'Sevkiyat işleri', yol: '/sevkiyat/tum-isler' },
  stok: { ad: 'Stok', yol: '/stok' }, 'satin-alma': { ad: 'Siparişler', yol: '/satin-alma/siparisler' }, sevkiyat: { ad: 'Sevkiyat işleri', yol: '/sevkiyat/tum-isler' },
  'eksik-emirler': { ad: 'SmartES’te eksik emirler', yol: '/uretim-emirleri?gorunum=smartes' },
};
type Adim = KopmaOnizlemesi['adimlar'][number];
type AraParca = KopmaOnizlemesi['araParcalar'][number];
const ADIM_SUTUNLARI: readonly Sutun<Adim>[] = [
  { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: adimAdi },
  { anahtar: 'core', baslik: 'Eski emirde', hizala: 'sag', mono: true, hucre: (a) => a.core },
  { anahtar: 'yeni', baslik: 'Yeni emirde', hizala: 'sag', mono: true, hucre: (a) => a.smartes ?? YOK },
];
const ARA_PARCA_SUTUNLARI: readonly Sutun<AraParca>[] = [
  { anahtar: 'adim', baslik: 'Çıktısı', sabit: 'sol', kirilmaz: true, hucre: (x) => `OP ${String(x.oncekiOpNo)}` },
  { anahtar: 'ad', baslik: 'Parça', kartTamSatir: true, hucre: (x) => (x.statu === null ? x.ad : `${x.ad} · ${x.statu}`) },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', mono: true, hucre: (x) => (x.birim === null ? x.miktar : `${x.miktar} ${x.birim}`) },
];

// 4850: SmartES emrinin bağını koparıp aynı işi baştan alma. Engel varken yazma düğmesi çıkmaz; her engel giderileceği ekrana bağlanır.
export function KoparPenceresi({ emirId, kapat }: { emirId: number; kapat: () => void }) {
  const istemci = useQueryClient();
  const git = useNavigate();
  const { bildir } = useBildirim();
  const [gerekce, gerekceYaz] = useState('');
  const [gerekceHatasi, gerekceHatasiYaz] = useState<string | undefined>(undefined);
  const [fazlaOnayi, fazlaOnayiYaz] = useState(false);
  const yol = `/smartes/devralma/${String(emirId)}/kopar`;
  const veri = useQuery({ queryKey: anahtarlar.kopma(emirId), gcTime: 0, queryFn: () => api.get<KopmaOnizlemesi>(yol) });
  const d = veri.data;
  const komut = useKorumaliKomut<{ gerekce: string; ozet: string; fazlaOnayi: boolean }, { yeniEmirId: number; yeniEmirNo: string }>({
    gonder: (g, x) => api.post<{ yeniEmirId: number; yeniEmirNo: string }>(yol, g, x),
    onSuccess: (r) => { bildir('tamam', `Bağ koparıldı; iş ${r.yeniEmirNo} numaralı emirle sürüyor.`); kapat(); void istemci.invalidateQueries(); void git(`/uretim-emirleri/${String(r.yeniEmirId)}`); },
    onError: (x) => { bildir('hata', hataIletisi(x, 'Bağ koparılamadı')); fazlaOnayiYaz(false); void veri.refetch(); },
  });
  const fazla = d?.adimlar.filter((a) => a.fazla > 0) ?? [];
  const uygun = d !== undefined && !veri.isError && d.engeller.length === 0;
  const onayBekliyor = uygun && fazla.length > 0 && !fazlaOnayi;
  const kaydet = () => {
    if (!uygun) return;
    if (gerekce.trim() === '') { gerekceHatasiYaz('Gerekçe yazın.'); return; }
    komut.mutate({ gerekce: gerekce.trim(), ozet: d.ozet, fazlaOnayi });
  };
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={d === undefined ? 'Bağı kopar, baştan al' : `${d.emirNo}: Bağı kopar, baştan al`} alt={(
      <>
        {onayBekliyor && <span className="tc-smartes-aciklama tc-smartes-dugme-nedeni">Önce fazla adedi onaylayın.</span>}
        <Dugme onClick={kapat} disabled={komut.isPending} data-ilk-odak>{uygun ? 'Vazgeç' : 'Kapat'}</Dugme>
        {uygun && <Dugme tur="tehlike" simge="check" onClick={kaydet} yukleniyor={komut.isPending} disabled={veri.isFetching || onayBekliyor}>Kopar ve baştan al</Dugme>}
      </>
    )}>
      <div className="tc-smartes">
        {veri.isPending && <DurumKutusu durum="yukleniyor" />}
        {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Emir okunamadı')} yenile={() => { void veri.refetch(); }} />}
        {d !== undefined && !veri.isError && (
          <>
            <p className="tc-smartes-aciklama">Bu emir sayımlarıyla arşive gider; aynı SmartES işi yeni bir üretim emriyle, SmartES’in bugünkü adedinden başlar. SmartES’e bir şey yazılmaz. Geri alınmaz.</p>
            {d.engeller.length > 0 && (
              <Bant ton="hata" baslik="Şimdi koparılamaz">
                <ul className="tc-da-ozet">
                  {d.engeller.map((x) => <li key={x.metin}>{x.metin}{x.yer !== null && <> <Link className="tc-sg-baglanti" to={YERLER[x.yer].yol}>{YERLER[x.yer].ad}</Link></>}</li>)}
                </ul>
              </Bant>
            )}
            <Tablo etiket="Başlangıç adetleri" sutunlar={ADIM_SUTUNLARI} satirlar={d.adimlar} satirAnahtari={(a) => a.isEmriId} />
            {d.araParcalar.length > 0 && (
              <>
                <h3 className="tc-smartes-baslik">Stoktan çıkacak ara parça</h3>
                <Tablo etiket="Stoktan çıkacak ara parça" sutunlar={ARA_PARCA_SUTUNLARI} satirlar={d.araParcalar} satirAnahtari={(x) => `${String(x.oncekiOpNo)}:${x.ad}:${x.statu ?? ''}`} />
              </>
            )}
            {uygun && (
              <>
                <Bant ton="uyari" rol="note" baslik="Koparınca"><ul className="tc-da-ozet">{kopuncaMetinleri(d).map((m) => <li key={m}>{m}</li>)}</ul></Bant>
                {fazla.length > 0 && (
                  <IsaretKutusu checked={fazlaOnayi} onChange={(o) => { fazlaOnayiYaz(o.target.checked); }}
                    etiket={`CORE’da SmartES’ten fazla yazılmış adet yeni emre taşınmaz: ${fazla.map((a) => `OP ${String(a.opNo)}: ${String(a.fazla)} adet`).join(', ')}`} />
                )}
                <CokSatir etiket="Gerekçe" required maxLength={GEREKCE_AZAMI} rows={2} value={gerekce} hata={gerekceHatasi} onChange={(o) => { gerekceYaz(o.target.value); gerekceHatasiYaz(undefined); }} />
              </>
            )}
          </>
        )}
      </div>
    </Pencere>
  );
}
