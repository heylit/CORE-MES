import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { TezgahBaglantisiDurumCevabi, TezgahDurumu } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import type { TezgahDurusCevabi, TezgahSayimCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import {
  CamYuzey, Kadran, KadranEtiketi, Kart, Orb, OrbGrubu, Rozet, Sekmeler, Simge, TerminalYerlesimi, type MakineDurumu, type RozetTonu,
} from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { adetMetni, Eksikler, Kirilmaz, makineMetni, SorguDurumu, sureMetni, useDeneme } from './deneme-ortak.tsx';
import { gunSaatMetni, YOK } from './gosterim.ts';
import './tezgah-baglantisi.css';

// Örnek makine terminali (kart 4286): SmartES terminalindeki gibi tezgâh sinyaliyle birlikte çalışan terminalin gölge modda
// görünümü. Bugünkü sayım ve duruş hesabını ve anlık tezgâh değerini tek makine için bir araya getirir; hiçbir şey yazmaz.
export const ORNEK_TERMINAL_NOTU = 'Örnek terminal: tezgâh sinyaliyle sayar ve durumu gösterir, yalnız burada görünür. Üretim emrine, duruşa ve stoka hiçbir şey yazılmaz; operatör düğmeleri yalnız örnektir.';

type Tezgah = TezgahBaglantisiDurumCevabi['tezgahlar'][number];
type SayimMakinesi = TezgahSayimCevabi['makineler'][number];
type DurusMakinesi = TezgahDurusCevabi['makineler'][number];

const DURUM: Record<TezgahDurumu, { metin: string; renk: MakineDurumu; ton: RozetTonu }> = {
  calisiyor: { metin: 'Çalışıyor', renk: 'calisiyor', ton: 'tamam' },
  bekliyor: { metin: 'Bekliyor', renk: 'durakli', ton: 'uyari' },
  alarm: { metin: 'Alarm', renk: 'durdu', ton: 'hata' },
  'baglanti-yok': { metin: 'Bağlantı yok', renk: 'sirada', ton: 'pasif' },
  bilinmiyor: { metin: 'Bilinmiyor', renk: 'sirada', ton: 'pasif' },
};

const sayiMetni = (n: number | null, birim = ''): string => (n === null ? YOK : `${adetMetni(n)}${birim}`);

function MakineBolmesi({ t }: { t: Tezgah | null }) {
  const d = t === null ? null : DURUM[t.durum];
  return (
    <CamYuzey etiket="Tezgâh">
      <h3 className="tc-tzb-bolum-baslik"><Simge ad="cpu" boyut="k" />Tezgâh</h3>
      {t === null || d === null
        ? <p className="tc-tzb-not">Tezgâhın anlık değeri yok.</p>
        : (
          <dl className="tc-tzb-mt-liste">
            <dt>Durum</dt><dd><Rozet ton={d.ton}>{d.metin}</Rozet>{t.eski && <span className="tc-tzb-alt tc-tzb-eski">eski okuma</span>}</dd>
            <dt>Program</dt><dd className="tc-tzb-mono">{t.program ?? YOK}</dd>
            <dt>Kip</dt><dd>{t.mod ?? YOK}</dd>
            <dt>Takım</dt><dd className="tc-tzb-mono">{t.takim ?? YOK}</dd>
            <dt>İş mili</dt><dd>{sayiMetni(t.isMiliHizi, ' dev/dk')} · yük {sayiMetni(t.isMiliYuku, '%')}</dd>
            <dt>Sayaç</dt><dd className="tc-tzb-mono">{sayiMetni(t.sayac)}</dd>
            <dt>Alarm</dt><dd>{t.alarm ?? 'Yok'}</dd>
            <dt>Okundu</dt><dd>{gunSaatMetni(t.okundu)}</dd>
          </dl>
        )}
    </CamYuzey>
  );
}

function IsBolmesi({ m, durum }: { m: SayimMakinesi | null; durum: MakineDurumu }) {
  const is = m?.isler.find((i) => i.bitis === null) ?? null;
  // Düğmeler örnektir: geçiş açılınca terminaldeki karşılıklarıyla çalışır; burada hiçbir şey göndermez.
  const bos = () => undefined;
  return (
    <CamYuzey duzen="sahne" etiket="Aktif iş">
      {is === null
        ? <p className="tc-tzb-not">Bu tezgâhta terminalde açılmış iş yok. Tezgâh çalışırsa sayım işsiz artış olarak görünür.</p>
        : (
          <>
            <p className="tc-tzb-mt-is"><Kirilmaz>{`${is.isEmriNo ?? YOK} · OP ${is.op ?? YOK}`}</Kirilmaz><span className="tc-tzb-alt tc-tzb-mono">{is.parcaNo ?? YOK}</span></p>
            <p className="tc-tzb-alt">Başladı {gunSaatMetni(is.baslangic)} · çevrimde {is.cevrimdeParca} parça</p>
            <Kadran
              deger={is.tezgahAdedi}
              hedef={null}
              etiket="Tezgâh sayımı"
              durum={durum}
              sol={<KadranEtiketi baslik="Operatör sağlam">{adetMetni(is.saglam)}</KadranEtiketi>}
              sag={<KadranEtiketi baslik="Fark" ton={is.farkAdet !== null && is.farkAdet !== 0 ? 'durakli' : undefined}>{is.farkAdet === null ? YOK : `${is.farkAdet > 0 ? '+' : ''}${is.farkAdet}`}</KadranEtiketi>}
            />
            <p className="tc-tzb-alt">Deneme/ayar artışı {adetMetni(is.denemeAyarAdedi)} · hurda {adetMetni(is.hurda)}{is.sayacGeriGitti ? ' · sayaç sıfırlandı' : ''}</p>
          </>
        )}
      <OrbGrubu etiket="Operatör düğmeleri (örnek)">
        <Orb simge="check" etiket="Sayımı onayla" ana disabled tetikle={bos} />
        <Orb simge="pause" etiket="Duruş nedeni" disabled tetikle={bos} />
        <Orb simge="x" etiket="Fire" disabled tetikle={bos} />
        <Orb simge="stop" etiket="Bitir" disabled tetikle={bos} />
      </OrbGrubu>
    </CamYuzey>
  );
}

const SINIF: Record<DurusMakinesi['adaylar'][number]['sinif'], { metin: string; ton: RozetTonu }> = {
  ariza: { metin: 'Arıza', ton: 'hata' },
  olcum: { metin: 'Ölçüm/kontrol', ton: 'bilgi' },
  'is-yok': { metin: 'İş yok', ton: 'pasif' },
  'neden-sorulacak': { metin: 'Neden sorulacak', ton: 'uyari' },
};

function DurusBolmesi({ m }: { m: DurusMakinesi | null }) {
  const adaylar = [...(m?.adaylar ?? [])].reverse();
  return (
    <CamYuzey etiket="Duruşlar">
      <h3 className="tc-tzb-bolum-baslik"><Simge ad="clock" boyut="k" />Bugünkü duruşlar</h3>
      {m === null
        ? <p className="tc-tzb-not">Duruş hesabı yok.</p>
        : (
          <>
            <p className="tc-tzb-alt">Eşik {m.durusEsigiDk} dk · toplam {sureMetni(m.toplamDurusSaniye)} · terminalde karşılıksız {sureMetni(m.kayitsizDurusSaniye)}</p>
            {adaylar.length === 0
              ? <p className="tc-tzb-not">Eşikten uzun duruş yok.</p>
              : (
                <ul className="tc-tzb-mt-durus">
                  {adaylar.map((a) => (
                    <li key={a.baslangic}>
                      <Rozet ton={SINIF[a.sinif].ton}>{SINIF[a.sinif].metin}</Rozet>
                      <Kirilmaz>{`${gunSaatMetni(a.baslangic)} · ${sureMetni(a.saniye)}`}</Kirilmaz>
                      {a.metin !== null && <span className="tc-tzb-alt">{a.metin}</span>}
                    </li>
                  ))}
                </ul>
              )}
          </>
        )}
    </CamYuzey>
  );
}

// Seçenek B (on izleme): eşlenmiş bütün tezgâhlar küçük terminal kartları olarak yan yana.
function Pano({ makineler, durum, durus, sec }: { makineler: SayimMakinesi[]; durum: Tezgah[]; durus: DurusMakinesi[]; sec: (c: string) => void }) {
  return (
    <ul className="tc-tzb-mt-pano">
      {makineler.map((m) => {
        const t = durum.find((x) => x.cihazAdi === m.cihazAdi) ?? null;
        const d = t === null ? DURUM.bilinmiyor : DURUM[t.durum];
        const is = m.isler.find((i) => i.bitis === null) ?? null;
        const sorulacak = (durus.find((x) => x.cihazAdi === m.cihazAdi)?.adaylar ?? []).filter((a) => a.sinif === 'neden-sorulacak').length;
        return (
          <li key={m.cihazAdi}>
            <button type="button" className="tc-tzb-mt-pano-kart" data-durum={d.renk} onClick={() => sec(m.cihazAdi)}>
              <span className="tc-tzb-bolum-baslik"><Kirilmaz>{makineMetni(m.makine, m.cihazAdi)}</Kirilmaz></span>
              <Rozet ton={d.ton}>{d.metin}</Rozet>
              <span className="tc-tzb-mono">{is === null ? 'İş yok' : `${is.isEmriNo ?? YOK} · OP ${is.op ?? YOK}`}</span>
              {is !== null && <span>Tezgâh {adetMetni(is.tezgahAdedi)} · operatör {adetMetni(is.saglam)}</span>}
              {sorulacak > 0 && <span className="tc-tzb-alt tc-tzb-eski">{sorulacak} duruşun nedeni sorulacak</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function MakineTerminali() {
  const [arama, aramaYaz] = useSearchParams();
  const durum = useQuery({
    queryKey: anahtarlar.durum,
    queryFn: () => api.get<TezgahBaglantisiDurumCevabi>('/tezgah-baglantisi/durum'),
    refetchInterval: (q) => (q.state.data?.aralikSaniye ?? 5) * 1000,
    refetchIntervalInBackground: false,
  });
  const sayim = useDeneme<TezgahSayimCevabi>('sayim', 'bugun');
  const durus = useDeneme<TezgahDurusCevabi>('durus', 'bugun');
  // Yalnız terminaldeki makineyle eşlenmiş tezgâh seçilir: eşlenmemiş tezgâhın işi bilinmez.
  const secenekler = (sayim.data?.makineler ?? []).filter((m) => m.makine !== null);
  const istenen = arama.get('tezgah');
  const secili = secenekler.find((m) => m.cihazAdi === istenen) ?? secenekler[0] ?? null;
  const t = secili === null ? null : durum.data?.tezgahlar.find((x) => x.cihazAdi === secili.cihazAdi) ?? null;
  const dm = secili === null ? null : durus.data?.makineler.find((x) => x.cihazAdi === secili.cihazAdi) ?? null;
  const renk = t === null ? 'sirada' : DURUM[t.durum].renk;
  const sec = (cihaz: string) => aramaYaz((a) => { a.set('tezgah', cihaz); a.delete('gorunum'); return a; }, { replace: true });
  const pano = arama.get('gorunum') === 'pano';

  return (
    <Kart baslik="Makine terminali (örnek)" simge="cpu">
      <div className="tc-tzb">
        <p className="tc-tzb-not">{ORNEK_TERMINAL_NOTU}</p>
        <SorguDurumu sorgu={sayim} baslik="Sayım" />
        {sayim.data && <Eksikler eksikler={sayim.data.eksikler} />}
        {sayim.data && secenekler.length === 0 && <p className="tc-tzb-not">Makineyle eşlenmiş tezgâh yok. Önce Eşleme bölümünde tezgâhı terminaldeki makineyle eşleyin.</p>}
        {pano && <Pano makineler={secenekler} durum={durum.data?.tezgahlar ?? []} durus={durus.data?.makineler ?? []} sec={sec} />}
        {!pano && secili !== null && (
          <>
            {secenekler.length > 1 && (
              <Sekmeler etiket="Tezgâh" sekmeler={secenekler.map((m) => ({ anahtar: m.cihazAdi, baslik: m.cihazAdi }))} secili={secili.cihazAdi} sec={sec} />
            )}
            <h3 className="tc-tzb-bolum-baslik"><Kirilmaz>{makineMetni(secili.makine, secili.cihazAdi)}</Kirilmaz></h3>
            <TerminalYerlesimi
              durum={renk}
              sol={<MakineBolmesi t={t} />}
              orta={<IsBolmesi m={secili} durum={renk} />}
              sag={<DurusBolmesi m={dm} />}
              oran="orta-genis"
            />
          </>
        )}
      </div>
    </Kart>
  );
}
