import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { ParcaSopCevabi, SopKaynagi, SopOperasyonu } from '#paylasilan/sozlesme/proses-sop.ts';
import { DurumKutusu, Dugme, Kart, MalzemeSecici, Rozet, Simge, type RozetTonu, type SeciliKayit } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { adrestekiParca } from './yollar.ts';
import './sop.css';

// Talimat Reçete ve Rota'da da düzenlenir (3957-2); ürün adresle seçilir (3846 b).
const talimatAdresi = (no: number): string => `/recete-rota/schema?urun=${String(no)}`;

const KAYNAK: Record<SopKaynagi, string> = {
  varsayilan: 'Varsayılan SOP',
  'baska-sablon': 'Parçaya özel şablon',
  elle: 'Parçaya özel',
  sablon: 'Varsayılan SOP, emre gelir',
  yok: 'SOP yok',
};

const KONTROL: Record<string, { ad: string; ton: RozetTonu }> = {
  onay: { ad: 'Onay', ton: 'bilgi' },
  olcum: { ad: 'Ölçüm', ton: 'bilgi' },
  foto: { ad: 'Fotoğraf', ton: 'bilgi' },
  secim: { ad: 'Seçim', ton: 'bilgi' },
};

function TalimatRozeti({ o }: { o: SopOperasyonu }) {
  if (o.talimat !== null) return <Rozet ton="tamam" gorunum="cizgi">Talimat v{o.talimat.surum}</Rozet>;
  if (o.kaynak === 'sablon') return <Rozet ton="uyari" gorunum="cizgi">Şablondan</Rozet>;
  // Fason operasyonun işi fason belgesiyle gider; talimatı olmaması eksik sayılmaz.
  if (o.fason) return <Rozet ton="pasif" gorunum="cizgi">Fasonda</Rozet>;
  return <Rozet ton="hata" gorunum="cizgi">Talimat yok</Rozet>;
}

const kaynakMetni = (o: SopOperasyonu): string => {
  const sablon = o.talimat?.koken?.sablon ?? (o.kaynak === 'sablon' ? o.varsayilan : null);
  return sablon === null ? KAYNAK[o.kaynak] : `${KAYNAK[o.kaynak]} (${sablon.kod})`;
};

function Operasyon({ o, secili, sec }: { o: SopOperasyonu; secili: boolean; sec: () => void }) {
  return (
    <li>
      <button type="button" className="tc-sop-op" aria-pressed={secili} onClick={sec}>
        <span className="tc-sop-op-no">{o.opNo}</span>
        <span className="tc-sop-op-ad">{o.ad}{o.fason && <> <Rozet ton="bilgi" gorunum="cizgi">Fason</Rozet></>}</span>
        <TalimatRozeti o={o} />
        <small>{kaynakMetni(o)}</small>
      </button>
    </li>
  );
}

