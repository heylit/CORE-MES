import { useEffect, useMemo, useState } from 'react';
import { AramaKutusu, Dugme, DurumKutusu, Simge } from '../../../../../ortak/arayuz/index.ts';
import { saatMetni } from '../../../../../ortak/veri/zaman-metni.ts';
import { istasyonBul } from '../../cekirdek/tesis.ts';
import { SaatSeridi } from '../../ortak/SaatSeridi.tsx';
import { Secmeli, useTesisSecimi, useTvModu, useYerelSecim } from '../../pano/ortak.tsx';
import { useArkon, useSimdi } from '../../veri/baglam.ts';
import { tesiseGore } from '../kurallar.ts';
import { useDar, useUretimPanosu } from '../veri.ts';
import { KisiAyrintisi, MakineAyrintisi } from './Ayrinti.tsx';
import { KisiKarti, MakineKarti } from './Kartlar.tsx';
import { canliMi, eslesir, GRUP_ADI, GRUPLAR, kisiKutulari, kutucuklar, projeAdi, type CanliCevap, type Grup, type KisiKutusu, type Kutucuk } from './kurallar.ts';
import { olcu } from './parcalar.tsx';
import '../uretim-panosu.css';
import './canli.css';

// Tam ekranda yazı ve kart ekranla büyür; sütun sayısı değil. Taban 1280x800'dür.
function useTvOlcegi(tv: boolean): number {
  const [olcek, olcekYaz] = useState(1);
  useEffect(() => {
    if (!tv) return undefined;
    const olc = () => olcekYaz(Math.max(0.9, Math.min(window.innerWidth / 1280, window.innerHeight / 800)));
    olc();
    window.addEventListener('resize', olc);
    return () => { window.removeEventListener('resize', olc); };
  }, [tv]);
  return tv && olcek > 0 ? olcek : 1;
}
// Süreler sunucunun saatinden sayılır: cihazın saati yanlışsa da doğru kalır. Okuma başarısızsa saat son okumada durur, eski hâl eskimeden gösterilir.
function useSunucuSaati(an: string | undefined, okundu: number, hatali: boolean): number {
  const cihaz = useSimdi(15_000);
  if (an === undefined) return cihaz;
  const sunucu = Date.parse(an);
  return hatali ? sunucu : Math.max(sunucu, sunucu + cihaz - okundu);
}
type Bolum = 'hepsi' | 'makine' | 'kisi';
type Acik = { tur: 'makine'; anahtar: string } | { tur: 'kisi'; id: number };
// Önceki ve sonraki, ekranda kalan kartları gezer. Açık kart süzgeçten çıktıysa ya da öteki türden gelindiyse hepsini.
function gezilen<T>(gorunen: readonly T[], hepsi: readonly T[], bu: (x: T) => boolean, git: (x: T) => void): { bu: T; kacinci: string; onceki: () => void; sonraki: () => void } | null {
  const d = gorunen.some(bu) ? gorunen : hepsi;
  const n = d.findIndex(bu);
  const kart = d[n];
  return kart === undefined ? null : { bu: kart, kacinci: `${String(n + 1)} / ${String(d.length)}`, onceki: () => git(d[(n - 1 + d.length) % d.length]!), sonraki: () => git(d[(n + 1) % d.length]!) };
}

