import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TezgahBaglantisiDurumCevabi, TezgahDurumu } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import type { TezgahDurusCevabi, TezgahSayimCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import {
  CamYuzey, Dugme, Kadran, KadranEtiketi, Kart, Orb, OrbGrubu, Rozet, Simge, TerminalYerlesimi, type MakineDurumu, type RozetTonu,
} from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { DurusPenceresi, FirePenceresi, SayimOnayPenceresi, useDogrudanKomut } from './terminal-pencereleri.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { adetMetni, Eksikler, Kirilmaz, makineMetni, SorguDurumu, sureMetni, useDeneme } from './deneme-ortak.tsx';
import { gunSaatMetni, YOK } from './gosterim.ts';
import './tezgah-baglantisi.css';

// Örnek makine terminali (kart 4286): SmartES terminalindeki gibi tezgâh sinyaliyle birlikte çalışan terminalin gölge modda
// görünümü. Bugünkü sayım ve duruş hesabını ve anlık tezgâh değerini tek makine için bir araya getirir; hiçbir şey yazmaz.
export const ORNEK_TERMINAL_NOTU = 'Örnek terminal: tezgâh sinyaliyle sayar ve durumu gösterir. Düğmeler gerçek üretim kaydı yazar; kurallar Üretim Terminali ile aynıdır. Tezgâha hiçbir komut gönderilmez.';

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

type Pencereler = 'onay' | 'fire' | 'durus' | null;

// Düğmenin neden kapalı olduğu tek satırda yazar; ilk uyan neden gösterilir.
function kapaliNedeni(g: { yetkili: boolean; smartesli: boolean; isVar: boolean }): string | null {
  if (!g.yetkili) return 'Kayıt için terminal yetkisi gerekir.';
  if (g.smartesli) return 'Bu makine SmartES\'ten sayılıyor; kayıt SmartES terminalinden girilir.';
  if (!g.isVar) return 'Süren iş yok; işi Üretim Terminali\'nden başlatın.';
  return null;
}

function IsBolmesi({ m, durum, t, durusBasi }: { m: SayimMakinesi | null; durum: MakineDurumu; t: Tezgah | null; durusBasi: string | null }) {
  const is = m?.isler.find((i) => i.bitis === null) ?? null;
  const yetki = useYetki();
  const [pencere, pencereYaz] = useState<Pencereler>(null);
  const cihaz = m?.cihazAdi ?? '';
  const devam = useDogrudanKomut(cihaz, 'devam');
  const bitir = useDogrudanKomut(cihaz, 'bitir');
  const kapali = kapaliNedeni({ yetkili: yetki.var('terminal.uret'), smartesli: t?.smartes != null, isVar: is !== null });
  const fark = is?.farkAdet ?? null;
  const duruyor = t !== null && t.durum !== 'calisiyor';
  // Prototip: emrin durumu sayım cevabına D1'de eklenir (iş satırında emirDurumu); burada arama parametresiyle gösterilir.
  const emirDurdu = new URLSearchParams(window.location.search).get('emir') === 'durdu';
  const kapat = () => pencereYaz(null);
  return (
    <CamYuzey duzen="sahne" etiket="Aktif iş">
      {is === null
        ? <p className="tc-tzb-not">Bu tezgâhta terminalde açılmış iş yok. Tezgâh çalışırsa sayım işsiz artış olarak görünür.</p>
        : (
          <>
            <p className="tc-tzb-mt-is"><Kirilmaz>{`${is.isEmriNo ?? YOK} · OP ${is.op ?? YOK}`}</Kirilmaz><span className="tc-tzb-alt tc-tzb-mono">{is.parcaNo ?? YOK}</span></p>
            <p className="tc-tzb-alt">Başladı {gunSaatMetni(is.baslangic)} · çevrimde {is.cevrimdeParca} parça</p>
            <Kadran deger={is.tezgahAdedi} hedef={null} etiket="Tezgâh sayımı" durum={durum} />
            {/* Yan göstergeler kadranın altında akışta durur: büyük yazıda sarar, alttaki satırın üstüne binmez. */}
            <div className="tc-tzb-mt-kadran-alt">
              <KadranEtiketi baslik="Operatör sağlam">{adetMetni(is.saglam)}</KadranEtiketi>
              <KadranEtiketi baslik="Fark" ton={is.farkAdet !== null && is.farkAdet !== 0 ? 'durakli' : undefined}>{is.farkAdet === null ? YOK : `${is.farkAdet > 0 ? '+' : ''}${is.farkAdet}`}</KadranEtiketi>
            </div>
            <p className="tc-tzb-alt">Deneme/ayar artışı {adetMetni(is.denemeAyarAdedi)} · hurda {adetMetni(is.hurda)}{is.sayacGeriGitti ? ' · sayaç sıfırlandı' : ''}</p>
          </>
        )}
      <div className="tc-tzb-mt-dugmeler"><OrbGrubu etiket="Operatör düğmeleri">
        <Orb simge="check" etiket="Sayımı onayla" ton="calisiyor" disabled={kapali !== null || fark === null || fark <= 0} tetikle={() => pencereYaz('onay')} />
        {emirDurdu
          ? <Orb simge="play" etiket="Devam" ton="calisiyor" disabled={kapali !== null || devam.isPending} tetikle={() => devam.mutate({})} />
          : <Orb simge="pause" etiket="Duruş nedeni" ton="durakli" disabled={kapali !== null || !duruyor} tetikle={() => pencereYaz('durus')} />}
        <Orb simge="x" etiket="Fire" ton="durdu" disabled={kapali !== null} tetikle={() => pencereYaz('fire')} />
        <Orb simge="stop" etiket="Bitir" ton="bitti" basiliTutMs={1200} disabled={kapali !== null || bitir.isPending} tetikle={() => bitir.mutate({})} />
      </OrbGrubu></div>
      {kapali !== null && <p className="tc-tzb-not" role="note">{kapali}</p>}
      {is !== null && fark !== null && (
        <SayimOnayPenceresi acik={pencere === 'onay'} kapat={kapat} cihazAdi={cihaz} tezgah={is.tezgahAdedi ?? 0} terminal={(is.saglam ?? 0) + (is.hurda ?? 0)} fark={fark} />
      )}
      <FirePenceresi acik={pencere === 'fire'} kapat={kapat} cihazAdi={cihaz} />
      <DurusPenceresi acik={pencere === 'durus'} kapat={kapat} cihazAdi={cihaz} durusBasi={durusBasi} />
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

// Pano: eşlenmiş bütün tezgâhlar küçük kart; karta basınca o tezgâhın terminali açılır.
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
  // Tezgâh seçilmediyse (ya da seçilen artık eşli değilse) pano görünür.
  const secili = secenekler.find((m) => m.cihazAdi === istenen) ?? null;
  const t = secili === null ? null : durum.data?.tezgahlar.find((x) => x.cihazAdi === secili.cihazAdi) ?? null;
  const dm = secili === null ? null : durus.data?.makineler.find((x) => x.cihazAdi === secili.cihazAdi) ?? null;
  const renk = t === null ? 'sirada' : DURUM[t.durum].renk;
  const sec = (cihaz: string | null) => aramaYaz((a) => { if (cihaz === null) a.delete('tezgah'); else a.set('tezgah', cihaz); return a; });

  return (
    <Kart baslik="Makine terminali (örnek)" simge="cpu">
      <div className="tc-tzb">
        <p className="tc-tzb-not">{ORNEK_TERMINAL_NOTU}</p>
        <SorguDurumu sorgu={sayim} baslik="Sayım" />
        {sayim.data && <Eksikler eksikler={sayim.data.eksikler} />}
        {sayim.data && secenekler.length === 0 && <p className="tc-tzb-not">Makineyle eşlenmiş tezgâh yok. Önce Eşleme bölümünde tezgâhı terminaldeki makineyle eşleyin.</p>}
        {secili === null && secenekler.length > 0 && <Pano makineler={secenekler} durum={durum.data?.tezgahlar ?? []} durus={durus.data?.makineler ?? []} sec={sec} />}
        {secili !== null && (
          <>
            <div className="tc-tzb-mt-ust">
              <Dugme simge="back" onClick={() => sec(null)}>Panoya dön</Dugme>
              <h3 className="tc-tzb-bolum-baslik"><Kirilmaz>{makineMetni(secili.makine, secili.cihazAdi)}</Kirilmaz></h3>
            </div>
            <TerminalYerlesimi
              durum={renk}
              sol={<MakineBolmesi t={t} />}
              orta={<IsBolmesi m={secili} durum={renk} t={t} durusBasi={dm?.cizgi.at(-1)?.hal === 'calisiyor' ? null : dm?.cizgi.at(-1)?.baslangic ?? null} />}
              sag={<DurusBolmesi m={dm} />}
              oran="orta-genis"
            />
          </>
        )}
      </div>
    </Kart>
  );
}
