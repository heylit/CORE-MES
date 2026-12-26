import { useState } from 'react';
import type { AcilmayanSayfa, AcilmayanSayfalarCevabi } from '#paylasilan/sozlesme/performans.ts';
import { yolKapaliMi } from '#paylasilan/sayfalar.ts';
import { Bant, DurumKutusu, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { useKapaliSayfalar } from '../../ortak/veri/kapali-sayfalar.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { useAcilmayanSayfalar } from './hiz-sorgusu.ts';
import { sayiMetni } from './performans.ts';
import './sistem-durumu.css';
import './sorun.css';

const SAYFA_BOYU = 50;
const SUZGECLER = ['hepsi', 'ana', 'alt'] as const;
type Suzgec = (typeof SUZGECLER)[number];

const notlar = (s: AcilmayanSayfa, kapali: readonly string[]): string =>
  [s.altAcik ? 'Alt sayfaları açılıyor' : null, yolKapaliMi(s.yol, kapali) ? 'Ayarlardan kapalı' : null].filter((x) => x !== null).join(', ');

const sutunlar = (kapali: readonly string[]): readonly Sutun<AcilmayanSayfa>[] => [
  { anahtar: 'ad', baslik: 'Sayfa', csv: (s) => s.ad, hucre: (s) => <span className="tc-sorun-iki"><b>{s.ad}</b><small className="mono">{s.yol}</small></span> },
  { anahtar: 'yer', baslik: 'Yeri', kartta: true, hucre: (s) => <span className="tc-sistem-yap">{s.yer}</span>, csv: (s) => s.yer },
  { anahtar: 'not', baslik: 'Not', kartRozet: true, csv: (s) => notlar(s, kapali), hucre: (s) => (notlar(s, kapali) === '' ? null : <span className="tc-sistem-yap">{notlar(s, kapali)}</span>) },
];

function KayitSuresi({ kayit }: { kayit: NonNullable<AcilmayanSayfalarCevabi['kayit']> }) {
  const sure = kayit.gun === 0 ? 'bugün başladı' : `${String(kayit.gun)} gündür tutuluyor`;
  return (
    <Bant ton="bilgi" rol="note" baslik={`Kayıt ${sure}, liste henüz kesin değil`}>
      {kayit.hedefGun} gün dolmasına {kayit.hedefGun - kayit.gun} gün var. Aşağıdakiler yalnız bu sürede açılmadı; seyrek kullanılan sayfa da burada olabilir.
    </Bant>
  );
}

function Liste({ v }: { v: AcilmayanSayfalarCevabi & { kayit: NonNullable<AcilmayanSayfalarCevabi['kayit']> } }) {
  const kapali = useKapaliSayfalar();
  const [ara, araYaz] = useAdresAramasi();
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const [sayfa, sayfaYaz] = useState(1);
  const aranan = ara.trim().toLocaleLowerCase('tr');
  const ana = v.satirlar.filter((s) => s.ana).length;
  const uyan = v.satirlar.filter((s) => (suzgec === 'hepsi' || s.ana === (suzgec === 'ana')) && `${s.ad} ${s.yer} ${s.yol}`.toLocaleLowerCase('tr').includes(aranan));
  return (
    <div className="tc-sorunlar">
      {!v.kayit.tamam && <KayitSuresi kayit={v.kayit} />}
      <div>
        <p>{v.kayit.tamam ? `Son ${String(v.kayit.hedefGun)} günde menüdeki` : 'Menüdeki'} {sayiMetni(v.sayfaSayisi)} sayfa ve sekmeden <b>{sayiMetni(v.satirlar.length)}</b> tanesi {v.kayit.tamam ? 'hiç açılmadı' : 'henüz açılmadı'}.</p>
        <p className="tc-sistem-soluk">Yeni eklenen ya da adresi değişen sayfa, ilk açılışına dek listede kalır. Planlama&apos;da kendi adresi olmayan sekmeler ölçülemediği için listede yok. Kimin açtığı tutulmaz.</p>
      </div>
      <Tablo
        etiket="Açılmayan sayfalar" kip="kayit" sutunlar={sutunlar(kapali)} satirAnahtari={(s) => s.yol}
        satirlar={uyan.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU)} butunSatirlar={uyan}
        bosMesaj={v.satirlar.length === 0 ? 'Bütün sayfalar açılmış' : 'Aramaya uyan sayfa yok'}
        arac={{
          arama: { deger: ara, degistir: (d) => { araYaz(d); sayfaYaz(1); }, yerTutucu: 'Sayfa ara' },
          suzgec: {
            etiket: 'Tür', secili: suzgec, sec: (d) => { suzgecYaz(d as Suzgec); sayfaYaz(1); },
            secenekler: [{ deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'ana', baslik: `Ana menü ${String(ana)}` }, { deger: 'alt', baslik: `Alt sayfa ${String(v.satirlar.length - ana)}` }],
          },
          csv: { ad: 'acilmayan-sayfalar', satirlar: uyan },
        }}
        sayfalama={{ sayfa, sayfaBoyu: SAYFA_BOYU, toplam: uyan.length, degistir: sayfaYaz }}
      />
    </div>
  );
}

// Kayıt süresince hiç açılmamış menü sayfaları (5203). Yalnız gösterir; sayfa kapatma Sistem Ayarları'ndadır.
export function AcilmayanSayfalar() {
  const q = useAcilmayanSayfalar();
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" />;
  const { kayit } = q.data;
  return kayit === null
    ? <DurumKutusu durum="bos" mesaj="Henüz açılış kaydı yok; hangi sayfanın açılmadığı bilinmiyor." />
    : <Liste v={{ ...q.data, kayit }} />;
}