// 5338: Üretim'in canlı ekranı. Yalnız okur; karta basınca ayrıntısı açılır.
export function Canli() {
  const { ayarlar } = useArkon();
  const veri = useUretimPanosu();
  const [wc] = useTesisSecimi('uretimWc');
  const c = useMemo(() => (veri.data === undefined ? null : tesiseGore(veri.data, wc === '' ? null : (kod) => istasyonBul(ayarlar.tesis, kod).wc === wc)), [veri.data, wc, ayarlar.tesis]);
  const simdi = useSunucuSaati(veri.data?.an, veri.dataUpdatedAt, veri.isError);
  if (c === null) return veri.isError ? <DurumKutusu durum="hata" mesaj="Canlı durum okunamadı." hata={veri.error} yenile={() => { void veri.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />;
  if (!canliMi(c)) return <DurumKutusu durum="bos" mesaj="Makinelerin ve kişilerin durumu bu hesaba kapalı." />;
  return <Duvar c={c} simdi={simdi} eski={veri.isError} tesis={ayarlar.tesis.wcs.find((w) => w.id === wc)?.name ?? 'Tüm atölye'} />;
}

function Duvar({ c, simdi, eski, tesis }: { c: CanliCevap; simdi: number; eski: boolean; tesis: string }) {
  const [tv, tvDegistir] = useTvModu();
  const olcek = useTvOlcegi(tv);
  const dar = useDar();
  const [suzgecSecimi, suzgecYaz] = useState<Grup | 'kisi' | null>(null);
  const [bolumSecimi, bolumYaz] = useState<Bolum>('hepsi');
  const [sikSecim, sikYaz] = useYerelSecim('canliSik', false);
  const [aramaMetni, araYaz] = useState('');
  const [acik, acikYaz] = useState<Acik | null>(null);
  const l = useMemo(() => kutucuklar(c, simdi), [c, simdi]);
  const kisiler = useMemo(() => kisiKutulari(c, l), [c, l]);
  const sik = tv || (sikSecim && !dar);
  // Asılı ekran hep atölyenin tamamını gösterir; süzgeç ve arama orada görünmediği için uygulanmaz, çıkınca geri gelir.
  const suzgec = tv ? null : suzgecSecimi;
  const ara = tv ? '' : aramaMetni;
  const bolum = tv ? 'hepsi' : bolumSecimi;
  const sayi = (g: Grup) => l.filter((k) => k.grup === g).length;
  const makineUyar = (k: Kutucuk) => (suzgec === null || k.grup === suzgec)
    && eslesir(ara, k.kod, k.ad, k.istasyon, k.neden, k.is?.emirNo, k.is?.parcaAd, k.is?.parcaNo, projeAdi(c, k.is?.emirId), k.siradaki?.emirNo, k.siradaki?.parcaAd, k.siradaki?.parcaNo, ...k.calisanlar.map((x) => x.ad));
  // Kişi, işinin hâliyle süzülür. Tam ekran atölyede asılı durur: işi olmayan ya da o gün olmayan kişinin adı orada yazılmaz.
  const kisiUyar = (k: KisiKutusu) => (!tv || k.kisi.hal === 'iste') && (suzgec === null || (suzgec === 'kisi' ? k.kisi.hal === 'acik-is-yok' : k.isler.some((x) => x.grup === suzgec)))
    && eslesir(ara, k.kisi.ad, k.kisi.gorev, ...k.kisi.yerler, ...k.isler.flatMap((x) => [x.kutu?.kod, x.is.istasyon, x.is.emirNo, x.is.parcaAd, x.is.parcaNo, projeAdi(c, x.is.emirId)]));
  const makineler = suzgec === 'kisi' || bolum === 'kisi' ? [] : l.filter(makineUyar);
  const gorunenKisi = bolum === 'makine' ? [] : kisiler.filter(kisiUyar);
  const isli = gorunenKisi.filter((k) => k.isler.length > 0);
  const issiz = gorunenKisi.filter((k) => k.isler.length === 0);
  const isliHepsi = kisiler.filter((k) => k.isler.length > 0);
  // Çok makineli istasyona açılan arızanın makinesi bilinmez: hiçbir karta boyanmaz, kartların üstünde yazar.
  const istasyonAdlari = (idler: readonly number[]) => idler.flatMap((id) => c.makineler.find((m) => m.istasyonId === id)?.istasyonAd ?? c.istasyonlar.find((i) => i.id === id)?.ad ?? []).join(', ');
  const arizali = istasyonAdlari(c.saha.arizaliIstasyonlar);
  const sessiz = istasyonAdlari(c.saha.sessizIstasyonlar);
  const kapat = () => acikYaz(null);
  const makineAc = (k: Kutucuk) => acikYaz({ tur: 'makine', anahtar: k.ust.anahtar });
  const kisiAc = (id: number) => acikYaz({ tur: 'kisi', id });
  const makine = acik?.tur === 'makine' && !tv ? gezilen(makineler, l, (k) => k.ust.anahtar === acik.anahtar, makineAc) : null;
  const kisi = acik?.tur === 'kisi' && !tv ? gezilen(isli, isliHepsi, (k) => k.kisi.id === acik.id, (k) => kisiAc(k.kisi.id)) : null;
  const kart = (k: KisiKutusu) => <KisiKarti key={k.kisi.id} c={c} k={k} simdi={simdi} sik={sik} tv={tv} ac={() => kisiAc(k.kisi.id)} />;
  return (
    <div className="tc-ay-tv-kap" data-tv={tv || undefined}>
      <section className="tc-cn" data-sik={sik || undefined} aria-label="Canlı üretim" ref={olcu({ '--tc-cn-olcek': String(olcek) })}>
        <div className="tc-cn-bas">
          <div className="tc-cn-ozet" role="group" aria-label="Duruma göre süz">
            {GRUPLAR.map((g) => (
              <button key={g} type="button" data-grup={g} data-bos={sayi(g) === 0 || undefined} disabled={tv} aria-pressed={suzgec === g} onClick={() => suzgecYaz(suzgec === g ? null : g)}><b>{sayi(g)}</b><span>{GRUP_ADI[g]}</span></button>
            ))}
            <button type="button" data-grup="kisi" disabled={tv} aria-pressed={suzgec === 'kisi'} onClick={() => suzgecYaz(suzgec === 'kisi' ? null : 'kisi')}><b>{kisiler.filter((k) => k.kisi.hal === 'acik-is-yok').length}</b><span>Açık işi olmayan kişi</span></button>
          </div>
          <div className="tc-cn-arac">
            {tv ? <><b className="tc-cn-tesis">{tesis}</b><SaatSeridi alt=" " /></> : (
              <>
                <Secmeli<Bolum> etiket="Ne görünsün" deger={bolum} degistir={bolumYaz} secenekler={[{ k: 'hepsi', etiket: 'Hepsi' }, { k: 'makine', etiket: 'Makineler' }, { k: 'kisi', etiket: 'Kişiler' }]} />
                {dar ? null : <Secmeli<number> etiket="Kart boyu" deger={sikSecim ? 1 : 0} degistir={(d) => sikYaz(d === 1)} secenekler={[{ k: 0, etiket: 'Geniş' }, { k: 1, etiket: 'Sık' }]} />}
                <AramaKutusu etiket="Canlı ekranda ara" deger={ara} degistir={araYaz} yerTutucu="Makine, kişi, emir, proje" />
              </>
            )}
            <Dugme simge="expand" onClick={tvDegistir} aria-label={tv ? 'Tam ekrandan çık' : 'Tam ekran'} title={tv ? 'Tam ekrandan çık' : 'Tam ekran'} />
          </div>
        </div>
        <div className="tc-cn-oran" aria-hidden="true">{GRUPLAR.map((g) => <i key={g} data-grup={g} ref={olcu({ '--tc-cn-pay': String(sayi(g)) })} />)}</div>
        {eski ? <p className="tc-up-not" role="status"><Simge ad="alert" boyut="k" />Son okuma başarısız; {saatMetni(c.an)} hâli gösteriliyor.</p> : null}
        {arizali === '' ? null : <p className="tc-up-not" role="status"><Simge ad="wrench" boyut="k" />Makinesi yazılmamış arıza: {arizali}.</p>}
        {sessiz === '' ? null : <p className="tc-up-not" role="status"><Simge ad="alert" boyut="k" />Terminalden haber yok: {sessiz}. Oturum yok, tablet uykuda ya da bağlantı kesik.</p>}
        {makineler.length + gorunenKisi.length > 0 ? null : <DurumKutusu durum="bos" mesaj={l.length + kisiler.length === 0 ? 'Bu tesiste makine ve kişi yok.' : 'Bu seçime uyan makine ya da kişi yok.'} />}
        {makineler.length === 0 ? null : (
          <section aria-label="Makineler">
            <h3>Makineler<span>{makineler.length}</span></h3>
            <div className="tc-cn-izgara">{makineler.map((k) => <MakineKarti key={k.ust.anahtar} c={c} k={k} simdi={simdi} sik={sik} tv={tv} ac={() => makineAc(k)} />)}</div>
          </section>
        )}
        {gorunenKisi.length === 0 ? null : (
          <section aria-label="Kişiler">
            <h3>Kişiler<span>{gorunenKisi.length}</span></h3>
            {isli.length === 0 ? null : <div className="tc-cn-izgara">{isli.map(kart)}</div>}
            {issiz.length === 0 ? null : <div className="tc-cn-izgara tc-cn-issiz">{issiz.map(kart)}</div>}
          </section>
        )}
      </section>
      {makine === null ? null : <MakineAyrintisi c={c} simdi={simdi} kisiler={isliHepsi} kapat={kapat} kisiAc={kisiAc} {...makine} k={makine.bu} />}
      {kisi === null ? null : <KisiAyrintisi c={c} simdi={simdi} kapat={kapat} makineAc={makineAc} {...kisi} k={kisi.bu} />}
    </div>
  );
}
