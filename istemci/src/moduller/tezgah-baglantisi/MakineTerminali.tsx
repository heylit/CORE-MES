import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { TezgahBaglantisiDurumCevabi, TezgahDurumu } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import type { TerminalDurumCevabi, TezgahDurusCevabi, TezgahSayimCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import {
  CamYuzey, Dugme, Kadran, KadranEtiketi, Kart, Orb, OrbGrubu, Rozet, Simge, TerminalYerlesimi, type MakineDurumu, type RozetTonu,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { DurusPenceresi, FirePenceresi, SayimOnayPenceresi, useDogrudanKomut } from './terminal-pencereleri.tsx';
import { anahtarlar } from './anahtarlar.ts';
import { adetMetni, Eksikler, Kirilmaz, makineMetni, SorguDurumu, sureMetni, useDeneme } from './deneme-ortak.tsx';
import { gunSaatMetni, YOK } from './gosterim.ts';
import './tezgah-baglantisi.css';

// Örnek makine terminali (kart 4286): SmartES terminalindeki gibi tezgâh sinyaliyle birlikte çalışan terminalin gölge modda
// görünümü. Bugünkü sayım ve duruş hesabını ve anlık tezgâh değerini tek makine için bir araya getirir. Düğmeler (4289) üretim emrine
// Üretim Terminali'nin komutlarıyla yazar; tezgâha hiçbir şey gönderilmez.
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
            <dt>İş mili</dt><dd>{sayiMetni(t.isMiliHizi, ' dev/dk')} · yük {sayiMetni(t.isMiliYuku, '%')} · {sayiMetni(t.isMiliSicakligi, ' °C')}</dd>
            <dt>Sayaç</dt><dd className="tc-tzb-mono">{sayiMetni(t.sayac)}</dd>
            <dt>Alarm</dt><dd>{t.alarm ?? 'Yok'}</dd>
            <dt>Okundu</dt><dd>{gunSaatMetni(t.okundu)}</dd>
          </dl>
        )}
    </CamYuzey>
  );
}

type Pencereler = 'onay' | 'fire' | 'durus' | null;

// Bütün düğmeleri kapatan neden; ilk uyan gösterilir.
// 4623: kaynak ve sahip kuralı sunucudan (kaynakReddi); SmartES'in makineyi okuması tek başına kapatmaz.
function kapaliNedeni(g: { yetkili: boolean; kaynakReddi: string | null; isVar: boolean }): string | null {
  if (!g.yetkili) return 'Kayıt için terminal yetkisi gerekir.';
  if (g.kaynakReddi !== null) return g.kaynakReddi;
  if (!g.isVar) return 'Süren iş yok; işi Üretim Terminali\'nden başlatın.';
  return null;
}

export const DURUS_TEZGAH_CALISIYOR = 'Tezgâh durunca sorulur.';
// Sayım yazımı kipi (4289 D3, Sistem Ayarları > Tezgâh: sayım yazımı).
export const KIP_METNI: Record<TerminalDurumCevabi['kip'], string> = {
  onayla: 'Sayım operatör onayıyla yazılır.',
  dogrudan: 'Sayım kendiliğinden yazılıyor (Doğrudan).',
  kapali: 'Makine adedi yazılmıyor (sayım yazımı kapalı).',
};
export const ONAY_DOGRUDAN = 'Doğrudan kip: sayım kendiliğinden yazılıyor.';
export const ONAY_KIP_KAPALI = 'sayım yazımı kapalı.';
// Doğrudan kipte onay yalnız insan kararı bekleyen makinede açılır (sunucu da yalnız bunlarda kabul eder).
const ONAYLA_ACAR: readonly (TerminalDurumCevabi['bekleme'])[] = ['buyuk-fark', 'asim'];
// Yeniden dene yalnız deneme beklemesi alan nedenlerde anlamlıdır (ötekiler her turda kendiliğinden yeniden bakılır).
const YENIDEN_DENENIR: readonly (TerminalDurumCevabi['bekleme'])[] = ['hata', 'asim', 'smartes'];
export const FARK_YOK_NOTU = 'Onaylanacak fark yok.';
// 4289 D4: pano kartı ve terminal üst satırı (sunucunun makine uyarısı).
export const IS_ACILMADAN_METNI = 'İş açılmadan çalışıyor';
export const SAYIM_BEKLIYOR_METNI = 'Sayım bekliyor';
type MakineUyarisi = TezgahBaglantisiDurumCevabi['makineUyarilari'][number];

