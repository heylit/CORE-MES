import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { OperasyonOnerileriCevabi, OperasyonOnerisi } from '#paylasilan/sozlesme/proses-kural.ts';
import { AZAMI_ON_ROTA_OPERASYONU, type OnRotaSertifikasi } from '#paylasilan/sozlesme/proses-on-rota-sabitleri.ts';
import { DurumKutusu, Dugme, IsaretKutusu, Pencere, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { onerilerdenOperasyonlar, zatenVar, type OpSatiri } from './on-rota-taslak.ts';
import { bakilmayanMetni, SEKIL_ILETISI } from './operasyon-kurali.ts';
import { OPERASYON_KURALLARI_YOLU } from './yollar.ts';

export interface OneriGirdisi {
  malzemeNo: number | null; hamMalzeme: string; sartnameNotu: string; notlar: string; sertifikalar: readonly OnRotaSertifikasi[];
}

export const oneriBildirimi = (secilen: number, sigmayan: number): string =>
  `${String(secilen - sigmayan)} operasyon eklendi${sigmayan > 0 ? `; ${String(sigmayan)} öneri sığmadı (en çok ${String(AZAMI_ON_ROTA_OPERASYONU)} operasyon, OP 9999)` : ''}. Süreleri girip kaydedin.`;

function sorguMetni(g: OneriGirdisi): string {
  const p = new URLSearchParams();
  if (g.malzemeNo !== null) p.set('malzemeNo', String(g.malzemeNo));
  if (g.hamMalzeme.trim() !== '') p.set('hamMalzeme', g.hamMalzeme.trim());
  if (g.sartnameNotu.trim() !== '') p.set('sartnameNotu', g.sartnameNotu.trim());
  if (g.notlar.trim() !== '') p.set('notlar', g.notlar.trim());
  for (const s of g.sertifikalar) p.append('sertifika', s);
  return p.toString();
}

// Özellikten operasyon önerisi (4406, CAPP K2): atölyenin kurallarından bu parçaya uyan operasyonlar. Seçilenler listenin sonuna eklenir;
// hiçbir şey kaydedilmez, süre önerilmez. Formda aynı tip varsa (kaydedilmemiş satırlar dahil) satır "zaten var"dır ve seçili gelmez.
export function KuralOnerileriPenceresi({ baslik, girdi, mevcut, ekle, kapat }: {
  baslik: string; girdi: OneriGirdisi; mevcut: readonly OpSatiri[]; ekle: (secilen: OperasyonOnerisi[]) => void; kapat: () => void;
}) {
  const metin = sorguMetni(girdi);
  const sorgu = useQuery({
    queryKey: anahtarlar.operasyonOnerileri(metin),
    queryFn: () => api.get<OperasyonOnerileriCevabi>(`/proses/operasyon-onerileri${metin === '' ? '' : `?${metin}`}`),
  });
  const [secim, secimYaz] = useState<ReadonlyMap<string, boolean>>(new Map());
  const anahtar = (o: OperasyonOnerisi) => `${String(o.kuralId)}`;
  const secili = (o: OperasyonOnerisi) => secim.get(anahtar(o)) ?? !zatenVar(mevcut, o);
  const oneriler = useMemo(() => sorgu.data?.oneriler ?? [], [sorgu.data]);
  const secilen = oneriler.filter(secili);
  // Risk k3: 60 operasyon ve OP 9999 sınırı; sığmayan eklenmez, pencere önceden söyler.
  const sigmayan = onerilerdenOperasyonlar(mevcut, secilen, []).sigmayan;
  const sutunlar: Sutun<OperasyonOnerisi>[] = [
    {
      anahtar: 'sec', baslik: '', csv: false, kirilmaz: true, kartRozet: true, hucre: (o) => (
        <IsaretKutusu etiket="Ekle" aria-label={`${o.operasyonTipi.kod} · ${o.tanim} ekle`} checked={secili(o)}
          onChange={(e) => { secimYaz((m) => new Map(m).set(anahtar(o), e.target.checked)); }} />
      ),
    },
    {
      anahtar: 'op', baslik: 'Önerilen operasyon', kartTamSatir: true, hucre: (o) => (
        <span className="tc-proses-benzer-parca">
          <b>{o.operasyonTipi.kod} · {o.operasyonTipi.ad ?? ''}</b>
          {o.tanim !== (o.operasyonTipi.ad ?? '') && <small>{o.tanim}</small>}
          {zatenVar(mevcut, o) && <span><Rozet ton="pasif" gorunum="cizgi">Zaten var</Rozet></span>}
        </span>
      ),
    },
    { anahtar: 'neden', baslik: 'Neden', kartTamSatir: true, hucre: (o) => <span className="tc-proses-oneri-neden">{o.neden}</span> },
  ];
  const d = sorgu.data;
  return (
    <Pencere acik kapat={kapat} baslik={`Önerilen operasyonlar · ${baslik}`} tur="yan" genis
      alt={(
        <>
          <Dugme onClick={kapat}>Kapat</Dugme>
          <Dugme tur="birincil" simge="plus" disabled={secilen.length - sigmayan <= 0} onClick={() => { ekle(secilen); kapat(); }}>
            {secilen.length - sigmayan <= 0 ? 'Seçilenleri ekle' : `${String(secilen.length - sigmayan)} operasyonu ekle`}
          </Dugme>
        </>
      )}>
      <div className="tc-proses-benzer">
        <p className="tc-proses-not">
          Atölyenin operasyon kurallarından bu parçaya uyanlar. Seçilenler operasyon listesinin sonuna eklenir; süreler boş gelir, kaydetmeden hiçbir şey yazılmaz.
        </p>
        {d !== undefined && d.sekil !== 'tamam' && d.degerlendirilmeyen > 0 && (
          <p className="tc-proses-uyari" data-ton="uyari" role="status">
            {`${SEKIL_ILETISI[d.sekil]}: ${String(d.degerlendirilmeyen)} şekil kuralı değerlendirilmedi. Yalnız metin ve sertifika kuralları bakıldı.`}
          </p>
        )}
        {d !== undefined && d.sekil === 'tamam' && d.bakilmayanlar.map((b) => {
          const m = bakilmayanMetni(b);
          return m === null ? null : <p key={b.neden} className="tc-proses-uyari" data-ton="uyari" role="status">{m}</p>;
        })}
        {sigmayan > 0 && (
          <p className="tc-proses-uyari" data-ton="uyari" role="status">
            {`${String(sigmayan)} öneri sığmadı: ön rota en çok ${String(AZAMI_ON_ROTA_OPERASYONU)} operasyon ve OP 9999 taşır. Sığmayanlar eklenmez.`}
          </p>
        )}
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : sorgu.data.kuralSayisi === 0 ? (
            <DurumKutusu durum="bos" mesaj="Henüz operasyon kuralı yok. Atölyenin kurallarını Operasyon kuralları sayfasında yazın.">
              <Link className="tc-proses-baglanti" to={OPERASYON_KURALLARI_YOLU}>Operasyon kurallarına git</Link>
            </DurumKutusu>
          )
          : (
            <Tablo etiket="Önerilen operasyonlar" kip="kayit" sabitSira sutunlar={sutunlar} satirlar={oneriler} satirAnahtari={(o) => o.kuralId}
              bosMesaj="Bu parçaya uyan kural yok." />
          )}
        {d !== undefined && d.sekil === 'tamam' && d.kuralSayisi > 0 && (
          <p className="tc-proses-not">
            Şekiller 3B modelden okunur. Boydan boya, eğimli duvarlı ve tabanı pahlı cep, T kanal, diş, tolerans ve yüzey pürüzlülüğü tanınmaz; bunlar için öneri çıkmaz.
          </p>
        )}
      </div>
    </Pencere>
  );
}