function Ayrinti({ o, malzemeNo, geri }: { o: SopOperasyonu; malzemeNo: number; geri: () => void }) {
  const duzenler = useYetki().herhangi('rota.talimat-yaz');
  return (
    <section className="tc-sop-ayrinti" aria-label={`Op ${String(o.opNo)} talimatı`}>
      <Dugme simge="back" className="tc-sop-geri" onClick={geri}>Operasyonlar</Dugme>
      <div className="tc-sop-ayrinti-bas">
        <h3>Op {o.opNo} · {o.ad}</h3>
        <TalimatRozeti o={o} />
        {o.taslak !== null && <Rozet ton="uyari" gorunum="cizgi">Taslak v{o.taslak.surum}</Rozet>}
        {duzenler && (
          <Link className="tc-dugme tc-dugme-birincil tc-dugme-normal tc-sop-duzenle" to={talimatAdresi(malzemeNo)}>
            <Simge ad="edit" />{o.talimat === null ? 'Talimat yaz' : 'Talimatı düzenle'}
          </Link>
        )}
      </div>
      <p className="tc-sop-kunye">{o.operasyonTipi.ad} · {kaynakMetni(o)}</p>
      {o.kaynak === 'sablon' && <p className="tc-sop-not">Bu operasyonun kendi talimatı yok; emre varsayılan SOP'un adımları kopyalanır.</p>}
      {o.adimlar.length === 0
        ? <DurumKutusu durum="bos" mesaj="Operatöre gidecek talimat yok: ne operasyonun talimatı ne de operasyon tipinin varsayılan SOP'u var." />
        : (
          <ol className="tc-sop-adimlar">
            {o.adimlar.map((a) => {
              const k = KONTROL[a.kontrol];
              return (
                <li key={a.sira}>
                  <span className="tc-sop-adim-no">{a.sira}</span>
                  <span className="tc-sop-adim-baslik">{a.baslik}</span>
                  <span className="tc-sop-adim-rozet">
                    {k !== undefined && <Rozet ton={k.ton} gorunum="cizgi">{k.ad}</Rozet>}
                    {a.zorunlu && <Rozet ton="uyari" gorunum="cizgi">Zorunlu</Rozet>}
                  </span>
                  {(a.metin !== null || a.medyaSayisi > 0) && (
                    <small>{[a.metin, a.medyaSayisi > 0 ? `${String(a.medyaSayisi)} medya` : null].filter((x) => x !== null).join(' · ')}</small>
                  )}
                </li>
              );
            })}
          </ol>
        )}
    </section>
  );
}

function Sop({ veri, op, opSec }: { veri: ParcaSopCevabi; op: number | null; opSec: (op: number | null) => void }) {
  if (veri.rota === null) return <DurumKutusu durum="bos" mesaj="Parçanın yürürlükte rotası yok; SOP rotanın operasyonlarından kurulur." />;
  const secili = veri.operasyonlar.find((o) => o.opNo === op) ?? veri.operasyonlar[0];
  if (secili === undefined) return <DurumKutusu durum="bos" mesaj="Yürürlükteki rotada operasyon yok." />;
  const eksik = veri.operasyonlar.filter((o) => o.kaynak === 'yok' && !o.fason).length;
  return (
    <>
      <div className="tc-sop-ozet">
        <span>Rota rev {veri.rota.revizyon}</span>
        <span>{veri.operasyonlar.length} operasyon</span>
        {eksik > 0 ? <Rozet ton="uyari">{eksik} operasyonda talimat yok</Rozet> : <Rozet ton="tamam">Her operasyonun talimatı var</Rozet>}
      </div>
      <div className="tc-sop" data-ayrinti={op === null ? undefined : ''}>
        <ul className="tc-sop-liste" aria-label="Operasyonlar">
          {veri.operasyonlar.map((o) => <Operasyon key={o.opNo} o={o} secili={o.opNo === secili.opNo} sec={() => { opSec(o.opNo); }} />)}
        </ul>
        <Ayrinti o={secili} malzemeNo={veri.malzeme.no} geri={() => { opSec(null); }} />
      </div>
    </>
  );
}

// Parça SOP'si (3957 1 b): solda yürürlükteki rotanın operasyonları, sağda seçili operasyonun operatöre gidecek talimat adımları.
// Telefonda önce liste; operasyona dokununca talimat açılır, "Operasyonlar" listeye döner. Seçim adreste durur (?malzemeNo=&op=).
export function SopSayfasi() {
  const [arama, aramaYaz] = useSearchParams();
  const no = adrestekiParca(arama.get('malzemeNo'));
  const op = adrestekiParca(arama.get('op'));
  const [secilen, secilenYaz] = useState<SeciliKayit | null>(null);
  const sorgu = useQuery({
    queryKey: anahtarlar.sop(no ?? 0),
    queryFn: () => api.get<ParcaSopCevabi>(`/proses/sop?malzemeNo=${String(no ?? 0)}`),
    enabled: no !== null,
  });
  const m = sorgu.data?.malzeme;
  const parca: SeciliKayit | null = no === null ? null
    : secilen?.id === no ? secilen : m !== undefined ? { id: m.no, kod: m.kod, ad: m.ad ?? '' } : null;
  const sec = (k: SeciliKayit | null) => {
    secilenYaz(k);
    aramaYaz(k === null ? {} : { malzemeNo: String(k.id) });
  };
  const opSec = (yeni: number | null) => {
    if (no !== null) aramaYaz(yeni === null ? { malzemeNo: String(no) } : { malzemeNo: String(no), op: String(yeni) });
  };
  const baslik = m === undefined || m.no !== no ? "Parça SOP'si" : `SOP · ${m.ad === null ? m.kod : `${m.kod} ${m.ad}`}`;
  return (
    <Kart baslik={baslik} simge="book">
      <div className="tc-proses">
        <div className="tc-proses-secim">
          <MalzemeSecici etiket="Parça" deger={parca} sec={(k) => sec(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad })} yerTutucu="Parça seçin" />
        </div>
        {no === null ? <DurumKutusu durum="bos" mesaj="SOP'yi görmek için parça seçin." />
          : sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : <Sop veri={sorgu.data} op={op} opSec={opSec} />}
      </div>
    </Kart>
  );
}