function IsBolmesi({ m, durum, t, uyari }: { m: SayimMakinesi | null; durum: MakineDurumu; t: Tezgah | null; uyari: MakineUyarisi | null }) {
  const is = m?.isler.find((i) => i.bitis === null) ?? null;
  const yetki = useYetki();
  const [pencere, pencereYaz] = useState<Pencereler>(null);
  const cihaz = m?.cihazAdi ?? '';
  // Yazmanın farkı ve işin hâli sunucudan: gün penceresi değil, adımın bu makinede başladığı andan bu yana (Risk t1-t2).
  const td = useQuery({
    queryKey: ['tezgah-baglantisi', 'terminal', cihaz],
    queryFn: () => api.get<TerminalDurumCevabi>(`/tezgah-baglantisi/terminal/${encodeURIComponent(cihaz)}`),
    enabled: cihaz !== '' && m?.makine != null,
  });
  const devam = useDogrudanKomut(cihaz, 'devam');
  const bitir = useDogrudanKomut(cihaz, 'bitir');
  const yeniden = useDogrudanKomut(cihaz, 'yeniden-dene');
  const kip = td.data?.kip ?? 'onayla';
  const bekleme = td.data?.bekleme ?? null;
  const kipKapatir = kip === 'kapali' ? ONAY_KIP_KAPALI : kip === 'dogrudan' && !ONAYLA_ACAR.includes(bekleme) ? ONAY_DOGRUDAN : null;
  const durdu = td.data?.is?.durdu === true;
  const kapali = kapaliNedeni({ yetkili: yetki.var('terminal.uret'), kaynakReddi: td.data?.kaynakReddi ?? null, isVar: (td.data?.is ?? null) !== null });
  const fark = td.data?.fark ?? null;
  // Kadran onay penceresiyle aynı üç sayıyı gösterir: sunucu okuması geldiyse adımın bu makinedeki başlangıcından bu yana, gelmediyse gün penceresi.
  const sunucudan = td.data?.is != null;
  const gosterilen = sunucudan
    ? { tezgah: td.data?.tezgah ?? null, terminal: td.data?.terminal ?? null, fark }
    : { tezgah: is?.tezgahAdedi ?? null, terminal: is?.saglam ?? null, fark: is?.farkAdet ?? null };
  const gosterilenFark = gosterilen.fark;
  const duruyor = t !== null && t.durum !== 'calisiyor';
  const onayKapali = kapali !== null || durdu || kipKapatir !== null || fark === null || fark <= 0;
  // Tek tek kapalı düğmenin nedeni düğme adıyla yazar (Arayüz b1); hepsini kapatan neden varsa yalnız o.
  const notlar = kapali !== null ? [kapali] : [
    ...(onayKapali ? [`Sayımı onayla: ${kipKapatir ?? td.data?.neden ?? FARK_YOK_NOTU}`] : []),
    ...(!durdu && !duruyor ? [`Duruş nedeni: ${DURUS_TEZGAH_CALISIYOR}`] : []),
  ];
  const komutHatasi = devam.error ?? bitir.error ?? yeniden.error;
  const kapat = () => pencereYaz(null);
  return (
    <CamYuzey duzen="sahne" etiket="Aktif iş">
      {uyari?.isAcilmadan != null && (
        <p className="tc-tzb-eski" role="alert">{`${IS_ACILMADAN_METNI} (${gunSaatMetni(uyari.isAcilmadan.bas)} itibarıyla). İşi ${t?.smartes != null ? 'SmartES terminalinden' : 'Üretim Terminali\'nden'} açın.`}</p>
      )}
      {is === null
        ? <p className="tc-tzb-not">{durdu ? 'İş durdu. Tezgâh yeniden çalışınca "Devam" ile sürer.' : 'Bu tezgâhta terminalde açılmış iş yok. Tezgâh çalışırsa sayım işsiz artış olarak görünür.'}</p>
        : (
          <>
            <p className="tc-tzb-mt-is"><Kirilmaz>{`${is.isEmriNo ?? YOK} · OP ${is.op ?? YOK}`}</Kirilmaz><span className="tc-tzb-alt tc-tzb-mono">{is.parcaNo ?? YOK}</span></p>
            <p className="tc-tzb-alt">Başladı {gunSaatMetni(is.baslangic)} · çevrimde {is.cevrimdeParca} parça</p>
            <Kadran deger={gosterilen.tezgah} hedef={null} etiket="Tezgâh sayımı" durum={durum} />
            {/* Yan göstergeler kadranın altında akışta durur: büyük yazıda sarar, alttaki satırın üstüne binmez. */}
            <div className="tc-tzb-mt-kadran-alt">
              <KadranEtiketi baslik="Operatör sağlam">{gosterilen.terminal === null ? YOK : adetMetni(gosterilen.terminal)}</KadranEtiketi>
              <KadranEtiketi baslik="Fark" ton={gosterilenFark !== null && gosterilenFark !== 0 ? 'durakli' : undefined}>{gosterilenFark === null ? YOK : `${gosterilenFark > 0 ? '+' : ''}${gosterilenFark}`}</KadranEtiketi>
            </div>
            <p className="tc-tzb-alt">Deneme/ayar artışı {adetMetni(is.denemeAyarAdedi)} · hurda {adetMetni(is.hurda)}{is.sayacGeriGitti ? ' · sayaç sıfırlandı' : ''}</p>
          </>
        )}
      <div className="tc-tzb-mt-dugmeler"><OrbGrubu etiket="Operatör düğmeleri">
        <Orb simge="check" etiket="Sayımı onayla" ton="calisiyor" disabled={onayKapali} tetikle={() => pencereYaz('onay')} />
        {durdu
          ? <Orb simge="play" etiket="Devam" ton="calisiyor" disabled={kapali !== null || devam.isPending} tetikle={() => devam.mutate({})} />
          : <Orb simge="pause" etiket="Duruş nedeni" ton="durakli" disabled={kapali !== null || !duruyor} tetikle={() => pencereYaz('durus')} />}
        <Orb simge="x" etiket="Fire" ton="durdu" disabled={kapali !== null || durdu} tetikle={() => pencereYaz('fire')} />
        <Orb simge="stop" etiket="Bitir" ton="bitti" basiliTutMs={1200} disabled={kapali !== null || durdu || bitir.isPending} tetikle={() => bitir.mutate({})} />
      </OrbGrubu></div>
      {/* Düğmelerin altındaki durum metinleri her ölçüde ortalı ve alt alta (Arayüz D3 b1). */}
      <div className="tc-tzb-mt-durum">
        {td.data !== undefined && kapali === null && <p className="tc-tzb-alt">{KIP_METNI[kip]}</p>}
        {bekleme !== null && (
          <div className="tc-tzb-mt-bekleme" role="status">
            <p className="tc-tzb-eski">{td.data?.beklemeMetni}{td.data?.hata ? ` (${td.data.hata})` : ''}</p>
            {kapali === null && YENIDEN_DENENIR.includes(bekleme) && <Dugme simge="rotate" yukleniyor={yeniden.isPending} onClick={() => yeniden.mutate({})}>Yeniden dene</Dugme>}
          </div>
        )}
        {notlar.map((n) => <p key={n} className="tc-tzb-not" role="note">{n}</p>)}
        {komutHatasi !== null && <p className="tc-tzb-eski" role="alert">{hataIletisi(komutHatasi, 'Kayıt yazılamadı')}</p>}
      </div>
      {td.data !== undefined && fark !== null && (
        <SayimOnayPenceresi acik={pencere === 'onay'} kapat={kapat} cihazAdi={cihaz} tezgah={td.data.tezgah ?? 0} terminal={td.data.terminal ?? 0} fark={fark} />
      )}
      <FirePenceresi acik={pencere === 'fire'} kapat={kapat} cihazAdi={cihaz} />
      <DurusPenceresi acik={pencere === 'durus'} kapat={kapat} cihazAdi={cihaz} />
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
function Pano({ makineler, durum, durus, uyarilar, sec }: {
  makineler: SayimMakinesi[]; durum: Tezgah[]; durus: DurusMakinesi[]; uyarilar: MakineUyarisi[]; sec: (c: string) => void;
}) {
  return (
    <ul className="tc-tzb-mt-pano">
      {makineler.map((m) => {
        const t = durum.find((x) => x.cihazAdi === m.cihazAdi) ?? null;
        const d = t === null ? DURUM.bilinmiyor : DURUM[t.durum];
        const is = m.isler.find((i) => i.bitis === null) ?? null;
        const sorulacak = (durus.find((x) => x.cihazAdi === m.cihazAdi)?.adaylar ?? []).filter((a) => a.sinif === 'neden-sorulacak').length;
        const u = uyarilar.find((x) => x.cihazAdi === m.cihazAdi) ?? null;
        return (
          <li key={m.cihazAdi}>
            <button type="button" className="tc-tzb-mt-pano-kart" data-durum={d.renk} onClick={() => sec(m.cihazAdi)}>
              <span className="tc-tzb-bolum-baslik"><Kirilmaz>{makineMetni(m.makine, m.cihazAdi)}</Kirilmaz></span>
              <Rozet ton={d.ton}>{d.metin}</Rozet>
              <span className="tc-tzb-mono">{is === null ? 'İş yok' : `${is.isEmriNo ?? YOK} · OP ${is.op ?? YOK}`}</span>
              {is !== null && <span>Tezgâh {adetMetni(is.tezgahAdedi)} · operatör {adetMetni(is.saglam)}</span>}
              {sorulacak > 0 && <span className="tc-tzb-alt tc-tzb-eski">{sorulacak} duruşun nedeni sorulacak</span>}
              {u?.isAcilmadan != null && <Rozet ton="uyari">{IS_ACILMADAN_METNI}</Rozet>}
              {u?.bekleme != null && <Rozet ton="uyari">{SAYIM_BEKLIYOR_METNI}</Rozet>}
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
        {secili === null && secenekler.length > 0 && (
          <Pano makineler={secenekler} durum={durum.data?.tezgahlar ?? []} durus={durus.data?.makineler ?? []} uyarilar={durum.data?.makineUyarilari ?? []} sec={sec} />
        )}
        {secili !== null && (
          <>
            <div className="tc-tzb-mt-ust">
              <Dugme simge="back" onClick={() => sec(null)}>Panoya dön</Dugme>
              <h3 className="tc-tzb-bolum-baslik"><Kirilmaz>{makineMetni(secili.makine, secili.cihazAdi)}</Kirilmaz></h3>
            </div>
            <TerminalYerlesimi
              durum={renk}
              sol={<MakineBolmesi t={t} />}
              orta={<IsBolmesi m={secili} durum={renk} t={t} uyari={durum.data?.makineUyarilari.find((x) => x.cihazAdi === secili.cihazAdi) ?? null} />}
              sag={<DurusBolmesi m={dm} />}
              oran="orta-genis"
            />
          </>
        )}
      </div>
    </Kart>
  );
}
