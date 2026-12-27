import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { BelgeSatiri, BelgeUyumHali, ParcaRevizyonlariCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { Dugme, DurumKutusu, Kart, OnayPenceresi, Rozet, Sekmeler, Tablo, useBildirim, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { analizAnahtarlari } from './analiz-anahtarlari.ts';
import { useKomut } from './komut.ts';

const KOK = '/degisiklik-yonetimi';
const KILIT_ISLEMI = 'degisiklik-yonetimi.konfigurasyon-kilitle';

export function useParcaRevizyonlari(malzemeId: number) {
  return useQuery({
    queryKey: analizAnahtarlari.parcaRevizyonlari(malzemeId),
    queryFn: () => api.get<ParcaRevizyonlariCevabi>(`${KOK}/parca-revizyonlari/${malzemeId}`),
  });
}

const UYUM: Readonly<Record<BelgeUyumHali, { etiket: string; ton: RozetTonu }>> = {
  uyumlu: { etiket: 'Uyumlu', ton: 'tamam' },
  sapma: { etiket: 'Sapma', ton: 'uyari' },
  kilitsiz: { etiket: 'Kilitsiz', ton: 'pasif' },
  bilinmiyor: { etiket: 'Bilinmiyor', ton: 'pasif' },
  bagli_degil: { etiket: 'Bağlı değil', ton: 'pasif' },
};

const tire = (m: string | null): string => m ?? '—';
const anGunu = (zaman: string): string => new Date(zaman).toLocaleDateString('tr-TR');

const sutunlar: readonly Sutun<BelgeSatiri>[] = [
  {
    anahtar: 'belge', baslik: 'Belge',
    hucre: (b) => <span className="tc-dy-belge"><strong>{b.ad}</strong><span className="tc-dy-soluk">{b.kaynakModul}</span></span>,
    csv: (b) => b.ad,
  },
  { anahtar: 'kilitli', baslik: 'Kilitli', mono: true, kartta: true, hucre: (b) => tire(b.kilitli) },
  { anahtar: 'yururlukte', baslik: 'Yürürlükte', mono: true, kartta: true, hucre: (b) => tire(b.yururlukte) },
  {
    anahtar: 'bekleyen', baslik: 'Bekleyen', kartta: true, bossaGizle: true,
    hucre: (b) => (b.bekleyenler.length === 0 ? '' : <span className="tc-dy-rozetler">{b.bekleyenler.map((x) => <Rozet key={x} ton="pasif" gorunum="cizgi">{x}</Rozet>)}</span>),
    csv: (b) => b.bekleyenler.join(', '),
  },
  {
    anahtar: 'durum', baslik: 'Durum', kartRozet: true,
    hucre: (b) => <Rozet ton={UYUM[b.durum].ton} gorunum={b.durum === 'bagli_degil' ? 'cizgi' : 'dolu'}>{UYUM[b.durum].etiket}</Rozet>,
    csv: (b) => UYUM[b.durum].etiket,
  },
];

// Geçmiş matrisi: satır belge, sütun konfigürasyon (eskiden yeniye) ve bugün. Önceki sütundan farklı hücre işaretlidir; bugünkü fark sapmadır.
function GecmisMatrisi({ veri }: { veri: ParcaRevizyonlariCevabi }) {
  if (veri.gecmis.length === 0) return <p className="tc-dy-bos">Parça henüz kilitlenmedi; geçmiş ilk kilitle başlar.</p>;
  const sutun = [...veri.gecmis].reverse();
  const satirlar = veri.satirlar.filter((s) => s.bagli);
  const hucre = (anahtar: string, ogeler: readonly { anahtar: string; etiket: string }[]): string | null =>
    ogeler.filter((o) => o.anahtar === anahtar).map((o) => o.etiket).join(', ') || null;
  return (
    <div className="tc-dy-matris-kap" tabIndex={0} role="region" aria-label="Konfigürasyon geçmişi">
      <table className="tc-dy-matris">
        <thead>
          <tr>
            <th scope="col">Belge</th>
            {sutun.map((k) => (
              <th scope="col" key={k.sira}>
                K{k.sira}
                <span className="tc-dy-soluk">{k.kaynak === 'ilk_kilit' ? 'İlk kilit' : k.degisiklikNo ?? '—'} · {anGunu(k.zaman)}</span>
              </th>
            ))}
            <th scope="col">Bugün<span className="tc-dy-soluk">yürürlükte</span></th>
          </tr>
        </thead>
        <tbody>
          {satirlar.map((s) => {
            const degerler = [...sutun.map((k) => hucre(s.anahtar, k.ogeler)), s.yururlukte];
            return (
              <tr key={s.anahtar}>
                <th scope="row">{s.ad}</th>
                {degerler.map((d, i) => {
                  const degisti = i > 0 && d !== degerler[i - 1];
                  const isaret = !degisti ? undefined : i === degerler.length - 1 ? 'sapma' : 'eco';
                  return <td key={i} className="mono" data-degisti={isaret}>{tire(d)}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function KilitBandi({ veri, talepAc }: { veri: ParcaRevizyonlariCevabi; talepAc?: () => void }) {
  const oturum = useOturum();
  const { bildir } = useBildirim();
  const [onay, onayYaz] = useState(false);
  const kilitleyebilir = oturum.data?.islemler.includes(KILIT_ISLEMI) === true;
  const komut = useKomut<ParcaRevizyonlariCevabi>(
    `${KOK}/parca-revizyonlari/${veri.malzeme.malzemeId}/ilk-kilit`,
    () => { onayYaz(false); bildir('tamam', 'Konfigürasyon kilitlendi.'); }, 'Konfigürasyon kilitlenemedi',
  );
  const sapma = veri.satirlar.filter((s) => s.durum === 'sapma');
  const kilit = veri.kilit;
  const girecek = veri.satirlar.filter((s) => s.yururlukte !== null);
  return (
    <div className="tc-dy-kilit">
      <div className="tc-dy-kilit-ozet">
        {kilit === null
          ? <><Rozet ton="pasif">Kilitli değil</Rozet><span className="tc-dy-soluk">Yürürlükteki revizyonlar kilitlenince sonraki değişiklik yalnız değişiklik emriyle gelir.</span></>
          : (
            <>
              <Rozet ton="tamam">K{kilit.sira} kilitli</Rozet>
              <span className="tc-dy-soluk">
                {kilit.kaynak === 'ilk_kilit' ? 'İlk kilit' : kilit.emirId !== null
                  ? <Link to={`${KOK}/degisiklikler/emirler/${kilit.emirId}`} className="mono">{kilit.degisiklikNo}</Link> : kilit.degisiklikNo}
                {` · ${anGunu(kilit.zaman)}`}
              </span>
            </>
          )}
        {sapma.length > 0 && <Rozet ton="uyari">{`${sapma.length} sapma`}</Rozet>}
      </div>
      {sapma.length > 0 && (
        <p className="tc-dy-not" data-ton="uyari">
          {sapma.map((s) => s.ad).join(', ')} kilitli revizyondan farklı. Yürürlükteki revizyon bir değişiklik kaydıyla konfigürasyona girer.
        </p>
      )}
      <div className="tc-dy-satir">
        {kilit === null && veri.ilkKilitYapilabilir && kilitleyebilir && (
          <Dugme simge="lock" onClick={() => onayYaz(true)}>Konfigürasyonu kilitle</Dugme>
        )}
        {sapma.length > 0 && talepAc && <Dugme tur="ikincil" simge="file" onClick={talepAc}>Sapma için talep aç</Dugme>}
      </div>
      {komut.hata && <p className="tc-dy-not" data-ton="uyari" role="alert">{komut.hata}</p>}
      <OnayPenceresi
        acik={onay} baslik="Konfigürasyonu kilitle" onayMetni="Kilitle" yukleniyor={komut.yukleniyor}
        onayla={() => komut.gonder({})} vazgec={() => onayYaz(false)}
      >
        <p>Bugün yürürlükte olan revizyonlar K1 olarak kilitlenir. Kilit geri alınmaz; sonraki konfigürasyon yalnız değişiklik emri yayınlanınca gelir.</p>
        <ul className="tc-dy-kilit-liste">
          {girecek.map((s) => <li key={s.anahtar}><strong>{s.ad}</strong> <span className="mono">{s.yururlukte}</span></li>)}
        </ul>
      </OnayPenceresi>
    </div>
  );
}

// Sahibi modül henüz bağlanmamış türler tek satırda: telefonda gerçek belgeler ilk ekrana yaklaşır (Arayüz 3998-1).
function BagliOlmayanlar({ satirlar }: { satirlar: readonly BelgeSatiri[] }) {
  const liste = satirlar.filter((b) => !b.bagli);
  if (liste.length === 0) return null;
  return <p className="tc-dy-soluk"><strong>Bağlı değil:</strong> {liste.map((b) => b.ad).join(', ')}</p>;
}

type SekmeAdi = 'bugun' | 'gecmis';

// 3998: parçanın belge revizyonları ve konfigürasyon kilidi. Bağlı olmayan türler "Bağlı değil" yazar (sıfır ya da uydurma revizyon yok).
export function ParcaRevizyonlari({ malzemeId, talepAc }: { malzemeId: number; talepAc?: () => void }) {
  const sorgu = useParcaRevizyonlari(malzemeId);
  const [sekme, sekmeYaz] = useState<SekmeAdi>('bugun');
  return (
    <Kart baslik="Belgeler ve revizyonları" simge="layers">
      {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
        : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Belge revizyonları alınamadı')} yenile={() => { void sorgu.refetch(); }} />
          : (
            <div className="tc-dy-revizyonlar">
              <KilitBandi veri={sorgu.data} talepAc={talepAc} />
              <Sekmeler<SekmeAdi>
                etiket="Belge revizyonları görünümü" secili={sekme} sec={sekmeYaz}
                sekmeler={[{ anahtar: 'bugun', baslik: 'Bugün', simge: 'list' }, { anahtar: 'gecmis', baslik: 'Geçmiş', simge: 'clock' }]}
              />
              {sekme === 'bugun'
                ? (
                  <>
                    <Tablo
                      etiket="Belgeler ve revizyonları" kip="kayit" sutunlar={sutunlar} satirlar={sorgu.data.satirlar.filter((b) => b.bagli)}
                      satirAnahtari={(b) => b.anahtar} serit={(b) => (b.durum === 'sapma' ? 'uyari' : null)}
                    />
                    <BagliOlmayanlar satirlar={sorgu.data.satirlar} />
                  </>
                )
                : <GecmisMatrisi veri={sorgu.data} />}
            </div>
          )}
    </Kart>
  );
}
